const mongoose = require('mongoose');
const HomeCollectionBooking = require('../models/HomeCollectionBooking');
const { TIME_SLOTS } = HomeCollectionBooking;
const TestTemplate = require('../models/TestTemplate');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const {
    generateBookingCode,
    generateConversationCode
} = require('../services/sampleIdService');
const {
    getServerApiKey,
    getLabOrigin,
    buildExternalDirectionsUrl,
    geocodeAddress,
    computeDrivingRoute
} = require('../services/googleMapsService');
const {
    canTransitionStatus,
    appendHistory,
    registerSamplesForCompletedCollection
} = require('../services/homeCollectionService');
const { isStaffRole } = require('../socket/socketAuth');

function sendResponse(res, statusCode, success, message, data = null) {
    return res.status(statusCode).json({ success, message, data });
}

function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function emitPrivacySafeBookingUpdate(io, booking) {
    if (!io || !booking) return;
    // Never broadcast patient street addresses or phone numbers in Socket.io payloads
    const safePayload = {
        bookingId: String(booking._id),
        bookingCode: booking.bookingCode,
        status: booking.status,
        samplesRegistered: booking.samplesRegistered,
        updatedAt: booking.updatedAt
    };
    io.to(`user:${String(booking.patientUserId)}`).emit('homeCollectionUpdated', safePayload);
    io.to('role:staff').emit('homeCollectionUpdated', safePayload);
}

function attachDirectionsLink(booking) {
    const plain = typeof booking.toObject === 'function' ? booking.toObject() : { ...booking };
    plain.externalDirectionsUrl = buildExternalDirectionsUrl({
        destinationAddress: plain.address?.formattedAddress,
        destinationLat: plain.location?.lat,
        destinationLng: plain.location?.lng
    });
    return plain;
}

// GET /api/home-collection/config
exports.getHomeCollectionConfig = async (_req, res) => {
    const origin = getLabOrigin();
    return sendResponse(res, 200, true, 'Home collection configuration loaded.', {
        timeSlots: TIME_SLOTS,
        serverRoutingConfigured: (process.env.MAP_PROVIDER || 'osm') === 'osm' || Boolean(getServerApiKey()),
        labOrigin: { address: origin.address, lat: origin.lat, lng: origin.lng }
    });
};

// GET /api/home-collection/collectors (Staff only)
exports.getCollectors = async (_req, res) => {
    try {
        const staff = await User.find({ role: { $in: ['Technician', 'Manager', 'Owner'] } })
            .select('_id name role badgeOrPatientId')
            .sort({ name: 1 })
            .lean();
        return sendResponse(res, 200, true, 'Collection staff loaded.', staff);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/home-collection/bookings
exports.getBookings = async (req, res) => {
    try {
        const staff = isStaffRole(req.user.role);
        const filter = {};

        if (!staff) {
            filter.patientUserId = req.user.id;
        } else {
            if (req.query.status && req.query.status !== 'All') {
                filter.status = req.query.status;
            }
            if (req.query.date) {
                filter.preferredDate = String(req.query.date).trim();
            }
            const search = String(req.query.q || '').trim();
            if (search) {
                const rx = new RegExp(escapeRegex(search), 'i');
                filter.$or = [
                    { bookingCode: rx },
                    { patientName: rx },
                    { patientId: rx },
                    { 'address.formattedAddress': rx },
                    { 'address.area': rx }
                ];
            }
        }

        const bookings = await HomeCollectionBooking.find(filter)
            .sort({ createdAt: -1 })
            .limit(100);

        return sendResponse(
            res,
            200,
            true,
            'Home collection bookings fetched.',
            bookings.map(attachDirectionsLink)
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// POST /api/home-collection/bookings
exports.createBooking = async (req, res) => {
    try {
        const body = req.body || {};
        const contactPhone = String(body.contactPhone || '').trim();
        const formattedAddress = String(
            body.formattedAddress || body.address?.formattedAddress || ''
        ).trim();
        const area = String(body.area || body.address?.area || '').trim();
        const landmark = String(body.landmark || body.address?.landmark || '').trim();
        const preferredDate = String(body.preferredDate || '').trim();
        const preferredTimeSlot = String(body.preferredTimeSlot || '').trim();
        const collectionInstructions = String(body.collectionInstructions || '').trim();
        const rawTests = Array.isArray(body.selectedTests) ? body.selectedTests : [];

        if (!contactPhone || contactPhone.length < 7) {
            return sendResponse(res, 400, false, 'A valid contact phone number is required.');
        }
        if (!formattedAddress || formattedAddress.length < 5) {
            return sendResponse(res, 400, false, 'Complete collection street address is required.');
        }
        if (!preferredDate || !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
            return sendResponse(res, 400, false, 'Preferred collection date (YYYY-MM-DD) is required.');
        }
        if (!TIME_SLOTS.includes(preferredTimeSlot)) {
            return sendResponse(res, 400, false, 'Please select a valid collection time slot.');
        }
        if (rawTests.length === 0) {
            return sendResponse(res, 400, false, 'Select at least one laboratory test.');
        }

        // Verify all selected tests correspond to active TestTemplate documents in MongoDB
        const activeTemplates = await TestTemplate.find({ isActive: true }).lean();
        const resolvedTests = [];
        for (const t of rawTests) {
            const needle = String(t || '').trim().toLowerCase();
            const match = activeTemplates.find(
                (tpl) =>
                    tpl.testName.toLowerCase() === needle ||
                    tpl.testCode.toLowerCase() === needle ||
                    (tpl.aliases || []).some((a) => a.toLowerCase() === needle)
            );
            if (!match) {
                return sendResponse(
                    res,
                    400,
                    false,
                    `Selected test "${t}" is not an active test in the laboratory catalog.`
                );
            }
            if (!resolvedTests.includes(match.testName)) {
                resolvedTests.push(match.testName);
            }
        }

        let doctorId = null;
        if (body.doctorId) {
            if (!mongoose.isValidObjectId(body.doctorId)) {
                return sendResponse(res, 400, false, 'Invalid doctorId.');
            }
            const docExists = await Doctor.exists({ _id: body.doctorId });
            if (!docExists) {
                return sendResponse(res, 404, false, 'Selected referring doctor was not found.');
            }
            doctorId = body.doctorId;
        }

        let lat = body.lat ?? body.location?.lat ?? null;
        let lng = body.lng ?? body.location?.lng ?? null;
        let placeId = String(body.placeId || body.location?.placeId || '').trim();
        let locationSource = 'manual';

        if (lat !== null && lat !== '' && lng !== null && lng !== '') {
            lat = Number(lat);
            lng = Number(lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
                return sendResponse(res, 400, false, 'Invalid map latitude/longitude coordinates.');
            }
            locationSource = placeId ? 'places' : 'map_pin';
        } else {
            lat = null;
            lng = null;
            const geo = await geocodeAddress(formattedAddress);
            if (geo.available) {
                lat = geo.lat;
                lng = geo.lng;
                placeId = geo.placeId || '';
                locationSource = 'geocoded';
            }
        }

        const staff = isStaffRole(req.user.role);
        const patientId =
            staff && body.patientId
                ? String(body.patientId).trim()
                : req.user.badgeOrPatientId || `PAT-${String(req.user.id).slice(-6).toUpperCase()}`;
        const patientName =
            staff && body.patientName ? String(body.patientName).trim() : req.user.name;

        const bookingCode = await generateBookingCode();

        const booking = await HomeCollectionBooking.create({
            bookingCode,
            patientUserId: req.user.id,
            patientId,
            patientName,
            contactPhone,
            selectedTests: resolvedTests,
            doctorId,
            address: { formattedAddress, area, landmark },
            location: { lat, lng, placeId, source: locationSource },
            preferredDate,
            preferredTimeSlot,
            collectionInstructions,
            status: 'Requested', // Never auto-confirmed without staff review
            statusHistory: [
                {
                    status: 'Requested',
                    changedByName: req.user.name,
                    changedByRole: req.user.role,
                    note: 'Booking submitted; awaiting staff confirmation.'
                }
            ]
        });

        emitPrivacySafeBookingUpdate(req.app.get('io'), booking);

        return sendResponse(
            res,
            201,
            true,
            `Home blood collection requested (${booking.bookingCode}). Staff confirmation pending.`,
            attachDirectionsLink(booking)
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/home-collection/bookings/:id/confirm (Staff only)
exports.confirmBooking = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        const check = canTransitionStatus(booking.status, 'Confirmed', req.user.role);
        if (!check.ok) {
            return sendResponse(res, 409, false, check.message);
        }

        if (req.body?.doctorId) {
            if (!mongoose.isValidObjectId(req.body.doctorId)) {
                return sendResponse(res, 400, false, 'Invalid doctorId.');
            }
            booking.doctorId = req.body.doctorId;
        }

        booking.status = 'Confirmed';
        appendHistory(booking, 'Confirmed', req.user, req.body?.note || 'Appointment confirmed.');
        await booking.save();

        emitPrivacySafeBookingUpdate(req.app.get('io'), booking);
        return sendResponse(res, 200, true, 'Booking confirmed.', attachDirectionsLink(booking));
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/home-collection/bookings/:id/decline (Staff only)
exports.declineBooking = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        const check = canTransitionStatus(booking.status, 'Declined', req.user.role);
        if (!check.ok) {
            return sendResponse(res, 409, false, check.message);
        }

        const reason = String(req.body?.reason || '').trim();
        booking.status = 'Declined';
        booking.declineOrCancelReason = reason;
        appendHistory(booking, 'Declined', req.user, reason || 'Booking declined by staff.');
        await booking.save();

        emitPrivacySafeBookingUpdate(req.app.get('io'), booking);
        return sendResponse(res, 200, true, 'Booking declined.', attachDirectionsLink(booking));
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/home-collection/bookings/:id/assign (Staff only)
exports.assignCollector = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        if (booking.status !== 'Confirmed' && booking.status !== 'Assigned') {
            return sendResponse(
                res,
                409,
                false,
                'Only Confirmed bookings can be assigned to a collection worker.'
            );
        }

        const { collectorId, collectorName, doctorId } = req.body || {};
        let assignedId = null;
        let assignedName = String(collectorName || '').trim();

        if (collectorId) {
            if (!mongoose.isValidObjectId(collectorId)) {
                return sendResponse(res, 400, false, 'Invalid collectorId.');
            }
            const worker = await User.findById(collectorId).select('_id name role').lean();
            if (!worker || !isStaffRole(worker.role)) {
                return sendResponse(res, 400, false, 'Collector must be an authorized staff user.');
            }
            assignedId = worker._id;
            assignedName = worker.name;
        }

        if (!assignedName) {
            return sendResponse(res, 400, false, 'Collector assignment is required.');
        }

        if (doctorId) {
            if (!mongoose.isValidObjectId(doctorId)) {
                return sendResponse(res, 400, false, 'Invalid doctorId.');
            }
            booking.doctorId = doctorId;
        }

        booking.assignedCollectorId = assignedId;
        booking.assignedCollectorName = assignedName;
        booking.status = 'Assigned';
        appendHistory(booking, 'Assigned', req.user, `Assigned to ${assignedName}`);
        await booking.save();

        emitPrivacySafeBookingUpdate(req.app.get('io'), booking);
        return sendResponse(
            res,
            200,
            true,
            `Collector ${assignedName} assigned.`,
            attachDirectionsLink(booking)
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/home-collection/bookings/:id/status
exports.updateBookingStatus = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        const staff = isStaffRole(req.user.role);
        if (!staff && String(booking.patientUserId) !== String(req.user.id)) {
            return sendResponse(res, 403, false, 'Access denied to this booking.');
        }

        const nextStatus = String(req.body?.status || '').trim();
        const check = canTransitionStatus(booking.status, nextStatus, req.user.role);
        if (!check.ok) {
            return sendResponse(res, 409, false, check.message);
        }

        if (req.body?.doctorId && staff) {
            if (!mongoose.isValidObjectId(req.body.doctorId)) {
                return sendResponse(res, 400, false, 'Invalid doctorId.');
            }
            booking.doctorId = req.body.doctorId;
        }

        if (nextStatus === 'Cancelled') {
            booking.declineOrCancelReason = String(req.body?.reason || '').trim();
        }

        let createdSamples = [];
        if (nextStatus === 'Collected') {
            const regResult = await registerSamplesForCompletedCollection(
                booking,
                req.app.get('io')
            );
            createdSamples = regResult.createdSamples;
        }

        booking.status = nextStatus;
        appendHistory(
            booking,
            nextStatus,
            req.user,
            req.body?.reason || req.body?.note || ''
        );
        await booking.save();

        emitPrivacySafeBookingUpdate(req.app.get('io'), booking);

        return sendResponse(
            res,
            200,
            true,
            nextStatus === 'Collected'
                ? `Collection completed and ${booking.linkedSamples.length} sample(s) registered in Sample Tracker.`
                : `Booking updated to ${nextStatus}.`,
            {
                booking: attachDirectionsLink(booking),
                createdSamples
            }
        );
    } catch (error) {
        return sendResponse(res, error.statusCode || 500, false, error.message);
    }
};

// POST /api/home-collection/bookings/:id/route (Staff only)
exports.calculateBookingRoute = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        const result = await computeDrivingRoute({
            destinationAddress: booking.address?.formattedAddress,
            destinationLat: booking.location?.lat,
            destinationLng: booking.location?.lng
        });

        booking.routeInfo = {
            available: Boolean(result.available),
            originAddress: result.originAddress || '',
            distanceText: result.distanceText || '',
            distanceMeters: result.distanceMeters ?? null,
            durationText: result.durationText || '',
            durationSeconds: result.durationSeconds ?? null,
            encodedPolyline: result.encodedPolyline || '',
            calculatedAt: result.available ? result.calculatedAt : null,
            errorNote: result.available ? '' : result.reason || ''
        };
        await booking.save();

        return sendResponse(
            res,
            200,
            true,
            result.available
                ? 'Driving route calculated successfully.'
                : 'Route unavailable; external directions link provided.',
            {
                routeInfo: booking.routeInfo,
                externalDirectionsUrl: result.externalDirectionsUrl,
                booking: attachDirectionsLink(booking)
            }
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// POST /api/home-collection/bookings/:id/enquiry (Link booking to PrimeLab Connect conversation)
exports.createOrGetBookingEnquiry = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return sendResponse(res, 400, false, 'Invalid booking ID.');
        }
        const booking = await HomeCollectionBooking.findById(req.params.id);
        if (!booking) {
            return sendResponse(res, 404, false, 'Booking not found.');
        }

        const staff = isStaffRole(req.user.role);
        if (!staff && String(booking.patientUserId) !== String(req.user.id)) {
            return sendResponse(res, 403, false, 'Access denied to this booking.');
        }

        if (booking.linkedConversationId) {
            const existing = await Conversation.findById(booking.linkedConversationId).lean();
            if (existing) {
                return sendResponse(res, 200, true, 'Linked conversation found.', {
                    conversation: existing
                });
            }
        }

        const conversationCode = await generateConversationCode();
        const firstText =
            String(req.body?.message || '').trim() ||
            `Enquiry regarding Home Blood Collection booking ${booking.bookingCode} scheduled for ${booking.preferredDate} (${booking.preferredTimeSlot}).`;

        const conversation = await Conversation.create({
            conversationCode,
            patientUserId: booking.patientUserId,
            patientId: booking.patientId,
            patientName: booking.patientName,
            subject: `Home Collection: ${booking.bookingCode}`,
            category: 'Home Blood Collection',
            status: 'Open',
            linkedBookingId: booking._id,
            linkedBookingCode: booking.bookingCode,
            lastMessagePreview: firstText.slice(0, 140),
            lastMessageAt: new Date(),
            lastSenderRole: req.user.role,
            unreadByStaff: staff ? 0 : 1,
            unreadByPatient: staff ? 1 : 0
        });

        await Message.create({
            conversationId: conversation._id,
            senderId: req.user.id,
            senderName: req.user.name,
            senderRole: req.user.role,
            content: firstText,
            readByPatient: !staff,
            readByStaff: staff
        });

        booking.linkedConversationId = conversation._id;
        await booking.save();

        const io = req.app.get('io');
        if (io) {
            io.to('role:staff').emit('chat:conversationCreated', { conversation });
            io.to(`user:${String(booking.patientUserId)}`).emit('chat:conversationCreated', {
                conversation
            });
        }

        return sendResponse(res, 201, true, 'Home collection enquiry created in PrimeLab Connect.', {
            conversation
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};
