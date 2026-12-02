
const Sample = require('../models/Sample');

// Create a new sample
exports.createSample = async (req, res) => {
    try {
        const { sampleId, patientId, patientName, testType } = req.body;

        const sample = await Sample.create({
            sampleId,
            patientId,
            patientName,
            testType
        });

        // Real-time notification for new sample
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

        if (!['Collected', 'Processing', 'Completed'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid sample status"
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

        // Real-time notification for status update
        req.app.get('io').emit('sampleUpdated', {
            sampleId: sample.sampleId,
            status: sample.status
        });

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
