const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema({
    itemName: {
        type: String,
        required: true,
        unique: true
    },
    batchNo: {
        type: String,
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        default: 0
    },
    expiryDate: {
        type: String,
        required: true
    }
});

module.exports = mongoose.model('Inventory', inventorySchema);