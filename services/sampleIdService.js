const Counter = require('../models/Counter');

const DEFAULT_TIMEZONE = process.env.LAB_TIMEZONE || 'Asia/Dhaka';

/**
 * Formats a Date into YYYYMMDD using a consistent configured laboratory timezone
 * so daily sequence resets do not drift across server locales or UTC boundaries.
 */
function getDateKey(date = new Date(), timeZone = DEFAULT_TIMEZONE) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(date);

        const year = parts.find((p) => p.type === 'year')?.value;
        const month = parts.find((p) => p.type === 'month')?.value;
        const day = parts.find((p) => p.type === 'day')?.value;
        if (year && month && day) {
            return `${year}${month}${day}`;
        }
    } catch {
        // Fall back to UTC date formatting if an invalid LAB_TIMEZONE was configured
    }
    return date.toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * Atomically increments a daily MongoDB Counter document and returns a formatted ID
 * such as PL-20261218-0001. Never relies on countDocuments() or Math.random().
 */
async function generateSequentialId(prefix = 'PL', counterNamespace = 'sample', date = new Date()) {
    const dateKey = getDateKey(date);
    const counterId = `${counterNamespace}:${dateKey}`;

    const counter = await Counter.findOneAndUpdate(
        { _id: counterId },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );

    const paddedSeq = String(counter.seq).padStart(4, '0');
    return `${prefix}-${dateKey}-${paddedSeq}`;
}

async function generateSampleId(date = new Date()) {
    return generateSequentialId('PL', 'sample', date);
}

async function generateBookingCode(date = new Date()) {
    return generateSequentialId('HBC', 'home_booking', date);
}

async function generateConversationCode(date = new Date()) {
    return generateSequentialId('CON', 'conversation', date);
}

module.exports = {
    getDateKey,
    generateSequentialId,
    generateSampleId,
    generateBookingCode,
    generateConversationCode
};
