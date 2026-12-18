const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema(
    {
        itemName: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        batchNo: {
            type: String,
            required: true,
            trim: true
        },
        quantity: {
            type: Number,
            required: true,
            default: 0
        },
        minThreshold: {
            type: Number,
            default: 10
        },
        unit: {
            type: String,
            default: 'bottles'
        },
        expiryDate: {
            type: String,
            required: true
        },
        // Added for Module 3: Silent Theft & Anomaly Detection
        totalDeducted: {
            type: Number,
            default: 0,
            min: 0
        },
        spillTolerancePercent: {
            type: Number,
            default: 5,
            min: 0,
            max: 100
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('Inventory', inventorySchema);