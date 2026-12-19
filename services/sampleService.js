const mongoose = require('mongoose');
const Sample = require('../models/Sample');
const { generateSampleId } = require('./sampleIdService');

const MAX_COLLISION_RETRIES = 5;

function isDuplicateSampleIdError(error) {
    if (!error || error.code !== 11000) {
        return false;
    }
    if (error.keyPattern && error.keyPattern.sampleId) {
        return true;
    }
    return String(error.message || '').includes('sampleId');
}

/**
 * Registers a new sample with an atomic server-generated Sample ID (PL-YYYYMMDD-XXXX)
 * and bounded retries in case of a rare duplicate-key collision.
 * Reused by both manual lab sample registration and Home Blood Collection completion.
 */
async function createSampleRecord({
    patientId,
    patientName,
    testType,
    doctorId,
    source = 'Lab',
    homeCollectionBookingId = null,
    io = null
}) {
    if (!patientId || !patientName || !testType || !doctorId) {
        const err = new Error('patientId, patientName, testType, and doctorId are required.');
        err.statusCode = 400;
        throw err;
    }

    if (!mongoose.isValidObjectId(doctorId)) {
        const err = new Error('doctorId is not a valid ObjectId.');
        err.statusCode = 400;
        throw err;
    }

    let lastError = null;

    for (let attempt = 1; attempt <= MAX_COLLISION_RETRIES; attempt++) {
        const sampleId = await generateSampleId();
        try {
            const sample = await Sample.create({
                sampleId,
                patientId: String(patientId).trim(),
                patientName: String(patientName).trim(),
                testType: String(testType).trim().toLowerCase() === 'cbc test'
                    ? 'CBC'
                    : String(testType).trim(),
                doctorId,
                source,
                homeCollectionBookingId: homeCollectionBookingId || null
            });

            if (io) {
                // Emit live Kanban updates only to authenticated staff rooms
                io.to('role:staff').emit('sampleCreated', {
                    sampleId: sample.sampleId,
                    status: sample.status,
                    testType: sample.testType,
                    source: sample.source
                });
            }

            return sample;
        } catch (error) {
            if (isDuplicateSampleIdError(error) && attempt < MAX_COLLISION_RETRIES) {
                lastError = error;
                continue;
            }
            throw error;
        }
    }

    throw lastError || new Error('Failed to generate a unique Sample ID after retries.');
}

module.exports = {
    createSampleRecord,
    MAX_COLLISION_RETRIES
};
