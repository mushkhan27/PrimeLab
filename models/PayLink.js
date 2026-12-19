const mongoose = require('mongoose');

// A short-lived link (and QR code) that lets a patient pay one bill on their own phone.
// We save only a fingerprint (hash) of the secret token, never the token itself,
// so a leaked database does not leak working links.
const payLinkSchema = new mongoose.Schema(
    {
        tokenHash: { type: String, required: true, unique: true },
        billNumber: { type: String, required: true },
        billId: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        createdByName: { type: String, default: '' }
    },
    { timestamps: true }
);

module.exports = mongoose.model('PayLink', payLinkSchema, 'primelabPayLinks');
