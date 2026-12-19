const crypto = require('crypto');
const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const PayLink = require('../models/PayLink');
const SecurityAlert = require('../models/SecurityAlert');
const providers = require('../utils/paymentGateway');
// The gateway for NEW payments (Stripe or SSLCommerz, see PAYMENT_PROVIDER in .env).
// An older payment keeps using the gateway it was started with: providers.forPayment(payment).
const gateway = providers.current;
const { logAudit, actorFrom } = require('../utils/audit');
const { raiseAlert, checkRefund } = require('../utils/alerts');
const { releaseCodeUse } = require('./billController');

// ===== Module 3 - Online payment with a payment gateway: Stripe cards, or SSLCommerz (Argha) =====
// What this file does:
//  1. Starts an online payment for a bill (staff button, or the QR pay link).
//  2. Receives the answer from the gateway and CHECKS it with the gateway before marking the bill paid.
//  3. Keeps a timeline of every step, protects against double payments, and holds risky payments.
//  4. Refunds (through the gateway for online payments, written by hand for cash payments).

const PAYMENT_EXPIRE_MINUTES = 30; // an unfinished payment is shown as "Expired" after this
const DONE_STATUSES = ['Paid', 'OnHold', 'Refunded', 'Rejected', 'Mismatch']; // we already handled these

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

// Makes an id like "PLM3K9X2A1B2C3". The prefix says what it is (PL = payment, RF = refund).
function newId(prefix) {
    return prefix + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
}

function addStep(payment, step, note) {
    payment.timeline.push({ step, note: note || '', at: new Date() });
}

// Tells every open page that something changed (the dashboard listens to this).
function announce(req, event, data) {
    try {
        const io = req.app.get('io');
        if (io) {
            io.emit(event, data);
        }
    } catch (error) {
        // A missing live update must never break a payment.
    }
}

function money(amount) {
    return '৳' + Number(amount).toFixed(2);
}

// The page the patient sees after paying (or failing to pay).
function resultUrl(outcome, billNumber, tranId) {
    const { frontendUrl } = gateway.getConfig();
    return frontendUrl + '/payment-result?status=' + encodeURIComponent(outcome) +
        '&bill=' + encodeURIComponent(billNumber || '') + '&tran=' + encodeURIComponent(tranId || '');
}

function outcomeOf(status) {
    if (status === 'Paid' || status === 'Refunded') return 'paid';
    if (status === 'OnHold') return 'hold';
    if (status === 'Mismatch') return 'mismatch';
    if (status === 'Cancelled') return 'cancelled';
    return 'failed';
}

async function loadBillById(billId) {
    if (!mongoose.isValidObjectId(billId)) {
        return { error: { statusCode: 400, message: 'billId is not valid.' } };
    }
    const bill = await Bill.findById(billId);
    if (!bill) {
        return { error: { statusCode: 404, message: 'Bill not found.' } };
    }
    return { bill };
}

// ----- Starting a payment -----

// Makes a Payment record and asks the gateway for the payment page.
// Gives back { error } or { payment, gatewayUrl }.
async function startPayment(bill, source, actor, req) {
    if (bill.status !== 'Unpaid') {
        const message = bill.status === 'Paid' ? 'This bill is already paid.' : 'This bill is not waiting for payment. Its status is ' + bill.status + '.';
        return { error: { statusCode: 409, message } };
    }
    if (bill.totalAmount < gateway.minAmount) {
        return { error: { statusCode: 400, message: 'Online payment needs a bill of at least ' + money(gateway.minAmount) + '. Take cash for this one.' } };
    }
    if (!gateway.isConfigured()) {
        return { error: { statusCode: 503, message: gateway.notSetUpMessage() } };
    }

    const payment = new Payment({
        tranId: newId('PL'),
        billNumber: bill.billNumber,
        billId: String(bill._id),
        patientName: bill.patientName,
        amount: bill.totalAmount,
        source,
        provider: gateway.name,
        createdByName: actor.name
    });
    addStep(payment, 'Started', 'Payment of ' + money(bill.totalAmount) + ' started by ' + actor.name + '.');
    await payment.save();

    try {
        const session = await gateway.initSession({
            tranId: payment.tranId,
            amount: payment.amount,
            billNumber: bill.billNumber,
            patientName: bill.patientName,
            source
        });
        payment.sessionKey = session.sessionKey;
        addStep(payment, 'Sent to gateway', 'The patient was sent to ' + gateway.label + ' to pay.');
        await payment.save();
        await logAudit({
            req,
            actor,
            action: 'payment.started',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Online payment of ' + money(payment.amount) + ' started for bill ' + bill.billNumber + '.',
            details: { tranId: payment.tranId, source, provider: gateway.name }
        });
        return { payment, gatewayUrl: session.gatewayUrl };
    } catch (error) {
        payment.status = 'Failed';
        addStep(payment, 'Failed', error.message);
        await payment.save();
        const statusCode = error instanceof gateway.GatewayError ? 502 : 500;
        return { error: { statusCode, message: error.message } };
    }
}

// POST /api/payments/init  Body: { billId }   (staff)
async function initPayment(req, res) {
    try {
        const found = await loadBillById((req.body || {}).billId);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const started = await startPayment(found.bill, 'Staff', actorFrom(req), req);
        if (started.error) {
            return sendResponse(res, started.error.statusCode, false, started.error.message);
        }
        return sendResponse(res, 201, true, 'Payment started.', { tranId: started.payment.tranId, gatewayUrl: started.gatewayUrl });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// ----- Finishing a payment (the most important part) -----

// Decides what to do with a payment after the gateway says it was made.
// "via" says how we heard about it: Redirect, IPN or Check.
// Gives back { outcome: 'paid' | 'hold' | 'mismatch' | 'failed', message }.
async function finalizePayment(payment, validation, via, req) {
    const label = providers.forPayment(payment).label; // "Stripe" or "SSLCommerz"
    const actor = { id: '', name: label + ' (' + via + ')', role: '' };

    // The browser redirect and the IPN message can both arrive. Only the first one counts.
    if (DONE_STATUSES.includes(payment.status)) {
        addStep(payment, 'Duplicate ignored', 'A second message arrived through ' + via + ' and was ignored.');
        await payment.save();
        return { outcome: outcomeOf(payment.status), message: 'This payment was already handled.', duplicate: true };
    }

    const gatewayStatus = String((validation && validation.status) || '').toUpperCase();
    if (gatewayStatus !== 'VALID' && gatewayStatus !== 'VALIDATED') {
        addStep(payment, 'Not confirmed', label + ' says this payment is ' + (gatewayStatus || 'unknown') + '.');
        if (payment.status === 'Initiated') {
            payment.status = 'Failed';
        }
        await payment.save();
        return { outcome: 'failed', message: label + ' did not confirm this payment.' };
    }

    // A real confirmation must be about THIS payment. If not, someone may be sending a fake message.
    if (String(validation.tran_id) !== payment.tranId) {
        addStep(payment, 'Fake message ignored', 'The confirmation was for a different transaction.');
        await payment.save();
        await raiseAlert({
            rule: 'FORGED_CALLBACK',
            severity: 'High',
            message: 'A payment message for ' + payment.billNumber + ' named a different transaction. It was ignored.',
            billNumber: payment.billNumber,
            tranId: payment.tranId,
            dedupeMinutes: 60
        });
        return { outcome: 'failed', message: 'The confirmation did not match this payment.' };
    }

    payment.valId = String(validation.val_id || '');
    payment.bankTranId = String(validation.bank_tran_id || '');
    payment.cardType = String(validation.card_type || '');
    payment.riskLevel = Number(validation.risk_level) || 0;
    payment.riskTitle = String(validation.risk_title || '');
    addStep(payment, 'Confirmed', label + ' confirmed the payment (checked through ' + via + ').');

    // Check the money: right amount, right currency, and the bill did not change.
    const bill = await Bill.findOne({ billNumber: payment.billNumber });
    const problems = [];
    if (!bill) {
        problems.push('the bill no longer exists');
    } else if (Math.abs(bill.totalAmount - payment.amount) >= 0.01) {
        problems.push('the bill total changed to ' + money(bill.totalAmount) + ' after the payment started');
    }
    if (!(Math.abs(Number(validation.amount) - payment.amount) < 0.01)) {
        problems.push(label + ' received ' + money(validation.amount) + ' but ' + money(payment.amount) + ' was expected');
    }
    const currency = String(validation.currency_type || validation.currency || 'BDT').toUpperCase();
    if (currency !== 'BDT') {
        problems.push('the currency is ' + currency + ' and not BDT');
    }
    if (problems.length > 0) {
        return markMismatch(payment, problems.join('; '), req, actor);
    }

    // Risky payment: do not mark it paid, ask a manager.
    const isRisky = payment.riskLevel === 1;
    const claim = await claimBill(bill, payment, isRisky ? 'OnHold' : 'Paid');

    if (claim === 'duplicate') {
        const current = await Bill.findById(bill._id);
        payment.status = current && current.status === 'OnHold' ? 'OnHold' : 'Paid';
        addStep(payment, 'Duplicate ignored', 'Another message for this payment was handled first.');
        await payment.save();
        return { outcome: outcomeOf(payment.status), message: 'This payment was already handled.', duplicate: true };
    }
    if (claim === 'conflict') {
        const current = await Bill.findById(bill._id);
        return markMismatch(payment, 'the bill was already ' + (current ? current.status : 'changed') + ' when the money arrived. This payment should be refunded', req, actor);
    }

    if (isRisky) {
        payment.status = 'OnHold';
        addStep(payment, 'On hold', label + ' marked this payment as risky (' + (payment.riskTitle || 'high risk') + '). A manager must approve or reject it.');
        await payment.save();
        await raiseAlert({
            rule: 'RISKY_PAYMENT',
            severity: 'High',
            message: 'Payment ' + payment.tranId + ' for bill ' + payment.billNumber + ' (' + money(payment.amount) + ') was marked risky by ' + label + ' and is on hold.',
            billNumber: payment.billNumber,
            tranId: payment.tranId
        });
        await logAudit({
            req,
            actor,
            action: 'payment.held',
            targetType: 'Bill',
            targetId: payment.billNumber,
            summary: 'Payment ' + payment.tranId + ' was put on hold because ' + label + ' marked it risky.',
            details: { tranId: payment.tranId, amount: payment.amount, riskLevel: payment.riskLevel }
        });
        announce(req, 'billing:updated', { billNumber: payment.billNumber });
        return { outcome: 'hold', message: 'The payment is on hold for a manager to check.' };
    }

    payment.status = 'Paid';
    addStep(payment, 'Paid', 'Bill ' + payment.billNumber + ' is now paid.');
    await payment.save();
    await logAudit({
        req,
        actor,
        action: 'payment.paid',
        targetType: 'Bill',
        targetId: payment.billNumber,
        summary: 'Bill ' + payment.billNumber + ' was paid online (' + money(payment.amount) + ').',
        details: { tranId: payment.tranId, amount: payment.amount, via, cardType: payment.cardType }
    });
    announce(req, 'billing:paid', { billNumber: payment.billNumber, amount: payment.amount, method: 'Online' });
    return { outcome: 'paid', message: 'Payment received. Thank you!' };
}

// Moves the bill from Unpaid to Paid (or OnHold) in ONE database step, so two messages at the
// same moment cannot both do it. Gives back 'won', 'duplicate' (we did it already) or 'conflict'.
async function claimBill(bill, payment, newStatus) {
    const changes = { status: newStatus, transactionId: payment.tranId, bankTranId: payment.bankTranId, cardType: payment.cardType };
    if (newStatus === 'Paid') {
        changes.paidAt = new Date();
        changes.paymentMethod = 'Online';
    }
    const updated = await Bill.findOneAndUpdate({ _id: bill._id, status: 'Unpaid' }, { $set: changes }, { returnDocument: 'after' });
    if (updated) {
        return 'won';
    }
    const current = await Bill.findById(bill._id);
    if (current && current.transactionId === payment.tranId) {
        return 'duplicate';
    }
    return 'conflict';
}

// The money arrived but something does not match. A manager must look at it.
async function markMismatch(payment, reason, req, actor) {
    payment.status = 'Mismatch';
    addStep(payment, 'Needs a manager', 'Money arrived but ' + reason + '.');
    await payment.save();
    await raiseAlert({
        rule: 'PAYMENT_MISMATCH',
        severity: 'High',
        message: 'Payment ' + payment.tranId + ' for bill ' + payment.billNumber + ' needs checking: ' + reason + '.',
        billNumber: payment.billNumber,
        tranId: payment.tranId
    });
    await logAudit({
        req,
        actor,
        action: 'payment.mismatch',
        targetType: 'Bill',
        targetId: payment.billNumber,
        summary: 'Payment ' + payment.tranId + ' did not match: ' + reason + '.',
        details: { tranId: payment.tranId, amount: payment.amount }
    });
    return { outcome: 'mismatch', message: 'The payment needs a manager to check it.' };
}

// ----- The messages the gateway sends us (public: no login, the gateway cannot log in) -----
// SSLCommerz brings the patient back with a form (POST). Stripe brings the patient back with a link (GET).

// POST or GET /api/payments/success   The patient comes back after paying.
async function handleSuccess(req, res) {
    const data = Object.assign({}, req.query, req.body);
    try {
        const payment = await Payment.findOne({ tranId: String(data.tran_id || '') });
        if (!payment) {
            return res.redirect(resultUrl('failed', '', ''));
        }
        const gw = providers.forPayment(payment);
        addStep(payment, 'Patient came back', 'The patient returned from ' + gw.label + '.');

        let outcome = 'pending';
        try {
            // SSLCommerz sends "val_id". Stripe sends "session_id". Either way WE ask the gateway if it is real.
            const checkId = String(data.val_id || data.session_id || '');
            if (!checkId) {
                throw new providers.GatewayError('The message had no validation id.');
            }
            const validation = await gw.validatePayment(checkId);
            outcome = (await finalizePayment(payment, validation, 'Redirect', req)).outcome;
        } catch (error) {
            addStep(payment, 'Not checked yet', error.message + ' Use "Check with ' + gw.label + '" on the bill.');
            await payment.save();
        }
        return res.redirect(resultUrl(outcome, payment.billNumber, payment.tranId));
    } catch (error) {
        return res.redirect(resultUrl('failed', '', ''));
    }
}

// POST or GET /api/payments/fail and /api/payments/cancel
function handleNotPaid(newStatus, stepName) {
    return async function (req, res) {
        const data = Object.assign({}, req.query, req.body);
        try {
            const payment = await Payment.findOne({ tranId: String(data.tran_id || '') });
            if (!payment) {
                return res.redirect(resultUrl('failed', '', ''));
            }
            addStep(payment, stepName, data.error || data.failedreason || 'The patient did not finish the payment.');
            if (payment.status === 'Initiated') {
                payment.status = newStatus;
            }
            await payment.save();
            return res.redirect(resultUrl(outcomeOf(payment.status === 'Initiated' ? newStatus : payment.status), payment.billNumber, payment.tranId));
        } catch (error) {
            return res.redirect(resultUrl('failed', '', ''));
        }
    };
}

// POST /api/payments/ipn   SSLCommerz tells our server directly (needs a public web address). Stripe does not use this.
async function handleIpn(req, res) {
    const data = req.body || {};
    try {
        const payment = await Payment.findOne({ tranId: String(data.tran_id || '') });
        if (payment && providers.forPayment(payment).name === 'sslcommerz') {
            const status = String(data.status || '').toUpperCase();
            addStep(payment, 'IPN received', 'SSLCommerz sent a message: ' + (status || 'no status') + '.');
            if ((status === 'VALID' || status === 'VALIDATED') && data.val_id) {
                const validation = await providers.forPayment(payment).validatePayment(String(data.val_id));
                await finalizePayment(payment, validation, 'IPN', req);
            } else {
                if (payment.status === 'Initiated') {
                    if (status === 'FAILED') payment.status = 'Failed';
                    if (status === 'CANCELLED') payment.status = 'Cancelled';
                    if (status === 'EXPIRED') payment.status = 'Expired';
                }
                await payment.save();
            }
        }
    } catch (error) {
        console.log('IPN problem:', error.message);
    }
    return res.status(200).send('OK');
}

// POST /api/payments/:tranId/check   (staff)  "Check with the gateway" (Stripe or SSLCommerz)
// For a payment where the patient paid but our page never heard back.
async function checkPayment(req, res) {
    try {
        const payment = await Payment.findOne({ tranId: req.params.tranId });
        if (!payment) {
            return sendResponse(res, 404, false, 'Payment not found.');
        }
        if (DONE_STATUSES.includes(payment.status)) {
            return sendResponse(res, 200, true, 'This payment is already handled. Its status is ' + payment.status + '.', { payment });
        }

        const gw = providers.forPayment(payment);
        let elements;
        try {
            elements = await gw.queryTransaction(payment.tranId, payment.sessionKey);
        } catch (error) {
            return sendResponse(res, 502, false, error.message);
        }

        const good = elements.find((item) => ['VALID', 'VALIDATED'].includes(String(item.status).toUpperCase()) && item.val_id);
        addStep(payment, 'Checked', 'Asked ' + gw.label + ': ' + (elements.length === 0 ? 'no payment found yet.' : 'status ' + elements.map((item) => item.status).join(', ') + '.'));

        if (!good) {
            await payment.save();
            return sendResponse(res, 200, true, gw.label + ' has no confirmed payment for this yet.', { payment });
        }

        const validation = await gw.validatePayment(String(good.val_id));
        const result = await finalizePayment(payment, validation, 'Check', req);
        return sendResponse(res, 200, true, result.message, { payment });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/payments/bill/:billId   (staff)  The payment timeline of one bill.
async function getBillPayments(req, res) {
    try {
        const found = await loadBillById(req.params.billId);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const payments = await Payment.find({ billNumber: found.bill.billNumber }).sort({ createdAt: -1 });

        // A payment that was started a long time ago and never finished is shown as Expired.
        const limit = Date.now() - PAYMENT_EXPIRE_MINUTES * 60 * 1000;
        for (const payment of payments) {
            if (payment.status === 'Initiated' && payment.createdAt.getTime() < limit) {
                payment.status = 'Expired';
                addStep(payment, 'Expired', 'The patient did not finish paying in ' + PAYMENT_EXPIRE_MINUTES + ' minutes.');
                await payment.save();
            }
        }
        return sendResponse(res, 200, true, 'Payments found.', {
            payments,
            gatewayConfigured: gateway.isConfigured(),
            gatewayName: gateway.label,
            gatewayHelp: gateway.isConfigured() ? '' : gateway.notSetUpMessage()
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/payments/attention   (managers)  Payments that need a decision.
async function getAttention(req, res) {
    try {
        const payments = await Payment.find({ status: { $in: ['OnHold', 'Mismatch'] } }).sort({ createdAt: -1 }).limit(50);
        return sendResponse(res, 200, true, 'Payments found.', { payments });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// ----- Refunds -----

// Asks the gateway for a refund and writes it on the payment.
// Gives back { ok: true, entry } or { ok: false, statusCode, message }.
async function gatewayRefund(payment, amount, remarks, actor) {
    if (!payment.bankTranId) {
        return { ok: false, statusCode: 409, message: 'This payment has no bank transaction id, so it cannot be refunded from here.' };
    }

    let alreadyAsked = 0;
    payment.refunds.forEach((item) => {
        if (item.status !== 'Failed') {
            alreadyAsked += item.amount;
        }
    });
    if (round2(alreadyAsked + amount) > payment.amount + 0.001) {
        return { ok: false, statusCode: 409, message: 'This is more than what is left to refund on this payment.' };
    }

    const gw = providers.forPayment(payment);
    const refundTransId = newId('RF');
    let result;
    try {
        result = await gw.requestRefund({ bankTranId: payment.bankTranId, refundTransId, amount, remarks });
    } catch (error) {
        return { ok: false, statusCode: 502, message: error.message };
    }

    let status = 'Failed';
    if (result.status === 'success') status = 'Refunded';
    if (result.status === 'processing') status = 'Processing';

    const entry = {
        refundTransId,
        refundRefId: result.refundRefId,
        amount,
        remarks,
        status,
        errorReason: result.errorReason,
        requestedByName: actor.name,
        requestedAt: new Date()
    };
    payment.refunds.push(entry);
    addStep(payment, status === 'Failed' ? 'Refund refused' : 'Refund requested', money(amount) + ' - ' + (status === 'Failed' ? (result.errorReason || gw.label + ' said no.') : remarks));
    await payment.save();

    if (status === 'Failed') {
        return { ok: false, statusCode: 502, message: gw.label + ' did not accept the refund. ' + (result.errorReason || ''), entry };
    }
    return { ok: true, entry };
}

// A payment is "Refunded" when all of its money was asked back.
function fullyRefunded(payment) {
    let total = 0;
    payment.refunds.forEach((item) => {
        if (item.status !== 'Failed') {
            total += item.amount;
        }
    });
    return total >= payment.amount - 0.001;
}

// POST /api/bills/:billId/refund  Body: { amount (optional), reason }   (managers)
async function refundBill(req, res) {
    try {
        const found = await loadBillById(req.params.billId);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;
        const actor = actorFrom(req);

        if (bill.status === 'Refunded') {
            return sendResponse(res, 409, false, 'This bill is already fully refunded.');
        }
        if (bill.status !== 'Paid') {
            return sendResponse(res, 409, false, 'Only a paid bill can be refunded.');
        }

        const alreadyRefunded = bill.refundedAmount || 0;
        const remaining = round2(bill.totalAmount - alreadyRefunded);
        const body = req.body || {};
        const amount = body.amount === undefined || body.amount === '' || body.amount === null ? remaining : round2(Number(body.amount));
        const reason = String(body.reason || '').trim();

        if (!Number.isFinite(amount) || amount <= 0) {
            return sendResponse(res, 400, false, 'The refund amount must be more than 0.');
        }
        if (amount > remaining + 0.001) {
            return sendResponse(res, 400, false, 'You can refund at most ' + money(remaining) + ' on this bill.');
        }
        if (reason.length < 3) {
            return sendResponse(res, 400, false, 'Please write the reason for the refund.');
        }

        // Online payments are refunded through the gateway. Cash, card and mobile payments are written by hand.
        const payment = await Payment.findOne({ billNumber: bill.billNumber, status: 'Paid' });
        const mode = payment ? 'Gateway' : 'Manual';
        const refundId = newId('R');

        // Reserve the amount first. If two managers refund at the same moment, only one gets through.
        const reserved = await Bill.findOneAndUpdate(
            { _id: bill._id, status: 'Paid', refundedAmount: alreadyRefunded === 0 ? { $in: [0, null] } : alreadyRefunded },
            {
                $inc: { refundedAmount: amount },
                $push: { refunds: { refundId, amount, reason, mode, status: 'Processing', requestedByName: actor.name, requestedAt: new Date() } }
            },
            { returnDocument: 'after' }
        );
        if (!reserved) {
            return sendResponse(res, 409, false, 'The bill changed while you were refunding. Please open it again and retry.');
        }

        let entryStatus = 'Refunded';
        let refundRefId = '';
        let errorReason = '';

        if (payment) {
            const result = await gatewayRefund(payment, amount, reason, actor);
            if (!result.ok) {
                await updateBillRefund(bill._id, refundId, { status: 'Failed', errorReason: result.message }, -amount);
                await logAudit({
                    req,
                    actor,
                    action: 'refund.failed',
                    targetType: 'Bill',
                    targetId: bill.billNumber,
                    summary: 'Refund of ' + money(amount) + ' on bill ' + bill.billNumber + ' was refused: ' + result.message,
                    details: { amount }
                });
                return sendResponse(res, result.statusCode, false, result.message);
            }
            entryStatus = result.entry.status;
            refundRefId = result.entry.refundRefId;
            errorReason = result.entry.errorReason;
            if (fullyRefunded(payment)) {
                payment.status = 'Refunded';
                await payment.save();
            }
        }

        const updatedBill = await updateBillRefund(bill._id, refundId, {
            status: entryStatus,
            refundRefId,
            errorReason,
            completedAt: entryStatus === 'Refunded' ? new Date() : null
        }, 0);

        const isFull = updatedBill.status === 'Refunded';
        await logAudit({
            req,
            actor,
            action: 'refund.requested',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: money(amount) + ' refunded on bill ' + bill.billNumber + ' (' + mode.toLowerCase() + '): ' + reason,
            details: { amount, mode, status: entryStatus, refundRefId, full: isFull }
        });
        await checkRefund(bill, amount, isFull, actor);
        announce(req, 'billing:updated', { billNumber: bill.billNumber });

        const gatewayName = payment ? providers.forPayment(payment).label : 'The gateway';
        return sendResponse(res, 200, true, entryStatus === 'Processing' ? 'Refund started. ' + gatewayName + ' is still processing it.' : 'Refund done.', { bill: updatedBill });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// Changes one refund line on a bill. "amountChange" is added to refundedAmount (use a minus number to undo).
// When the whole amount is refunded the bill becomes "Refunded"; if that is undone it goes back to "Paid".
async function updateBillRefund(billId, refundId, changes, amountChange) {
    const bill = await Bill.findById(billId);
    const entry = bill.refunds.find((item) => item.refundId === refundId);
    if (entry) {
        Object.assign(entry, changes);
    }
    bill.refundedAmount = Math.max(0, round2((bill.refundedAmount || 0) + amountChange));
    if (bill.refundedAmount >= bill.totalAmount - 0.001 && bill.status === 'Paid') {
        bill.status = 'Refunded';
    } else if (bill.refundedAmount < bill.totalAmount - 0.001 && bill.status === 'Refunded') {
        bill.status = 'Paid';
    }
    await bill.save();
    return bill;
}

// POST /api/bills/:billId/refunds/:refundId/check   (managers)
// A refund that the gateway is still "processing": ask how it is going.
async function checkRefund_(req, res) {
    try {
        const found = await loadBillById(req.params.billId);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;
        const entry = bill.refunds.find((item) => item.refundId === req.params.refundId);
        if (!entry) {
            return sendResponse(res, 404, false, 'Refund not found.');
        }
        if (entry.status !== 'Processing' || entry.mode !== 'Gateway' || !entry.refundRefId) {
            return sendResponse(res, 409, false, 'This refund is not waiting for the payment gateway.');
        }

        // The payment knows which gateway it was started with.
        const payment = await Payment.findOne({ billNumber: bill.billNumber, 'refunds.refundRefId': entry.refundRefId });
        const gw = providers.forPayment(payment);

        let answer;
        try {
            answer = await gw.queryRefund(entry.refundRefId);
        } catch (error) {
            return sendResponse(res, 502, false, error.message);
        }

        let updated = bill;
        if (answer.status === 'refunded') {
            updated = await updateBillRefund(bill._id, entry.refundId, { status: 'Refunded', completedAt: new Date() }, 0);
        } else if (answer.status === 'cancelled') {
            updated = await updateBillRefund(bill._id, entry.refundId, { status: 'Failed', errorReason: answer.errorReason || gw.label + ' cancelled the refund.' }, -entry.amount);
        }

        // Keep the payment's own refund list in step.
        if (payment) {
            const line = payment.refunds.find((item) => item.refundRefId === entry.refundRefId);
            if (line && answer.status === 'refunded') line.status = 'Refunded';
            if (line && answer.status === 'cancelled') line.status = 'Failed';
            addStep(payment, 'Refund checked', gw.label + ' says the refund is ' + (answer.status || 'unknown') + '.');
            await payment.save();
        }

        await logAudit({
            req,
            action: 'refund.checked',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Refund ' + entry.refundRefId + ' on bill ' + bill.billNumber + ' is ' + (answer.status || 'unknown') + '.',
            details: { refundRefId: entry.refundRefId, status: answer.status }
        });
        return sendResponse(res, 200, true, gw.label + ' says this refund is ' + (answer.status || 'unknown') + '.', { bill: updated });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// ----- Managers decide about payments that need attention -----

async function closeAlerts(tranId, actor, note) {
    try {
        await SecurityAlert.updateMany(
            { tranId, status: 'Open' },
            { $set: { status: 'Reviewed', reviewedByName: actor.name, reviewedAt: new Date(), reviewNote: note } }
        );
    } catch (error) {
        console.log('Alert problem:', error.message);
    }
}

// POST /api/payments/:tranId/approve   (managers)  Approve a payment that was put on hold.
async function approveHeld(req, res) {
    try {
        const payment = await Payment.findOne({ tranId: req.params.tranId });
        if (!payment) {
            return sendResponse(res, 404, false, 'Payment not found.');
        }
        if (payment.status !== 'OnHold') {
            return sendResponse(res, 409, false, 'Only a payment that is on hold can be approved.');
        }
        const actor = actorFrom(req);

        const bill = await Bill.findOneAndUpdate(
            { billNumber: payment.billNumber, status: 'OnHold', transactionId: payment.tranId },
            { $set: { status: 'Paid', paidAt: new Date(), paymentMethod: 'Online' } },
            { returnDocument: 'after' }
        );
        if (!bill) {
            return sendResponse(res, 409, false, 'The bill is no longer on hold.');
        }

        payment.status = 'Paid';
        addStep(payment, 'Approved', 'Approved by ' + actor.name + '. Bill ' + payment.billNumber + ' is now paid.');
        await payment.save();
        await closeAlerts(payment.tranId, actor, 'Hold approved');
        await logAudit({
            req,
            actor,
            action: 'payment.approved',
            targetType: 'Bill',
            targetId: payment.billNumber,
            summary: actor.name + ' approved the held payment ' + payment.tranId + '.',
            details: { tranId: payment.tranId, amount: payment.amount }
        });
        announce(req, 'billing:paid', { billNumber: payment.billNumber, amount: payment.amount, method: 'Online' });
        return sendResponse(res, 200, true, 'Payment approved. The bill is paid.', { bill, payment });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/payments/:tranId/reject  Body: { reason }   (managers)
// Gives the money back through the gateway and cancels the bill (its tests can be billed again).
async function rejectHeld(req, res) {
    try {
        const payment = await Payment.findOne({ tranId: req.params.tranId });
        if (!payment) {
            return sendResponse(res, 404, false, 'Payment not found.');
        }
        if (payment.status !== 'OnHold') {
            return sendResponse(res, 409, false, 'Only a payment that is on hold can be rejected.');
        }
        const actor = actorFrom(req);
        const reason = String((req.body || {}).reason || '').trim() || 'Risky payment rejected by a manager';

        const result = await gatewayRefund(payment, payment.amount, reason, actor);
        if (!result.ok) {
            return sendResponse(res, result.statusCode, false, result.message);
        }

        const bill = await Bill.findOneAndUpdate(
            { billNumber: payment.billNumber, status: 'OnHold' },
            { $set: { status: 'Cancelled' } },
            { returnDocument: 'after' }
        );
        if (bill) {
            await releaseCodeUse(bill.discountCode);
        }

        payment.status = 'Rejected';
        addStep(payment, 'Rejected', 'Rejected by ' + actor.name + '. The money is being given back and the bill was cancelled.');
        await payment.save();
        await closeAlerts(payment.tranId, actor, 'Hold rejected and refunded');
        await logAudit({
            req,
            actor,
            action: 'payment.rejected',
            targetType: 'Bill',
            targetId: payment.billNumber,
            summary: actor.name + ' rejected the held payment ' + payment.tranId + ' and refunded ' + money(payment.amount) + '.',
            details: { tranId: payment.tranId, amount: payment.amount, reason }
        });
        announce(req, 'billing:updated', { billNumber: payment.billNumber });
        return sendResponse(res, 200, true, 'Payment rejected and refunded. The bill was cancelled.', { payment });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/payments/:tranId/refund  Body: { reason }   (managers)
// For a payment that arrived but did not match its bill: give all the money back.
async function refundMismatch(req, res) {
    try {
        const payment = await Payment.findOne({ tranId: req.params.tranId });
        if (!payment) {
            return sendResponse(res, 404, false, 'Payment not found.');
        }
        if (payment.status !== 'Mismatch') {
            return sendResponse(res, 409, false, 'Only a payment that needs checking can be refunded here.');
        }
        const actor = actorFrom(req);
        const reason = String((req.body || {}).reason || '').trim() || 'Payment did not match its bill';

        const result = await gatewayRefund(payment, payment.amount, reason, actor);
        if (!result.ok) {
            return sendResponse(res, result.statusCode, false, result.message);
        }
        payment.status = 'Refunded';
        await payment.save();
        await closeAlerts(payment.tranId, actor, 'Refunded');
        await logAudit({
            req,
            actor,
            action: 'payment.refunded',
            targetType: 'Bill',
            targetId: payment.billNumber,
            summary: actor.name + ' refunded the mismatched payment ' + payment.tranId + ' (' + money(payment.amount) + ').',
            details: { tranId: payment.tranId, amount: payment.amount, reason }
        });
        return sendResponse(res, 200, true, 'Refund requested. The money is going back to the patient.', { payment });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// ----- QR pay link -----

function hashToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

// POST /api/payments/paylink  Body: { billId, minutes }   (staff)
async function createPayLink(req, res) {
    try {
        const body = req.body || {};
        const found = await loadBillById(body.billId);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;
        if (bill.status !== 'Unpaid') {
            return sendResponse(res, 409, false, 'Only an unpaid bill can have a pay link.');
        }
        if (bill.totalAmount < gateway.minAmount) {
            return sendResponse(res, 400, false, 'Online payment needs a bill of at least ' + money(gateway.minAmount) + '.');
        }
        if (!gateway.isConfigured()) {
            return sendResponse(res, 503, false, gateway.notSetUpMessage());
        }

        let minutes = Number(body.minutes) || 60;
        minutes = Math.min(Math.max(Math.round(minutes), 5), 1440);

        const token = crypto.randomBytes(24).toString('base64url'); // 32 random characters nobody can guess
        const expiresAt = new Date(Date.now() + minutes * 60 * 1000);
        const actor = actorFrom(req);
        await PayLink.create({
            tokenHash: hashToken(token),
            billNumber: bill.billNumber,
            billId: String(bill._id),
            expiresAt,
            createdByName: actor.name
        });

        await logAudit({
            req,
            actor,
            action: 'paylink.created',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'A QR pay link for bill ' + bill.billNumber + ' was made (valid for ' + minutes + ' minutes).',
            details: { minutes }
        });
        return sendResponse(res, 201, true, 'Pay link ready.', {
            url: gateway.getConfig().frontendUrl + '/pay/' + token,
            expiresAt
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

const badLinkTries = new Map(); // ip -> { count, resetAt }

// Counts wrong links from one IP address. Ten in ten minutes raises an alert.
async function noteBadLink(req) {
    const key = req.ip || 'unknown';
    const now = Date.now();
    let record = badLinkTries.get(key);
    if (!record || record.resetAt <= now) {
        record = { count: 0, resetAt: now + 10 * 60 * 1000 };
        badLinkTries.set(key, record);
    }
    record.count += 1;
    if (record.count === 10) {
        await raiseAlert({
            rule: 'PAYLINK_GUESSING',
            severity: 'Medium',
            message: 'Someone at ' + key + ' tried 10 wrong pay links in 10 minutes.',
            actorName: key,
            dedupeMinutes: 60
        });
    }
}

// Finds the bill that a pay link belongs to. Gives back { link, bill } or { error }.
async function findLink(token, req) {
    const link = await PayLink.findOne({ tokenHash: hashToken(token) });
    if (!link) {
        await noteBadLink(req);
        return { error: { statusCode: 404, message: 'This payment link is not valid.' } };
    }
    if (link.expiresAt.getTime() < Date.now()) {
        return { error: { statusCode: 410, message: 'This payment link has expired. Please ask the lab for a new one.' } };
    }
    const bill = await Bill.findOne({ billNumber: link.billNumber });
    if (!bill) {
        return { error: { statusCode: 404, message: 'This payment link is not valid.' } };
    }
    return { link, bill };
}

// GET /api/pay/:token   (public)  What the patient sees on the pay page.
async function getPayLink(req, res) {
    try {
        const found = await findLink(req.params.token, req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const { bill, link } = found;
        return sendResponse(res, 200, true, 'Bill found.', {
            billNumber: bill.billNumber,
            patientName: bill.patientName,
            items: bill.items.map((item) => ({ testType: item.testType, price: item.price })),
            subtotal: bill.subtotal,
            discountCode: bill.discountCode,
            discountAmount: bill.discountAmount,
            totalAmount: bill.totalAmount,
            status: bill.status,
            expiresAt: link.expiresAt,
            gatewayConfigured: gateway.isConfigured(),
            gatewayName: gateway.label
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/pay/:token/start   (public)
async function startPayLink(req, res) {
    try {
        const found = await findLink(req.params.token, req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const started = await startPayment(found.bill, 'PayLink', { id: '', name: 'Patient (pay link)', role: '' }, req);
        if (started.error) {
            return sendResponse(res, started.error.statusCode, false, started.error.message);
        }
        return sendResponse(res, 201, true, 'Payment started.', { gatewayUrl: started.gatewayUrl });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

module.exports = {
    initPayment,
    handleSuccess,
    handleFail: handleNotPaid('Failed', 'Payment failed'),
    handleCancel: handleNotPaid('Cancelled', 'Payment cancelled'),
    handleIpn,
    checkPayment,
    getBillPayments,
    getAttention,
    refundBill,
    checkBillRefund: checkRefund_,
    approveHeld,
    rejectHeld,
    refundMismatch,
    createPayLink,
    getPayLink,
    startPayLink
};
