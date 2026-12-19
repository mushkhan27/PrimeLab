const mongoose = require('mongoose');

// One line in the audit trail: who did what, and when.
// Each line also stores a "hash" (a fingerprint) of itself and of the line before it.
// If anyone changes or deletes an old line, the fingerprints stop matching,
// and the "Verify log" button on the Security page shows which line was touched.
const auditLogSchema = new mongoose.Schema(
    {
        seq: { type: Number, required: true, unique: true },
        at: { type: Date, required: true },
        action: { type: String, required: true },
        actorId: { type: String, default: '' },
        actorName: { type: String, default: 'System' },
        actorRole: { type: String, default: '' },
        targetType: { type: String, default: '' },
        targetId: { type: String, default: '' },
        summary: { type: String, default: '' },
        details: { type: mongoose.Schema.Types.Mixed, default: {} },
        ip: { type: String, default: '' },
        prevHash: { type: String, required: true },
        hash: { type: String, required: true }
    },
    { minimize: false }
);

auditLogSchema.index({ action: 1, actorId: 1, at: -1 });

// The collection name starts with "primelab" so it never mixes with older data in the shared database.
module.exports = mongoose.model('AuditLog', auditLogSchema, 'primelabAuditLogs');
