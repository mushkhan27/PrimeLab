const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { isStaffRole } = require('../socket/socketAuth');

const MAX_MESSAGE_LENGTH = 2000;

function canAccessConversation(user, conversation) {
    if (!user || !conversation) return false;
    if (isStaffRole(user.role)) return true;
    return String(conversation.patientUserId) === String(user.id);
}

function makeRoomName(conversationId) {
    return `conv:${String(conversationId)}`;
}

async function findAccessibleConversation(conversationId, user) {
    if (!mongoose.isValidObjectId(conversationId)) {
        const err = new Error('Invalid conversation ID.');
        err.statusCode = 400;
        throw err;
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
        const err = new Error('Conversation not found.');
        err.statusCode = 404;
        throw err;
    }

    if (!canAccessConversation(user, conversation)) {
        const err = new Error('Access denied to this conversation.');
        err.statusCode = 403;
        throw err;
    }

    return conversation;
}

/**
 * Persists a chat message in MongoDB BEFORE emitting Socket.io events to authorized
 * private conversation rooms. Prevents duplicates via clientMessageId idempotency.
 */
async function persistAndBroadcastMessage({
    conversationId,
    user,
    content,
    clientMessageId = null,
    io = null
}) {
    const text = String(content || '').trim();
    if (!text) {
        const err = new Error('Message content cannot be empty.');
        err.statusCode = 400;
        throw err;
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
        const err = new Error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
        err.statusCode = 400;
        throw err;
    }

    const conversation = await findAccessibleConversation(conversationId, user);
    if (conversation.status === 'Resolved') {
        const err = new Error('This conversation is resolved. Reopen it before sending a message.');
        err.statusCode = 409;
        throw err;
    }

    const cleanClientId =
        clientMessageId && String(clientMessageId).trim()
            ? String(clientMessageId).trim().slice(0, 80)
            : undefined;

    if (cleanClientId) {
        const duplicate = await Message.findOne({
            conversationId: conversation._id,
            senderId: user.id,
            clientMessageId: cleanClientId
        });
        if (duplicate) {
            return { message: duplicate, conversation, deduplicated: true };
        }
    }

    const senderIsStaff = isStaffRole(user.role);

    const msgDoc = await Message.create({
        conversationId: conversation._id,
        senderId: user.id,
        senderName: user.name,
        senderRole: user.role,
        content: text,
        ...(cleanClientId ? { clientMessageId: cleanClientId } : {}),
        readByPatient: !senderIsStaff,
        readByStaff: senderIsStaff
    });

    conversation.lastMessagePreview = text.slice(0, 140);
    conversation.lastMessageAt = msgDoc.createdAt || new Date();
    conversation.lastSenderRole = user.role;

    if (senderIsStaff) {
        conversation.unreadByPatient = (conversation.unreadByPatient || 0) + 1;
        if (conversation.status === 'Open') {
            conversation.status = 'In Progress';
        }
        if (!conversation.assignedStaffId) {
            conversation.assignedStaffId = user.id;
            conversation.assignedStaffName = user.name;
        }
    } else {
        conversation.unreadByStaff = (conversation.unreadByStaff || 0) + 1;
    }

    await conversation.save();

    if (io) {
        const room = makeRoomName(conversation._id);
        const payload = {
            conversationId: String(conversation._id),
            message: msgDoc,
            conversation
        };
        // Emit only to authorized room + relevant participant rooms (never io.emit globally)
        io.to(room).emit('chat:message', payload);
        io.to(`user:${String(conversation.patientUserId)}`).emit('chat:conversationUpdated', {
            conversation
        });
        io.to('role:staff').emit('chat:conversationUpdated', {
            conversation
        });
    }

    return { message: msgDoc, conversation, deduplicated: false };
}

/**
 * Marks messages in a conversation as read for the authenticated participant
 * and notifies the private conversation room.
 */
async function markConversationAsRead({ conversationId, user, io = null }) {
    const conversation = await findAccessibleConversation(conversationId, user);
    const senderIsStaff = isStaffRole(user.role);
    const now = new Date();

    if (senderIsStaff) {
        await Message.updateMany(
            { conversationId: conversation._id, readByStaff: false },
            { $set: { readByStaff: true, readAt: now } }
        );
        conversation.unreadByStaff = 0;
    } else {
        await Message.updateMany(
            { conversationId: conversation._id, readByPatient: false },
            { $set: { readByPatient: true, readAt: now } }
        );
        conversation.unreadByPatient = 0;
    }

    await conversation.save();

    if (io) {
        const payload = {
            conversationId: String(conversation._id),
            readerRole: user.role,
            readAt: now.toISOString(),
            conversation
        };
        io.to(makeRoomName(conversation._id)).emit('chat:read', payload);
        io.to(`user:${String(conversation.patientUserId)}`).emit('chat:conversationUpdated', {
            conversation
        });
        io.to('role:staff').emit('chat:conversationUpdated', { conversation });
    }

    return conversation;
}

module.exports = {
    MAX_MESSAGE_LENGTH,
    canAccessConversation,
    makeRoomName,
    findAccessibleConversation,
    persistAndBroadcastMessage,
    markConversationAsRead
};
