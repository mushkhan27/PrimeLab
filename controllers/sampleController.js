
const Sample = require('../models/Sample');
const { createSampleRecord } = require('../services/sampleService');
const { isStaffRole } = require('../socket/socketAuth');

// Send commission information to Argha's API
async function logDoctorCommission(sample) {

    const response = await fetch(
        'http://localhost:1631/api/commissions/log',
        {
            method: 'POST',

            headers: {
                'Content-Type': 'application/json'
            },

            body: JSON.stringify({
                sampleId: sample.sampleId,
                doctorId: sample.doctorId,
                patientId: sample.patientId,
                testType: sample.testType
            }),

            signal: AbortSignal.timeout(5000)
        }
    );

    const result = await response.json();

    // Commission has already been recorded
    if (
        response.status === 409 &&
        result.message ===
        'Commission for this sample is already logged.'
    ) {
        return {
            success: true,
            message: "Commission already logged"
        };
    }

    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "Commission logging failed"
        );
    }

    return result;
}


// Create a new sample (Sample ID is always auto-generated on the backend)
exports.createSample = async (req, res) => {
    try {
        const body = req.body || {};

        if (body.sampleId !== undefined && String(body.sampleId).trim() !== '') {
            return res.status(400).json({
                success: false,
                message: 'Sample IDs are generated automatically by the server and cannot be supplied manually.'
            });
        }

        const {
            patientId,
            patientName,
            testType,
            doctorId
        } = body;

        const sample = await createSampleRecord({
            patientId,
            patientName,
            testType,
            doctorId,
            source: 'Lab',
            io: req.app.get('io')
        });

        res.status(201).json({
            success: true,
            message: `Sample registered successfully with ID ${sample.sampleId}.`,
            data: sample
        });

    } catch (error) {
        const statusCode = error.statusCode || 400;
        res.status(statusCode).json({
            success: false,
            message: error.message
        });
    }
};


// Get samples (staff sees all samples; patients only see their own patientId records)
exports.getAllSamples = async (req, res) => {
    try {
        const filter = {};
        if (req.user && !isStaffRole(req.user.role)) {
            const patientKey = String(req.user.badgeOrPatientId || '').trim();
            if (!patientKey) {
                return res.status(200).json({ success: true, data: [] });
            }
            filter.patientId = patientKey;
        }

        const samples = await Sample.find(filter).sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: samples
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// Update sample status
exports.updateSampleStatus = async (req, res) => {
    try {
        const { status } = req.body;

        if (!['Collected', 'Processing', 'Completed']
            .includes(status)) {

            return res.status(400).json({
                success: false,
                message: "Invalid sample status"
            });
        }

        const existingSample = await Sample.findOne({
            sampleId: req.params.sampleId
        });

        if (!existingSample) {
            return res.status(404).json({
                success: false,
                message: "Sample not found"
            });
        }

        if (status === 'Completed' &&
            !existingSample.doctorId) {

            return res.status(400).json({
                success: false,
                message: "Doctor ID is required to complete this sample"
            });
        }

        const sample = await Sample.findOneAndUpdate(
            { sampleId: req.params.sampleId },
            { status },
            { new: true, runValidators: true }
        );

        if (!sample) {
            return res.status(404).json({
                success: false,
                message: "Sample not found"
            });
        }

        // Real-time notification to authenticated staff rooms
        const io = req.app.get('io');
        if (io) {
            io.to('role:staff').emit('sampleUpdated', {
                sampleId: sample.sampleId,
                status: sample.status
            });
        }

        // Connect with Doctor Commission feature
        if (sample.status === 'Completed') {

            try {
                const commission =
                    await logDoctorCommission(sample);

                return res.status(200).json({
                    success: true,
                    message: "Sample completed and commission logged",
                    data: sample,
                    commission
                });

            } catch (error) {

                return res.status(502).json({
                    success: false,
                    message: "Sample completed but commission logging failed. Retry completion.",
                    commissionLogged: false,
                    data: sample
                });
            }
        }

        res.status(200).json({
            success: true,
            message: "Sample status updated successfully",
            data: sample
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
};
