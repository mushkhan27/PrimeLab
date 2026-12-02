
const Sample = require('../models/Sample');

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


// Create a new sample
exports.createSample = async (req, res) => {
    try {
        const {
            sampleId,
            patientId,
            patientName,
            testType,
            doctorId
        } = req.body;

        const sample = await Sample.create({
            sampleId,
            patientId,
            patientName,
            testType,
            doctorId
        });

        // Real-time notification
        req.app.get('io').emit('sampleCreated', {
            sampleId: sample.sampleId,
            status: sample.status
        });

        res.status(201).json({
            success: true,
            message: "Sample created successfully",
            data: sample
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
};


// Get all samples
exports.getAllSamples = async (req, res) => {
    try {
        const samples = await Sample.find();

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

        // Real-time notification
        req.app.get('io').emit('sampleUpdated', {
            sampleId: sample.sampleId,
            status: sample.status
        });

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
