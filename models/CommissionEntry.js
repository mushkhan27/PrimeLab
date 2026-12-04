const mongoose = require('mongoose');

// One document = the commission earned from ONE completed test (one sample).
// sampleId is unique, so the same sample can never be counted twice.
const commissionEntrySchema = new mongoose.Schema(
    {
        doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', required: true },
        sampleId: { type: String, required: true, unique: true },
        patientId: { type: String },
        testType: { type: String, required: true },
        testPrice: { type: Number, required: true },
        commissionPercent: { type: Number, required: true },
        commissionAmount: { type: Number, required: true },
        status: { type: String, enum: ['Owed', 'Paid'], default: 'Owed' },
        paidAt: { type: Date }
    },
    { timestamps: true }
);

module.exports = mongoose.model('CommissionEntry', commissionEntrySchema);
