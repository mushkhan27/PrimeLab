const mongoose = require('mongoose');

// One step in the life of a payment, shown as the "payment timeline" on a bill.
const timelineStepSchema = new mongoose.Schema(
    {
        step: { type: String, required: true },
        note: { type: String, default: '' },
        at: { type: Date, default: Date.now }
    },
    { _id: false }
);

// One refund that was asked from the payment gateway.
const gatewayRefundSchema = new mongoose.Schema(
    {
        refundTransId: { type: String, required: true },
        refundRefId: { type: String, default: '' },
        amount: { type: Number, required: true, min: 0 },
        remarks: { type: String, default: '' },
        status: { type: String, enum: ['Processing', 'Refunded', 'Failed'], default: 'Processing' },
        errorReason: { type: String, default: '' },
        requestedByName: { type: String, default: '' },
        requestedAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

// One try to pay one bill online (with Stripe or SSLCommerz).
// A bill can have several of these (for example the first try failed).
const paymentSchema = new mongoose.Schema(
    {
        tranId: { type: String, required: true, unique: true },
        billNumber: { type: String, required: true },
        billId: { type: String, required: true },
        patientName: { type: String, default: '' },
        amount: { type: Number, required: true, min: 0 },
        currency: { type: String, default: 'BDT' },
        source: { type: String, enum: ['Staff', 'PayLink'], default: 'Staff' },

        // Initiated   = sent to the gateway, waiting for the patient
        // Paid        = the gateway confirmed it and the bill is paid
        // OnHold      = confirmed but the gateway marked it risky, a manager must decide
        // Mismatch    = confirmed but the amount or the bill did not match, needs a manager
        // Failed, Cancelled, Expired = the patient did not finish paying
        // Rejected    = a manager rejected a held payment (and it was refunded)
        // Refunded    = the whole payment was refunded
        status: {
            type: String,
            enum: ['Initiated', 'Paid', 'OnHold', 'Mismatch', 'Failed', 'Cancelled', 'Expired', 'Rejected', 'Refunded'],
            default: 'Initiated'
        },

        // Which gateway this payment was started with. Payments saved before this field existed were SSLCommerz.
        provider: { type: String, enum: ['stripe', 'sslcommerz'], default: 'sslcommerz' },

        // The gateway's own id for the payment page (Stripe: the Checkout Session id)
        sessionKey: { type: String, default: '' },
        valId: { type: String, default: '' },
        // Stripe: the PaymentIntent id (used to refund). SSLCommerz: the bank transaction id.
        bankTranId: { type: String, default: '' },
        cardType: { type: String, default: '' },
        // 1 = the gateway marked the payment risky (Stripe: risk level elevated or highest)
        riskLevel: { type: Number, default: 0 },
        riskTitle: { type: String, default: '' },

        createdByName: { type: String, default: '' },
        timeline: { type: [timelineStepSchema], default: [] },
        refunds: { type: [gatewayRefundSchema], default: [] }
    },
    { timestamps: true }
);

paymentSchema.index({ billNumber: 1, createdAt: -1 });
paymentSchema.index({ status: 1 });

module.exports = mongoose.model('Payment', paymentSchema, 'primelabPayments');
