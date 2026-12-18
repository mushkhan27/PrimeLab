const SecurityAlert = require('../models/SecurityAlert');
const AuditLog = require('../models/AuditLog');

// ===== Security alerts =====
// Rules that raise a warning for the manager. All numbers are here, in one place.
const HIGH_DISCOUNT_PERCENT = 15;      // a discount bigger than this % of the bill
const LARGE_REFUND_AMOUNT = 1000;      // a refund of this many taka or more
const MANY_CANCELS_COUNT = 3;          // this many cancelled bills ...
const MANY_CANCELS_MINUTES = 60;       // ... by one person within this many minutes

function minutesAgo(minutes) {
    return new Date(Date.now() - minutes * 60 * 1000);
}

// Saves an alert. If the same alert is already open (recently), it does not make a second one.
// It never throws.
async function raiseAlert({ rule, severity, message, billNumber, tranId, actorName, dedupeMinutes }) {
    try {
        const same = { rule, status: 'Open', billNumber: billNumber || '', tranId: tranId || '', actorName: actorName || '' };
        if (dedupeMinutes) {
            same.createdAt = { $gte: minutesAgo(dedupeMinutes) };
        }
        const existing = await SecurityAlert.findOne(same);
        if (existing) {
            return existing;
        }
        return await SecurityAlert.create({
            rule,
            severity,
            message,
            billNumber: billNumber || '',
            tranId: tranId || '',
            actorName: actorName || ''
        });
    } catch (error) {
        console.log('Alert problem:', error.message);
        return null;
    }
}

// A discount that takes off more than 15% of the bill.
async function checkDiscount(bill, actor) {
    if (!bill || !(bill.subtotal > 0) || !(bill.discountAmount > 0)) {
        return;
    }
    const percent = (bill.discountAmount / bill.subtotal) * 100;
    if (percent > HIGH_DISCOUNT_PERCENT) {
        await raiseAlert({
            rule: 'HIGH_DISCOUNT',
            severity: 'Medium',
            message: 'A discount of ' + Math.round(percent) + '% (code ' + bill.discountCode + ') was put on bill ' + bill.billNumber + '.',
            billNumber: bill.billNumber,
            actorName: actor && actor.name,
            dedupeMinutes: 1440
        });
    }
}

// One person cancelling 3 or more bills in an hour.
async function checkCancels(actor) {
    if (!actor || !actor.id) {
        return;
    }
    try {
        const count = await AuditLog.countDocuments({
            action: 'bill.cancelled',
            actorId: actor.id,
            at: { $gte: minutesAgo(MANY_CANCELS_MINUTES) }
        });
        if (count >= MANY_CANCELS_COUNT) {
            await raiseAlert({
                rule: 'MANY_CANCELS',
                severity: 'High',
                message: actor.name + ' cancelled ' + count + ' bills in the last ' + MANY_CANCELS_MINUTES + ' minutes.',
                actorName: actor.name,
                dedupeMinutes: MANY_CANCELS_MINUTES
            });
        }
    } catch (error) {
        console.log('Alert problem:', error.message);
    }
}

// A big refund, or a refund of a whole bill.
async function checkRefund(bill, amount, isFull, actor) {
    if (amount >= LARGE_REFUND_AMOUNT || isFull) {
        await raiseAlert({
            rule: 'LARGE_REFUND',
            severity: 'Medium',
            message: (isFull ? 'Full refund' : 'Refund') + ' of ৳' + Number(amount).toFixed(2) + ' on bill ' + bill.billNumber + '.',
            billNumber: bill.billNumber,
            actorName: actor && actor.name,
            dedupeMinutes: 5
        });
    }
}

module.exports = {
    HIGH_DISCOUNT_PERCENT,
    LARGE_REFUND_AMOUNT,
    MANY_CANCELS_COUNT,
    MANY_CANCELS_MINUTES,
    raiseAlert,
    checkDiscount,
    checkCancels,
    checkRefund
};
