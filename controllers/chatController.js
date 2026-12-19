const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const { CONVERSATION_CATEGORIES, CONVERSATION_STATUSES } = Conversation;
const Message = require('../models/Message');
const { generateConversationCode } = require('../services/sampleIdService');
const {
    findAccessibleConversation,
    persistAndBroadcastMessage,
    markConversationAsRead
} = require('../services/chatService');
const { isStaffRole } = require('../socket/socketAuth');

const STAFF_QUICK_REPLIES = [
    {
        id: 'qr-fasting',
        title: 'Fasting Preparation',
        text: 'Please fast for 8–12 hours (water is permitted) before Fasting Blood Glucose or Lipid Profile collection.'
    },
    {
        id: 'qr-home-collection',
        title: 'Home Collection Guide',
        text: 'You can schedule a home blood collection appointment from the Home Collection page. Our team will confirm your time slot shortly.'
    },
    {
        id: 'qr-sample-status',
        title: 'Sample Processing Update',
        text: 'Your sample has been received by our laboratory and is currently being processed. Verified results will be shared once finalized.'
    },
    {
        id: 'qr-hours',
        title: 'Lab Hours & Location',
        text: 'PrimeLab Central Diagnostic Lab is open Saturday–Thursday, 7:00 AM to 9:00 PM.'
    }
];

function sendResponse(res, statusCode, success, message, data = null) {
    return res.status(statusCode).json({ success, message, data });
}

// GET /api/connect/quick-replies (Staff only)
exports.getQuickReplies = async (_req, res) => {
    return sendResponse(res, 200, true, 'Quick reply templates loaded.', STAFF_QUICK_REPLIES);
};

// GET /api/connect/conversations
exports.getConversations = async (req, res) => {
    try {
        const staff = isStaffRole(req.user.role);
        const filter = {};

        if (!staff) {
            filter.patientUserId = req.user.id;
        } else {
            if (req.query.status && req.query.status !== 'All') {
                filter.status = req.query.status;
            }
            if (req.query.category && req.query.category !== 'All') {
                filter.category = req.query.category;
            }
            if (req.query.unreadOnly === 'true') {
                filter.unreadByStaff = { $gt: 0 };
            }
            if (req.query.unassignedOnly === 'true') {
                filter.assignedStaffId = null;
            }
        }

        if (!staff) {
            if (req.query.status && req.query.status !== 'All') {
                filter.status = req.query.status;
            }
            if (req.query.category && req.query.category !== 'All') {
                filter.category = req.query.category;
            }
        }

        const search = String(req.query.q || '').trim();
        if (search) {
            const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [
                { subject: regex },
                { conversationCode: regex },
                ...(staff ? [{ patientName: regex }, { patientId: regex }] : [])
            ];
        }

        const conversations = await Conversation.find(filter)
            .sort({ lastMessageAt: -1 })
            .limit(100)
            .lean();

        let summary = null;
        if (staff) {
            const [openCount, unreadCount, resolvedCount, unassignedCount] = await Promise.all([
                Conversation.countDocuments({ status: { $in: ['Open', 'In Progress'] } }),
                Conversation.countDocuments({ unreadByStaff: { $gt: 0 } }),
                Conversation.countDocuments({ status: 'Resolved' }),
                Conversation.countDocuments({ assignedStaffId: null, status: { $ne: 'Resolved' } })
            ]);
            summary = { openCount, unreadCount, resolvedCount, unassignedCount };
        }

        return sendResponse(res, 200, true, 'Conversations fetched successfully.', {
            conversations,
            summary
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// POST /api/connect/conversations (Create new enquiry + persist initial message)
exports.createConversation = async (req, res) => {
    try {
        const body = req.body || {};
        const subject = String(body.subject || '').trim();
        const category = String(body.category || '').trim();
        const initialMessage = String(body.initialMessage || body.message || '').trim();

        if (!subject || subject.length < 3) {
            return sendResponse(res, 400, false, 'Enquiry subject (at least 3 characters) is required.');
        }
        if (!CONVERSATION_CATEGORIES.includes(category)) {
            return sendResponse(
                res,
                400,
                false,
                `Invalid category. Allowed: ${CONVERSATION_CATEGORIES.join(', ')}.`
            );
        }
        if (!initialMessage) {
            return sendResponse(res, 400, false, 'An initial message is required.');
        }
        if (initialMessage.length > 2000) {
            return sendResponse(res, 400, false, 'Message cannot exceed 2000 characters.');
        }

        let linkedBookingId = null;
        const linkedBookingCode = String(body.linkedBookingCode || '').trim();
        if (body.linkedBookingId && mongoose.isValidObjectId(body.linkedBookingId)) {
            linkedBookingId = body.linkedBookingId;
        }

        const conversationCode = await generateConversationCode();

        // Derive patient identity strictly from authenticated user (never trust client-supplied IDs/roles)
        const conversation = await Conversation.create({
            conversationCode,
            patientUserId: req.user.id,
            patientId: req.user.badgeOrPatientId || '',
            patientName: req.user.name,
            subject,
            category,
            status: 'Open',
            linkedBookingId,
            linkedBookingCode,
            lastMessagePreview: initialMessage.slice(0, 140),
            lastMessageAt: new Date(),
            lastSenderRole: req.user.role,
            unreadByStaff: isStaffRole(req.user.role) ? 0 : 1,
            unreadByPatient: 0
        });

        const firstMessage = await Message.create({
            conversationId: conversation._id,
            senderId: req.user.id,
            senderName: req.user.name,
            senderRole: req.user.role,
            content: initialMessage,
            readByPatient: !isStaffRole(req.user.role),
            readByStaff: isStaffRole(req.user.role)
        });

        const io = req.app.get('io');
        if (io) {
            io.to('role:staff').emit('chat:conversationCreated', { conversation });
            io.to(`user:${String(req.user.id)}`).emit('chat:conversationCreated', { conversation });
        }

        return sendResponse(res, 201, true, 'Enquiry conversation started.', {
            conversation,
            initialMessage: firstMessage
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/connect/conversations/:id/messages?limit=40&before=<ISO>
exports.getConversationMessages = async (req, res) => {
    try {
        const conversation = await findAccessibleConversation(req.params.id, req.user);
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
        const msgFilter = { conversationId: conversation._id };

        if (req.query.before) {
            const beforeDate = new Date(req.query.before);
            if (!Number.isNaN(beforeDate.getTime())) {
                msgFilter.createdAt = { $lt: beforeDate };
            }
        }

        const rawMessages = await Message.find(msgFilter)
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean();

        return sendResponse(res, 200, true, 'Messages fetched successfully.', {
            conversation,
            messages: rawMessages.reverse(),
            hasMore: rawMessages.length === limit
        });
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};

// POST /api/connect/conversations/:id/messages
exports.sendMessage = async (req, res) => {
    try {
        const result = await persistAndBroadcastMessage({
            conversationId: req.params.id,
            user: req.user,
            content: req.body?.content,
            clientMessageId: req.body?.clientMessageId,
            io: req.app.get('io')
        });

        return sendResponse(
            res,
            result.deduplicated ? 200 : 201,
            true,
            'Message sent.',
            result
        );
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};

// PUT /api/connect/conversations/:id/read
exports.markRead = async (req, res) => {
    try {
        const conversation = await markConversationAsRead({
            conversationId: req.params.id,
            user: req.user,
            io: req.app.get('io')
        });
        return sendResponse(res, 200, true, 'Conversation marked as read.', { conversation });
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};

// PUT /api/connect/conversations/:id/assign (Staff only)
exports.assignConversation = async (req, res) => {
    try {
        const conversation = await findAccessibleConversation(req.params.id, req.user);
        conversation.assignedStaffId = req.user.id;
        conversation.assignedStaffName = req.user.name;
        if (conversation.status === 'Open') {
            conversation.status = 'In Progress';
        }
        await conversation.save();

        const io = req.app.get('io');
        if (io) {
            io.to(`conv:${conversation._id}`).emit('chat:conversationUpdated', { conversation });
            io.to('role:staff').emit('chat:conversationUpdated', { conversation });
        }

        return sendResponse(res, 200, true, 'Conversation assigned to you.', { conversation });
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};

// PUT /api/connect/conversations/:id/status (Resolve or Reopen)
exports.updateConversationStatus = async (req, res) => {
    try {
        const nextStatus = String(req.body?.status || '').trim();
        if (!CONVERSATION_STATUSES.includes(nextStatus)) {
            return sendResponse(
                res,
                400,
                false,
                `Invalid status. Allowed: ${CONVERSATION_STATUSES.join(', ')}.`
            );
        }

        const conversation = await findAccessibleConversation(req.params.id, req.user);
        const staff = isStaffRole(req.user.role);

        // Patients may reopen their own Resolved enquiries; only staff can mark Resolved
        if (!staff && nextStatus === 'Resolved') {
            return sendResponse(res, 403, false, 'Only laboratory staff may resolve enquiries.');
        }

        conversation.status = nextStatus;
        if (nextStatus === 'Resolved') {
            conversation.resolvedAt = new Date();
            conversation.resolvedBy = req.user.id;
        } else {
            conversation.resolvedAt = null;
            conversation.resolvedBy = null;
        }

        await conversation.save();

        const io = req.app.get('io');
        if (io) {
            io.to(`conv:${conversation._id}`).emit('chat:statusUpdated', {
                conversationId: String(conversation._id),
                status: conversation.status,
                conversation
            });
            io.to(`user:${String(conversation.patientUserId)}`).emit('chat:conversationUpdated', {
                conversation
            });
            io.to('role:staff').emit('chat:conversationUpdated', { conversation });
        }

        return sendResponse(res, 200, true, `Conversation marked as ${nextStatus}.`, {
            conversation
        });
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};
