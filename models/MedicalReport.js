const mongoose = require('mongoose');

const recommendationSchema = new mongoose.Schema(
    {
        specialty: { type: String, default: 'General Physician' },
        urgency: { type: String, default: 'Routine check-up only' },
        isUrgent: { type: Boolean, default: false },
        reason: { type: String, default: '' },
        nextSteps: { type: [String], default: [] }
    },
    { _id: false }
);

const smsNotificationSchema = new mongoose.Schema(
    {
        status: {
            type: String,
            enum: ['Not Sent', 'Simulated', 'Sent', 'Failed'],
            default: 'Not Sent'
        },
        mode: { type: String, default: '' },
        recipientPhone: { type: String, default: '' },
        messageSid: { type: String, default: '' },
        previewBody: { type: String, default: '' },
        downloadUrl: { type: String, default: '' },
        directPdfUrl: { type: String, default: '' },
        note: { type: String, default: '' },
        sentAt: { type: Date, default: null }
    },
    { _id: false }
);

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
        patientPhone: {
            type: String,
            default: '',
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
        severity: {
            type: String,
            enum: ['Normal', 'Warning', 'Critical'],
            default: 'Normal'
        },
        alertLabel: {
            type: String,
            default: 'Normal'
        },
        recommendation: {
            type: recommendationSchema,
            default: () => ({})
        },
        reportStatus: {
            type: String,
            enum: ['Pending', 'Ready'],
            default: 'Pending'
        },
        readyAt: {
            type: Date,
            default: null
        },
        readyMarkedBy: {
            type: String,
            default: ''
        },
        downloadTokenExpiresAt: {
            type: Date,
            default: null
        },
        smsNotification: {
            type: smsNotificationSchema,
            default: () => ({ status: 'Not Sent' })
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