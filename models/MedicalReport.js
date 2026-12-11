const mongoose = require('mongoose');

const medicalReportSchema = new mongoose.Schema(
    {
        reportId: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        sampleId: {
            type: String,
            default: ''
        },
        patientId: {
            type: String,
            required: true,
            trim: true
        },
        patientName: {
            type: String,
            required: true,
            trim: true
        },
        testType: {
            type: String,
            required: true,
            trim: true
        },
        resultValue: {
            type: Number,
            required: true
        },
        unit: {
            type: String,
            default: 'mg/dL'
        },
        referenceRange: {
            type: String,
            default: ''
        },
        flag: {
            type: String,
            enum: ['Normal', 'High', 'Low'],
            default: 'Normal'
        },
        issuedBy: {
            type: String,
            default: 'PrimeLab Pathology Desk'
        },
        verificationHash: {
            type: String,
            required: true
        },
        scanCount: {
            type: Number,
            default: 0
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('MedicalReport', medicalReportSchema);