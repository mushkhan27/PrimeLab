const mongoose = require('mongoose');

// A warning the system raises when something looks unusual,
// for example a big discount, a risky payment or many cancelled bills.
const securityAlertSchema = new mongoose.Schema(
    {
        rule: { type: String, required: true },
        severity: { type: String, enum: ['Low', 'Medium', 'High'], default: 'Medium' },
        message: { type: String, required: true },
        billNumber: { type: String, default: '' },
        tranId: { type: String, default: '' },
        actorName: { type: String, default: '' },
        status: { type: String, enum: ['Open', 'Reviewed'], default: 'Open' },
        reviewedByName: { type: String, default: '' },
        reviewedAt: { type: Date, default: null },
        reviewNote: { type: String, default: '' }
    },
    { timestamps: true }
);

securityAlertSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('SecurityAlert', securityAlertSchema, 'primelabAlerts');
