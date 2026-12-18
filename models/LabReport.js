const mongoose = require('mongoose');

const abnormalFlagSchema = new mongoose.Schema(
    {
        key: { type: String, required: true },
        label: { type: String, required: true },
        value: { type: mongoose.Schema.Types.Mixed, required: true },
        flag: { type: String, required: true },
        referenceText: { type: String, default: '' }
    },
    { _id: false }
);

const labReportSchema = new mongoose.Schema(
    {
        reportId: {
            type: String,
            required: true,
            unique: true,
            index: true
        },
        sampleId: {
            type: String,
            required: true,
            index: true
        },
        patientId: {
            type: String,
            required: true,
            index: true
        },
        patientName: {
            type: String,
            required: true
        },
        ageGender: {
            type: String,
            default: ''
        },
        doctorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Doctor',
            default: null
        },
        assignedTechnician: {
            type: String,
            default: 'Tech-A'
        },
        sampleType: {
            type: String,
            default: 'Blood'
        },
        collectionDate: {
            type: String,
            default: ''
        },
        testType: {
            type: String,
            required: true
        },
        testCode: {
            type: String,
            required: true
        },
        templateId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'TestTemplate',
            default: null
        },
        templateVersion: {
            type: Number,
            default: 1
        },
        templateSnapshot: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },
        status: {
            type: String,
            enum: ['Draft', 'Submitted'],
            default: 'Draft'
        },
        results: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
            default: {}
        },
        fieldUnits: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },
        referenceRanges: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },
        abnormalFlags: {
            type: [abnormalFlagSchema],
            default: []
        },
        remarks: {
            type: String,
            default: ''
        },
        submittedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('LabReport', labReportSchema);
