const mongoose = require('mongoose');

// One test on a bill. The price is copied here when the bill is made,
// so changing the price list later does not change old bills.
const billItemSchema = new mongoose.Schema(
    {
        sampleId: { type: String, required: true },
        testType: { type: String, required: true },
        price: { type: Number, required: true, min: 0 }
    },
    { _id: false }
);

// One refund on a bill. It can go through the payment gateway (online payments)
// or be written down by hand (cash, card or mobile banking payments).
const refundSchema = new mongoose.Schema(
    {
        refundId: { type: String, required: true },
        amount: { type: Number, required: true, min: 0 },
        reason: { type: String, default: '' },
        mode: { type: String, enum: ['Gateway', 'Manual'], default: 'Manual' },
        status: { type: String, enum: ['Processing', 'Refunded', 'Failed'], default: 'Refunded' },
        refundRefId: { type: String, default: '' },
        errorReason: { type: String, default: '' },
        requestedByName: { type: String, default: '' },
        requestedAt: { type: Date, default: Date.now },
        completedAt: { type: Date, default: null }
    },
    { _id: false }
);

const billSchema = new mongoose.Schema(
    {
        billNumber: { type: String, required: true, unique: true },
        patientId: { type: String, required: true },
        patientName: { type: String, default: '' },

        items: { type: [billItemSchema], default: [] },

        subtotal: { type: Number, required: true, min: 0 },
        discountCode: { type: String, default: '' },
        discountAmount: { type: Number, default: 0, min: 0 },
        totalAmount: { type: Number, required: true, min: 0 },

        // Unpaid, Paid, Cancelled   = the Module 2 statuses
        // OnHold   = paid online but the gateway said "risky", a manager must approve or reject it
        // Refunded = the whole amount was given back
        status: { type: String, enum: ['Unpaid', 'Paid', 'Cancelled', 'OnHold', 'Refunded'], default: 'Unpaid' },
        paidAt: { type: Date, default: null },
        paymentMethod: { type: String, default: '' },

        // Filled in when the bill is paid online with Stripe or SSLCommerz (Module 3)
        transactionId: { type: String, default: '' },
        bankTranId: { type: String, default: '' },
        cardType: { type: String, default: '' },

        // Refunds (Module 3)
        refundedAmount: { type: Number, default: 0, min: 0 },
        refunds: { type: [refundSchema], default: [] },

        // Name of the staff member who made the bill.
        createdByName: { type: String, default: '' }
    },
    { timestamps: true }
);

// Makes it fast to ask "is this sample already on a bill?"
billSchema.index({ 'items.sampleId': 1 });
billSchema.index({ patientId: 1 });

module.exports = mongoose.model('Bill', billSchema, 'primelabBills');
