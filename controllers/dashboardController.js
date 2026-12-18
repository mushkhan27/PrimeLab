const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const CommissionEntry = require('../models/CommissionEntry'); // Module 1 (mine). We only READ from it.
const Payment = require('../models/Payment');
const AuditLog = require('../models/AuditLog');
const SecurityAlert = require('../models/SecurityAlert');
const { verifyChain, actorFrom, logAudit } = require('../utils/audit');
const { HIGH_DISCOUNT_PERCENT, LARGE_REFUND_AMOUNT, MANY_CANCELS_COUNT, MANY_CANCELS_MINUTES } = require('../utils/alerts');

// ===== Module 3 - Revenue dashboard and Security dashboard (Argha) =====
// Revenue: turns the bills (Module 2) and the doctor commissions (Module 1) into numbers and charts.
// Security: the audit trail, the alerts, and the "Verify log" check.

function sendResponse(res, statusCode, success, message, data) {
    const body = { success, message };
    if (data !== undefined) {
        body.data = data;
    }
    return res.status(statusCode).json(body);
}

function round2(number) {
    return Math.round((Number(number) + Number.EPSILON) * 100) / 100;
}

// All days and hours are in Bangladesh time, whatever time the server computer uses.
const TIME_ZONE = 'Asia/Dhaka';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }); // 2026-12-17
const clockFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function dhakaDay(date) {
    return dayFormat.format(date);
}

// Gives { day: 0-6 (Monday = 0), hour: 0-23 }
function dhakaClock(date) {
    let weekday = 'Mon';
    let hour = 0;
    clockFormat.formatToParts(date).forEach((part) => {
        if (part.type === 'weekday') weekday = part.value;
        if (part.type === 'hour') hour = Number(part.value);
    });
    return { day: Math.max(0, WEEKDAYS.indexOf(weekday)), hour: hour % 24 };
}

function startOfDay(dayText) {
    return new Date(dayText + 'T00:00:00+06:00');
}

function endOfDay(dayText) {
    return new Date(dayText + 'T23:59:59.999+06:00');
}

const COLLECTED = ['Paid', 'Refunded']; // bills whose money came in
const WAITING = ['Unpaid', 'OnHold'];   // bills whose money has not come in (yet)

// GET /api/dashboard/revenue?from=2026-12-01&to=2026-12-17   (managers)
async function getRevenue(req, res) {
    try {
        const today = dhakaDay(new Date());
        const monthAgo = dhakaDay(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));
        const from = String(req.query.from || monthAgo);
        const to = String(req.query.to || today);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
            return sendResponse(res, 400, false, 'Please give the dates as from=YYYY-MM-DD and to=YYYY-MM-DD, with from not after to.');
        }

        // Every bill made in this period that was not cancelled.
        const bills = await Bill.find({
            createdAt: { $gte: startOfDay(from), $lte: endOfDay(to) },
            status: { $ne: 'Cancelled' }
        }).lean();

        // The doctor commission for the tests on the bills that were paid (Module 1 data).
        const collectedBills = bills.filter((bill) => COLLECTED.includes(bill.status));
        const sampleIds = [];
        collectedBills.forEach((bill) => bill.items.forEach((item) => sampleIds.push(item.sampleId)));
        const commissionRows = sampleIds.length === 0 ? [] : await CommissionEntry.find({ sampleId: { $in: sampleIds } }).lean();
        const commissionBySample = {};
        let commissions = 0;
        commissionRows.forEach((row) => {
            commissionBySample[row.sampleId] = row;
            commissions += row.commissionAmount;
        });

        // ----- The totals -----
        let billed = 0;
        let discounts = 0;
        let notCollected = 0;
        let collectedGross = 0;
        let refunds = 0;
        bills.forEach((bill) => {
            billed += bill.subtotal;
            discounts += bill.discountAmount;
            if (WAITING.includes(bill.status)) {
                notCollected += bill.totalAmount;
            }
            if (COLLECTED.includes(bill.status)) {
                collectedGross += bill.totalAmount;
                refunds += bill.refundedAmount || 0;
            }
        });
        const collected = collectedGross - refunds;
        const netRevenue = collected - commissions;

        const summary = {
            billed: round2(billed),
            discounts: round2(discounts),
            notCollected: round2(notCollected),
            collected: round2(collected),
            refunds: round2(refunds),
            commissions: round2(commissions),
            netRevenue: round2(netRevenue),
            billCount: bills.length
        };

        // Billed -> minus discounts -> minus money not in yet -> minus refunds -> minus commissions -> net
        const waterfall = [
            { name: 'Billed', value: summary.billed, kind: 'total' },
            { name: 'Discounts', value: -summary.discounts, kind: 'minus' },
            { name: 'Not collected yet', value: -summary.notCollected, kind: 'minus' },
            { name: 'Refunds', value: -summary.refunds, kind: 'minus' },
            { name: 'Doctor commissions', value: -summary.commissions, kind: 'minus' },
            { name: 'Net revenue', value: summary.netRevenue, kind: 'total' }
        ];

        // ----- Money per day -----
        const dailyMap = {};
        bills.forEach((bill) => {
            const day = dhakaDay(bill.createdAt);
            if (!dailyMap[day]) {
                dailyMap[day] = { date: day, billed: 0, collected: 0 };
            }
            dailyMap[day].billed += bill.totalAmount;
            if (COLLECTED.includes(bill.status)) {
                dailyMap[day].collected += bill.totalAmount - (bill.refundedAmount || 0);
            }
        });
        const daily = Object.values(dailyMap)
            .sort((a, b) => (a.date < b.date ? -1 : 1))
            .map((row) => ({ date: row.date, billed: round2(row.billed), collected: round2(row.collected) }));

        // ----- Revenue and commission for each test -----
        // The discount is shared between the tests of a bill in proportion to their price.
        const testMap = {};
        collectedBills.forEach((bill) => {
            const share = bill.subtotal > 0 ? bill.totalAmount / bill.subtotal : 1;
            bill.items.forEach((item) => {
                if (!testMap[item.testType]) {
                    testMap[item.testType] = { testType: item.testType, tests: 0, revenue: 0, commission: 0 };
                }
                testMap[item.testType].tests += 1;
                testMap[item.testType].revenue += item.price * share;
                const commission = commissionBySample[item.sampleId];
                if (commission) {
                    testMap[item.testType].commission += commission.commissionAmount;
                }
            });
        });
        const byTest = Object.values(testMap)
            .map((row) => ({
                testType: row.testType,
                tests: row.tests,
                revenue: round2(row.revenue),
                commission: round2(row.commission),
                profit: round2(row.revenue - row.commission)
            }))
            .sort((a, b) => b.revenue - a.revenue);

        // ----- How people paid -----
        const methodMap = {};
        collectedBills.forEach((bill) => {
            const method = bill.paymentMethod || 'Unknown';
            if (!methodMap[method]) {
                methodMap[method] = { method, bills: 0, amount: 0 };
            }
            methodMap[method].bills += 1;
            methodMap[method].amount += bill.totalAmount - (bill.refundedAmount || 0);
        });
        const byMethod = Object.values(methodMap).map((row) => ({ method: row.method, bills: row.bills, amount: round2(row.amount) }));

        // ----- Busiest times (7 days x 12 blocks of 2 hours) -----
        const heatmap = WEEKDAYS.map((name) => ({ day: name, blocks: new Array(12).fill(0) }));
        collectedBills.forEach((bill) => {
            if (bill.paidAt) {
                const clock = dhakaClock(new Date(bill.paidAt));
                heatmap[clock.day].blocks[Math.floor(clock.hour / 2)] += 1;
            }
        });

        // ----- Money still not in, by age (all unpaid bills, not only this period) -----
        const unpaidBills = await Bill.find({ status: 'Unpaid' }).lean();
        const aging = [
            { label: '0-1 days', bills: 0, amount: 0 },
            { label: '2-7 days', bills: 0, amount: 0 },
            { label: '8+ days', bills: 0, amount: 0 }
        ];
        unpaidBills.forEach((bill) => {
            const days = (Date.now() - new Date(bill.createdAt).getTime()) / (24 * 60 * 60 * 1000);
            const bucket = days < 2 ? aging[0] : days < 8 ? aging[1] : aging[2];
            bucket.bills += 1;
            bucket.amount += bill.totalAmount;
        });
        aging.forEach((bucket) => {
            bucket.amount = round2(bucket.amount);
        });

        // ----- Today -----
        const paidToday = await Bill.find({ status: { $in: COLLECTED }, paidAt: { $gte: startOfDay(today) } }).lean();
        let todayCollected = 0;
        paidToday.forEach((bill) => {
            todayCollected += bill.totalAmount - (bill.refundedAmount || 0);
        });

        return sendResponse(res, 200, true, 'Revenue numbers ready.', {
            range: { from, to },
            summary,
            waterfall,
            daily,
            byTest,
            byMethod,
            heatmap,
            aging,
            today: { collected: round2(todayCollected), bills: paidToday.length }
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/dashboard/security   (managers)  The numbers at the top of the Security page.
async function getSecurityOverview(req, res) {
    try {
        const [openAlerts, highAlerts, auditTotal, last, needAttention] = await Promise.all([
            SecurityAlert.countDocuments({ status: 'Open' }),
            SecurityAlert.countDocuments({ status: 'Open', severity: 'High' }),
            AuditLog.countDocuments(),
            AuditLog.findOne().sort({ seq: -1 }).lean(),
            Payment.countDocuments({ status: { $in: ['OnHold', 'Mismatch'] } })
        ]);
        return sendResponse(res, 200, true, 'Security overview ready.', {
            openAlerts,
            highAlerts,
            auditTotal,
            lastEntryAt: last ? last.at : null,
            needAttention,
            rules: {
                highDiscountPercent: HIGH_DISCOUNT_PERCENT,
                largeRefundAmount: LARGE_REFUND_AMOUNT,
                manyCancels: MANY_CANCELS_COUNT + ' cancelled bills in ' + MANY_CANCELS_MINUTES + ' minutes'
            }
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

function escapeRegex(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// GET /api/audit?action=bill.&actor=Mushroor&limit=50&skip=0   (managers)
async function getAudit(req, res) {
    try {
        const filter = {};
        if (req.query.action) {
            filter.action = new RegExp('^' + escapeRegex(req.query.action));
        }
        if (req.query.actor) {
            filter.actorName = new RegExp(escapeRegex(req.query.actor), 'i');
        }
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
        const skip = Math.max(Number(req.query.skip) || 0, 0);

        const [entries, total] = await Promise.all([
            AuditLog.find(filter).sort({ seq: -1 }).skip(skip).limit(limit).lean(),
            AuditLog.countDocuments(filter)
        ]);
        return sendResponse(res, 200, true, 'Audit entries found.', { entries, total });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/audit/verify   (managers)  Checks every fingerprint in the trail.
async function verifyAudit(req, res) {
    try {
        const result = await verifyChain();
        return sendResponse(res, 200, true, result.ok ? 'The audit log is intact.' : result.reason, result);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/alerts?status=Open   (managers)
async function getAlerts(req, res) {
    try {
        const filter = {};
        if (req.query.status === 'Open' || req.query.status === 'Reviewed') {
            filter.status = req.query.status;
        }
        const alerts = await SecurityAlert.find(filter).sort({ createdAt: -1 }).limit(100);
        return sendResponse(res, 200, true, 'Alerts found.', { alerts });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/alerts/:alertId/review  Body: { note }   (managers)
async function reviewAlert(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.alertId)) {
            return sendResponse(res, 400, false, 'alertId is not valid.');
        }
        const alert = await SecurityAlert.findById(req.params.alertId);
        if (!alert) {
            return sendResponse(res, 404, false, 'Alert not found.');
        }
        if (alert.status === 'Reviewed') {
            return sendResponse(res, 409, false, 'This alert was already reviewed.');
        }
        const actor = actorFrom(req);
        alert.status = 'Reviewed';
        alert.reviewedByName = actor.name;
        alert.reviewedAt = new Date();
        alert.reviewNote = String((req.body || {}).note || '').trim();
        await alert.save();

        await logAudit({
            req,
            action: 'alert.reviewed',
            targetType: 'Alert',
            targetId: String(alert._id),
            summary: actor.name + ' reviewed the alert "' + alert.rule + '".',
            details: { rule: alert.rule, note: alert.reviewNote }
        });
        return sendResponse(res, 200, true, 'Alert marked as reviewed.', { alert });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

module.exports = { getRevenue, getSecurityOverview, getAudit, verifyAudit, getAlerts, reviewAlert };
