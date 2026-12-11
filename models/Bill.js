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

        status: { type: String, enum: ['Unpaid', 'Paid', 'Cancelled'], default: 'Unpaid' },
        paidAt: { type: Date, default: null },
        paymentMethod: { type: String, default: '' },

        // Name of the staff member who made the bill.
        createdByName: { type: String, default: '' }
    },
    { timestamps: true }
);

// Makes it fast to ask "is this sample already on a bill?"
billSchema.index({ 'items.sampleId': 1 });
billSchema.index({ patientId: 1 });

module.exports = mongoose.model('Bill', billSchema, 'primelabBills');
