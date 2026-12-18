const mongoose = require('mongoose');

const anomalyAlertSchema = new mongoose.Schema(
    {
        itemName: {
            type: String,
            required: true,
            trim: true
        },
        batchNo: {
            type: String,
            default: ''
        },
        requestedBy: {
            type: String,
            required: true
        },
        requestedByRole: {
            type: String,
            default: 'Technician'
        },
        expectedStock: {
            type: Number,
            required: true
        },
        reportedPhysicalStock: {
            type: Number,
            required: true
        },
        missingAmount: {
            type: Number,
            required: true
        },
        cycleBaseline: {
            type: Number,
            required: true
        },
        missingPercent: {
            type: Number,
            required: true
        },
        spillTolerancePercent: {
            type: Number,
            required: true
        },
        unit: {
            type: String,
            default: 'bottles'
        },
        isEarlyRestock: {
            type: Boolean,
            default: false
        },
        severity: {
            type: String,
            enum: ['Medium', 'High'],
            default: 'Medium'
        },
        status: {
            type: String,
            enum: ['Open', 'Investigating', 'Resolved', 'Dismissed'],
            default: 'Open'
        },
        reason: {
            type: String,
            default: ''
        },
        linkedPoNumber: {
            type: String,
            default: ''
        },
        ownerNote: {
            type: String,
            default: ''
        },
        reviewedBy: {
            type: String,
            default: ''
        },
        reviewedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

anomalyAlertSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('AnomalyAlert', anomalyAlertSchema);