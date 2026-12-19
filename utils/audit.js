const crypto = require('crypto');
const AuditLog = require('../models/AuditLog');

// ===== Audit trail with a "chain of fingerprints" =====
// Every line stores the fingerprint (SHA-256 hash) of the line before it.
// Change or delete an old line and the chain breaks, and verifyChain() finds the broken spot.

// Turns any value into text the same way every time (keys in A-Z order),
// so the same data always gives the same fingerprint.
function stable(value) {
    if (value === null || value === undefined) {
        return 'null';
    }
    if (Array.isArray(value)) {
        return '[' + value.map(stable).join(',') + ']';
    }
    if (typeof value === 'object') {
        return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    }
    return JSON.stringify(value);
}

function computeHash(entry) {
    const content = stable({
        seq: entry.seq,
        at: new Date(entry.at).toISOString(),
        action: entry.action,
        actorId: entry.actorId,
        actorName: entry.actorName,
        actorRole: entry.actorRole,
        targetType: entry.targetType,
        targetId: entry.targetId,
        summary: entry.summary,
        details: entry.details,
        prevHash: entry.prevHash
    });
    return crypto.createHash('sha256').update(content).digest('hex');
}

// Finds out who did the action from the logged-in user on the request.
function actorFrom(req) {
    if (req && req.user) {
        return { id: String(req.user.id || ''), name: req.user.name || 'Unknown', role: req.user.role || '' };
    }
    return { id: '', name: 'System', role: '' };
}

// Writes one line to the audit trail. It never throws: a problem with the log
// must not stop a bill from being paid.
//   logAudit({ req, actor, action, targetType, targetId, summary, details })
async function logAudit(input) {
    const actor = input.actor || actorFrom(input.req);
    // Keep details plain (text, numbers, true/false) so the fingerprint stays the same after saving.
    const details = JSON.parse(JSON.stringify(input.details || {}));

    for (let attempt = 0; attempt < 30; attempt++) {
        try {
            const last = await AuditLog.findOne().sort({ seq: -1 }).lean();
            const entry = {
                seq: last ? last.seq + 1 : 1,
                at: new Date(),
                action: input.action,
                actorId: actor.id || '',
                actorName: actor.name || 'System',
                actorRole: actor.role || '',
                targetType: input.targetType || '',
                targetId: String(input.targetId || ''),
                summary: input.summary || '',
                details,
                ip: (input.req && input.req.ip) || '',
                prevHash: last ? last.hash : 'GENESIS'
            };
            entry.hash = computeHash(entry);
            return await AuditLog.create(entry);
        } catch (error) {
            // Two actions at the same moment can pick the same number. Try again with the next one.
            if (error && error.code === 11000) {
                await new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
                continue;
            }
            console.log('Audit log problem:', error.message);
            return null;
        }
    }
    return null;
}

// Walks the whole trail from the start and checks every fingerprint.
async function verifyChain() {
    let expectedSeq = 1;
    let previousHash = 'GENESIS';
    let total = 0;

    const cursor = AuditLog.find().sort({ seq: 1 }).lean().cursor();
    for await (const entry of cursor) {
        total += 1;
        if (entry.seq !== expectedSeq) {
            return { ok: false, total, badSeq: expectedSeq, reason: 'Entry #' + expectedSeq + ' is missing. Someone may have deleted it.', headHash: previousHash };
        }
        if (entry.prevHash !== previousHash) {
            return { ok: false, total, badSeq: entry.seq, reason: 'Entry #' + entry.seq + ' does not link to the entry before it.', headHash: previousHash };
        }
        if (computeHash(entry) !== entry.hash) {
            return { ok: false, total, badSeq: entry.seq, reason: 'Entry #' + entry.seq + ' was changed after it was saved.', headHash: previousHash };
        }
        previousHash = entry.hash;
        expectedSeq += 1;
    }
    return { ok: true, total, badSeq: null, reason: '', headHash: previousHash };
}

module.exports = { logAudit, verifyChain, actorFrom, computeHash };
