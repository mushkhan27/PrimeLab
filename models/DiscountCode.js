const mongoose = require('mongoose');

// A discount code the lab can give to a patient, like PRIME10.
const discountCodeSchema = new mongoose.Schema(
    {
        // The word the staff types. Always saved in capital letters.
        code: { type: String, required: true, unique: true, uppercase: true, trim: true },
        description: { type: String, default: '', trim: true },

        // "percent" = a % off the bill, "fixed" = a fixed number of taka off.
        discountType: { type: String, enum: ['percent', 'fixed'], required: true },
        discountValue: {
            type: Number,
            required: true,
            min: 0,
            validate: {
                validator: function (value) {
                    return this.discountType !== 'percent' || value <= 100;
                },
                message: 'A percent discount cannot be more than 100.'
            }
        },

        // The bill must be at least this much for the code to work.
        minBillAmount: { type: Number, default: 0, min: 0 },

        // How many times the code can be used. null means no limit.
        maxUses: { type: Number, default: null, min: 1 },
        timesUsed: { type: Number, default: 0, min: 0 },

        // After this date the code stops working. null means it never expires.
        expiresAt: { type: Date, default: null },

        // The manager can switch a code off without deleting it.
        isActive: { type: Boolean, default: true }
    },
    { timestamps: true }
);

module.exports = mongoose.model('DiscountCode', discountCodeSchema);
