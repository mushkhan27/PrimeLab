const mongoose = require('mongoose');

// One document = one referring doctor.
// owedCommission is the total money we still have to pay this doctor.
const doctorSchema = new mongoose.Schema(
    {
        doctorName: { type: String, required: true },
        specialty: { type: String },
        commissionPercent: { type: Number, default: 5, min: 0, max: 100 },
        owedCommission: { type: Number, default: 0 }
    },
    { timestamps: true }
);

module.exports = mongoose.model('Doctor', doctorSchema);
