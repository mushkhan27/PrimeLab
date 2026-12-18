const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const DiscountCode = require('../models/DiscountCode');
const Sample = require('../models/Sample'); // Moumita's model. We only READ from it.
const { getTestPrice } = require('../utils/testPrices');
const { logAudit, actorFrom } = require('../utils/audit');         // Module 3: audit trail
const { checkDiscount, checkCancels } = require('../utils/alerts'); // Module 3: security alerts

// How a patient can pay.
const PAYMENT_METHODS = ['Cash', 'Card', 'Mobile Banking'];

// Every API answers in the same shape (Playbook rule):
// { success: true/false, message: "...", data: {...} }
function sendResponse(res, statusCode, success, message, data) {
    return res.status(statusCode).json({ success, message, data: data || null });
}

// Rounds money to 2 decimals so we never get 0.30000000000000004.
function round2(number) {
    return Math.round((number + Number.EPSILON) * 100) / 100;
}

// Makes a bill number like BILL-7K2M9Q
function makeBillNumber() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let text = '';
    for (let i = 0; i < 6; i++) {
        text += letters.charAt(Math.floor(Math.random() * letters.length));
    }
    return 'BILL-' + text;
}

// =====================================================================
// Discount rules
// =====================================================================

// How many taka does this code take off a bill of this size?
function calculateDiscount(discount, subtotal) {
    let amount = 0;
    if (discount.discountType === 'percent') {
        amount = (subtotal * discount.discountValue) / 100;
    } else {
        amount = discount.discountValue;
    }
    // A discount can never be more than the bill itself.
    return round2(Math.min(amount, subtotal));
}

// Checks every rule of a discount code.
// Gives back { ok: true, discount, amount } or { ok: false, statusCode, message }.
async function checkDiscountCode(codeText, subtotal) {
    const code = String(codeText || '').trim().toUpperCase();
    if (!code) {
        return { ok: false, statusCode: 400, message: 'Please enter a discount code.' };
    }

    const discount = await DiscountCode.findOne({ code });
    if (!discount) {
        return { ok: false, statusCode: 404, message: 'The code "' + code + '" does not exist.' };
    }
    if (!discount.isActive) {
        return { ok: false, statusCode: 400, message: 'The code "' + code + '" is switched off.' };
    }
    if (discount.expiresAt && discount.expiresAt < new Date()) {
        return { ok: false, statusCode: 400, message: 'The code "' + code + '" has expired.' };
    }
    if (discount.maxUses !== null && discount.timesUsed >= discount.maxUses) {
        return { ok: false, statusCode: 400, message: 'The code "' + code + '" has been used the maximum number of times.' };
    }
    if (subtotal < discount.minBillAmount) {
        return {
            ok: false,
            statusCode: 400,
            message: 'The code "' + code + '" needs a bill of at least ৳' + discount.minBillAmount + '.'
        };
    }

    return { ok: true, discount, amount: calculateDiscount(discount, subtotal) };
}

// A code was used on a bill: count it.
async function countCodeUse(code) {
    if (code) {
        await DiscountCode.updateOne({ code }, { $inc: { timesUsed: 1 } });
    }
}

// A code was taken off a bill (or the bill was cancelled): give the use back.
async function releaseCodeUse(code) {
    if (code) {
        await DiscountCode.updateOne({ code, timesUsed: { $gt: 0 } }, { $inc: { timesUsed: -1 } });
    }
}

// =====================================================================
// Discount codes (managers and owners)
// =====================================================================

// POST /api/discounts/seed -> adds 3 sample codes (safe to click many times)
async function seedDiscounts(req, res) {
    try {
        const samples = [
            { code: 'PRIME10', description: '10% off any bill', discountType: 'percent', discountValue: 10 },
            {
                code: 'SAVE100',
                description: '৳100 off bills of ৳1000 or more',
                discountType: 'fixed',
                discountValue: 100,
                minBillAmount: 1000
            },
            {
                code: 'FIRST20',
                description: '20% off, for the first 5 uses only',
                discountType: 'percent',
                discountValue: 20,
                maxUses: 5
            }
        ];

        let added = 0;
        for (const sample of samples) {
            // $setOnInsert only fills the code when it does not exist yet.
            const result = await DiscountCode.updateOne(
                { code: sample.code },
                { $setOnInsert: sample },
                { upsert: true }
            );
            if (result.upsertedCount > 0) {
                added++;
            }
        }

        const discounts = await DiscountCode.find().sort({ code: 1 });
        const message = added > 0 ? added + ' sample discount code(s) added.' : 'Sample discount codes already exist.';
        await logAudit({ req, action: 'discount.seeded', targetType: 'DiscountCode', summary: 'Sample discount codes were loaded.' });
        return sendResponse(res, 200, true, message, { discounts });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/discounts -> all codes
async function getDiscounts(req, res) {
    try {
        const discounts = await DiscountCode.find().sort({ code: 1 });
        return sendResponse(res, 200, true, 'Discount codes found.', { discounts });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/discounts -> add a new code
async function createDiscount(req, res) {
    try {
        const body = req.body || {};
        if (!body.code || !body.discountType || body.discountValue === undefined || body.discountValue === '') {
            return sendResponse(res, 400, false, 'code, discountType and discountValue are required.');
        }

        const existing = await DiscountCode.findOne({ code: String(body.code).trim().toUpperCase() });
        if (existing) {
            return sendResponse(res, 409, false, 'This discount code already exists.');
        }

        const discount = await DiscountCode.create({
            code: body.code,
            description: body.description,
            discountType: body.discountType,
            discountValue: Number(body.discountValue),
            minBillAmount: body.minBillAmount ? Number(body.minBillAmount) : 0,
            maxUses: body.maxUses ? Number(body.maxUses) : null,
            expiresAt: body.expiresAt ? body.expiresAt : null
        });
        await logAudit({
            req,
            action: 'discount.created',
            targetType: 'DiscountCode',
            targetId: discount.code,
            summary: 'Discount code ' + discount.code + ' was added (' + discount.discountValue + (discount.discountType === 'percent' ? '%' : ' taka') + ' off).',
            details: { discountType: discount.discountType, discountValue: discount.discountValue }
        });
        return sendResponse(res, 201, true, 'Discount code added.', { discount });
    } catch (error) {
        if (error.name === 'ValidationError') {
            return sendResponse(res, 400, false, error.message);
        }
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/discounts/:discountId -> switch on/off or change the rules
async function updateDiscount(req, res) {
    try {
        const { discountId } = req.params;
        if (!mongoose.isValidObjectId(discountId)) {
            return sendResponse(res, 400, false, 'discountId is not valid.');
        }
        const discount = await DiscountCode.findById(discountId);
        if (!discount) {
            return sendResponse(res, 404, false, 'Discount code not found.');
        }

        // Only these fields can be changed.
        const body = req.body || {};
        ['description', 'discountValue', 'minBillAmount', 'maxUses', 'expiresAt', 'isActive'].forEach((field) => {
            if (body[field] !== undefined) {
                discount[field] = body[field];
            }
        });

        await discount.save(); // save() also checks the rules in the model
        await logAudit({
            req,
            action: 'discount.updated',
            targetType: 'DiscountCode',
            targetId: discount.code,
            summary: 'Discount code ' + discount.code + ' was changed (' + (discount.isActive ? 'on' : 'off') + ').',
            details: { isActive: discount.isActive }
        });
        return sendResponse(res, 200, true, 'Discount code updated.', { discount });
    } catch (error) {
        if (error.name === 'ValidationError') {
            return sendResponse(res, 400, false, error.message);
        }
        return sendResponse(res, 500, false, error.message);
    }
}

// =====================================================================
// Finding the tests that still need to be billed
// =====================================================================

// The ids of all samples that are already on a bill (cancelled bills do not count).
async function getBilledSampleIds() {
    const bills = await Bill.find({ status: { $ne: 'Cancelled' } }).select('items.sampleId');
    const billed = new Set();
    bills.forEach((bill) => {
        bill.items.forEach((item) => billed.add(item.sampleId));
    });
    return billed;
}

// GET /api/bills/unbilled -> patients who have tests that are not on a bill yet
async function getUnbilledPatients(req, res) {
    try {
        const billed = await getBilledSampleIds();
        const samples = await Sample.find().sort({ createdAt: 1 });

        // Group the samples by patient.
        const patients = {};
        samples.forEach((sample) => {
            if (billed.has(sample.sampleId)) {
                return;
            }
            if (!patients[sample.patientId]) {
                patients[sample.patientId] = {
                    patientId: sample.patientId,
                    patientName: sample.patientName,
                    testCount: 0,
                    unpricedCount: 0,
                    subtotal: 0,
                    tests: []
                };
            }
            const patient = patients[sample.patientId];
            const price = getTestPrice(sample.testType);
            patient.tests.push(sample.testType);
            if (price === undefined) {
                patient.unpricedCount++;
            } else {
                patient.testCount++;
                patient.subtotal = round2(patient.subtotal + price);
            }
        });

        return sendResponse(res, 200, true, 'Patients to bill found.', { patients: Object.values(patients) });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// =====================================================================
// Bills
// =====================================================================

// POST /api/bills
// Body: { patientId, discountCode (optional) }
// Makes ONE bill with every test of this patient that is not billed yet.
async function createBill(req, res) {
    try {
        const body = req.body || {};
        const patientId = String(body.patientId || '').trim();
        if (!patientId) {
            return sendResponse(res, 400, false, 'patientId is required.');
        }

        // Step 1: find this patient's tests.
        const samples = await Sample.find({ patientId }).sort({ createdAt: 1 });
        if (samples.length === 0) {
            return sendResponse(res, 404, false, 'No tests found for patient "' + patientId + '".');
        }

        // Step 2: keep the tests that are not billed yet and have a price.
        const billed = await getBilledSampleIds();
        const items = [];
        const skipped = [];
        samples.forEach((sample) => {
            if (billed.has(sample.sampleId)) {
                skipped.push({ sampleId: sample.sampleId, reason: 'Already on another bill.' });
                return;
            }
            const price = getTestPrice(sample.testType);
            if (price === undefined) {
                skipped.push({ sampleId: sample.sampleId, reason: 'No price for "' + sample.testType + '".' });
                return;
            }
            items.push({ sampleId: sample.sampleId, testType: sample.testType, price });
        });

        if (items.length === 0) {
            return sendResponse(res, 409, false, 'There is nothing new to bill for this patient.', { skipped });
        }

        // Step 3: add up the price.
        let subtotal = 0;
        items.forEach((item) => {
            subtotal += item.price;
        });
        subtotal = round2(subtotal);

        // Step 4: check the discount code, if the staff typed one.
        let discountCode = '';
        let discountAmount = 0;
        if (String(body.discountCode || '').trim() !== '') {
            const check = await checkDiscountCode(body.discountCode, subtotal);
            if (!check.ok) {
                return sendResponse(res, check.statusCode, false, check.message);
            }
            discountCode = check.discount.code;
            discountAmount = check.amount;
        }

        // Step 5: save the bill. (Try again if the random bill number is taken.)
        let bill = null;
        for (let attempt = 0; attempt < 5 && !bill; attempt++) {
            try {
                bill = await Bill.create({
                    billNumber: makeBillNumber(),
                    patientId,
                    patientName: samples[0].patientName,
                    items,
                    subtotal,
                    discountCode,
                    discountAmount,
                    totalAmount: round2(subtotal - discountAmount),
                    createdByName: req.user ? req.user.name : ''
                });
            } catch (error) {
                if (error.code !== 11000) {
                    throw error;
                }
            }
        }
        if (!bill) {
            return sendResponse(res, 500, false, 'Could not make a bill number. Please try again.');
        }

        await countCodeUse(discountCode);
        await logAudit({
            req,
            action: 'bill.created',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Bill ' + bill.billNumber + ' made for ' + bill.patientName + ' (৳' + bill.totalAmount.toFixed(2) + ').',
            details: { totalAmount: bill.totalAmount, discountCode: bill.discountCode, tests: bill.items.length }
        });
        await checkDiscount(bill, actorFrom(req));
        return sendResponse(res, 201, true, 'Bill created.', { bill, skipped });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/bills?patientId=...&status=Unpaid
async function getBills(req, res) {
    try {
        const filter = {};
        if (req.query.patientId) {
            filter.patientId = req.query.patientId;
        }
        if (req.query.status) {
            filter.status = req.query.status;
        }
        const bills = await Bill.find(filter).sort({ createdAt: -1 });
        return sendResponse(res, 200, true, 'Bills found.', { bills });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// Loads one bill from the :billId in the URL.
// Gives back { bill } or { error: { statusCode, message } }.
async function loadBill(req) {
    const { billId } = req.params;
    if (!mongoose.isValidObjectId(billId)) {
        return { error: { statusCode: 400, message: 'billId is not valid.' } };
    }
    const bill = await Bill.findById(billId);
    if (!bill) {
        return { error: { statusCode: 404, message: 'Bill not found.' } };
    }
    return { bill };
}

// GET /api/bills/:billId
async function getBill(req, res) {
    try {
        const found = await loadBill(req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        return sendResponse(res, 200, true, 'Bill found.', { bill: found.bill });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/bills/:billId/discount  Body: { discountCode }
async function applyDiscount(req, res) {
    try {
        const found = await loadBill(req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;

        if (bill.status !== 'Unpaid') {
            return sendResponse(res, 409, false, 'Only an unpaid bill can be changed.');
        }

        const check = await checkDiscountCode((req.body || {}).discountCode, bill.subtotal);
        if (!check.ok) {
            return sendResponse(res, check.statusCode, false, check.message);
        }
        if (bill.discountCode === check.discount.code) {
            return sendResponse(res, 409, false, 'This code is already on the bill.');
        }

        // If another code was on the bill, give its use back.
        const oldCode = bill.discountCode;

        bill.discountCode = check.discount.code;
        bill.discountAmount = check.amount;
        bill.totalAmount = round2(bill.subtotal - check.amount);
        await bill.save();

        await countCodeUse(bill.discountCode);
        await releaseCodeUse(oldCode);

        await logAudit({
            req,
            action: 'bill.discount_applied',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Code ' + bill.discountCode + ' (-৳' + bill.discountAmount.toFixed(2) + ') applied to bill ' + bill.billNumber + '.',
            details: { discountCode: bill.discountCode, discountAmount: bill.discountAmount, oldCode }
        });
        await checkDiscount(bill, actorFrom(req));
        return sendResponse(res, 200, true, 'Discount applied.', { bill });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// DELETE /api/bills/:billId/discount
async function removeDiscount(req, res) {
    try {
        const found = await loadBill(req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;

        if (bill.status !== 'Unpaid') {
            return sendResponse(res, 409, false, 'Only an unpaid bill can be changed.');
        }
        if (!bill.discountCode) {
            return sendResponse(res, 409, false, 'This bill has no discount.');
        }

        const oldCode = bill.discountCode;
        bill.discountCode = '';
        bill.discountAmount = 0;
        bill.totalAmount = bill.subtotal;
        await bill.save();

        await releaseCodeUse(oldCode);
        await logAudit({
            req,
            action: 'bill.discount_removed',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Code ' + oldCode + ' was removed from bill ' + bill.billNumber + '.',
            details: { discountCode: oldCode }
        });
        return sendResponse(res, 200, true, 'Discount removed.', { bill });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/bills/:billId/pay  Body: { paymentMethod (optional) }
async function payBill(req, res) {
    try {
        const found = await loadBill(req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;

        if (bill.status === 'Paid' || bill.status === 'Refunded') {
            return sendResponse(res, 409, false, 'This bill is already paid.');
        }
        if (bill.status === 'Cancelled') {
            return sendResponse(res, 409, false, 'A cancelled bill cannot be paid.');
        }
        if (bill.status === 'OnHold') {
            return sendResponse(res, 409, false, 'An online payment for this bill is on hold. A manager must approve or reject it first.');
        }

        const paymentMethod = (req.body || {}).paymentMethod || 'Cash';
        if (!PAYMENT_METHODS.includes(paymentMethod)) {
            return sendResponse(res, 400, false, 'paymentMethod must be one of: ' + PAYMENT_METHODS.join(', ') + '.');
        }

        // One database step ("only if still Unpaid"), so an online payment that arrives at the
        // same moment cannot pay the same bill twice.
        const paid = await Bill.findOneAndUpdate(
            { _id: bill._id, status: 'Unpaid' },
            { $set: { status: 'Paid', paidAt: new Date(), paymentMethod } },
            { returnDocument: 'after' }
        );
        if (!paid) {
            return sendResponse(res, 409, false, 'This bill was changed by someone else. Please open it again.');
        }

        await logAudit({
            req,
            action: 'bill.paid',
            targetType: 'Bill',
            targetId: paid.billNumber,
            summary: 'Bill ' + paid.billNumber + ' marked as paid by ' + paymentMethod + ' (৳' + paid.totalAmount.toFixed(2) + ').',
            details: { paymentMethod, totalAmount: paid.totalAmount }
        });
        try {
            const io = req.app.get('io');
            if (io) {
                io.emit('billing:paid', { billNumber: paid.billNumber, amount: paid.totalAmount, method: paymentMethod });
            }
        } catch (error) {
            // A missing live update must never stop a payment.
        }

        return sendResponse(res, 200, true, 'Bill marked as paid.', { bill: paid });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/bills/:billId/cancel
// The tests on a cancelled bill can be billed again.
async function cancelBill(req, res) {
    try {
        const found = await loadBill(req);
        if (found.error) {
            return sendResponse(res, found.error.statusCode, false, found.error.message);
        }
        const bill = found.bill;

        if (bill.status === 'Paid' || bill.status === 'Refunded') {
            return sendResponse(res, 409, false, 'A paid bill cannot be cancelled. Refund it instead.');
        }
        if (bill.status === 'Cancelled') {
            return sendResponse(res, 409, false, 'This bill is already cancelled.');
        }
        if (bill.status === 'OnHold') {
            return sendResponse(res, 409, false, 'An online payment for this bill is on hold. Approve or reject it first.');
        }

        bill.status = 'Cancelled';
        await bill.save();

        await releaseCodeUse(bill.discountCode);
        await logAudit({
            req,
            action: 'bill.cancelled',
            targetType: 'Bill',
            targetId: bill.billNumber,
            summary: 'Bill ' + bill.billNumber + ' was cancelled.',
            details: { totalAmount: bill.totalAmount }
        });
        await checkCancels(actorFrom(req));
        return sendResponse(res, 200, true, 'Bill cancelled.', { bill });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

module.exports = {
    seedDiscounts,
    getDiscounts,
    createDiscount,
    updateDiscount,
    getUnbilledPatients,
    createBill,
    getBills,
    getBill,
    applyDiscount,
    removeDiscount,
    payBill,
    cancelBill,
    releaseCodeUse // also used by the payment code (Module 3)
};
