const { createSampleRecord } = require('./sampleService');
const { isStaffRole } = require('../socket/socketAuth');

const ALLOWED_TRANSITIONS = {
    Requested: ['Confirmed', 'Declined', 'Cancelled'],
    Confirmed: ['Assigned', 'Declined', 'Cancelled'],
    Assigned: ['On the Way', 'Cancelled'],
    'On the Way': ['Arrived'],
    Arrived: ['Collected'],
    Collected: [],
    Cancelled: [],
    Declined: []
};

function canTransitionStatus(currentStatus, nextStatus, userRole) {
    const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
        return {
            ok: false,
            message: `Invalid status transition from "${currentStatus}" to "${nextStatus}".`
        };
    }

    const staff = isStaffRole(userRole);
    if (!staff && nextStatus !== 'Cancelled') {
        return {
            ok: false,
            message: 'Only authorized laboratory staff may perform operational collection updates.'
        };
    }

    return { ok: true };
}

function appendHistory(booking, status, user, note = '') {
    booking.statusHistory.push({
        status,
        changedByName: user?.name || 'System',
        changedByRole: user?.role || '',
        note,
        changedAt: new Date()
    });
}

/**
 * Registers one Sample per requested test via the shared atomic sampleService
 * when a Home Blood Collection reaches "Collected".
 * Idempotent: tracks linkedSamples per testType so retries recover partial failures
 * without creating duplicate samples.
 */
async function registerSamplesForCompletedCollection(booking, io = null) {
    if (booking.samplesRegistered) {
        return { createdSamples: [], alreadyRegistered: true };
    }

    if (!booking.doctorId) {
        const err = new Error(
            'A referring Doctor must be assigned on the booking before completing collection and registering samples.'
        );
        err.statusCode = 400;
        throw err;
    }

    const alreadyLinkedTests = new Set(
        (booking.linkedSamples || []).map((entry) => entry.testType)
    );
    const newlyCreated = [];

    for (const testType of booking.selectedTests) {
        if (alreadyLinkedTests.has(testType)) {
            continue;
        }

        const sample = await createSampleRecord({
            patientId: booking.patientId,
            patientName: booking.patientName,
            testType,
            doctorId: booking.doctorId,
            source: 'HomeCollection',
            homeCollectionBookingId: booking._id,
            io
        });

        booking.linkedSamples.push({
            sampleId: sample.sampleId,
            testType: sample.testType,
            createdAt: new Date()
        });
        newlyCreated.push(sample);

        // Save after each sample so a partial failure on subsequent tests never duplicates earlier ones
        await booking.save();
    }

    booking.samplesRegistered = true;
    await booking.save();

    return { createdSamples: newlyCreated, alreadyRegistered: false };
}

module.exports = {
    ALLOWED_TRANSITIONS,
    canTransitionStatus,
    appendHistory,
    registerSamplesForCompletedCollection
};
