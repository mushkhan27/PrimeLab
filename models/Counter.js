const mongoose = require('mongoose');

// Atomic counter collection used for sequential, race-safe IDs (e.g. Sample IDs, Booking Codes).
const counterSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            required: true
        },
        seq: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('Counter', counterSchema);
