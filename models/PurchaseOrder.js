const mongoose = require('mongoose');

const purchaseOrderItemSchema = new mongoose.Schema({
    itemName: { type: String, required: true },
    orderedQuantity: { type: Number, required: true },
    unit: { type: String, default: 'bottles' },
    receivedQuantity: { type: Number, default: 0 },
    batchNo: { type: String, default: '' },
    expiryDate: { type: String, default: '' }
});

const purchaseOrderSchema = new mongoose.Schema(
    {
        poNumber: {
            type: String,
            required: true,
            unique: true
        },
        supplier: {
            type: String,
            required: true,
            default: 'MediChem Supplies Ltd'
        },
        supplierEmail: {
            type: String,
            default: ''
        },
        orderedOn: {
            type: String,
            required: true
        },
        status: {
            type: String,
            enum: ['Pending', 'Received'],
            default: 'Pending'
        },
        items: [purchaseOrderItemSchema],
        invoiceNumber: {
            type: String,
            default: ''
        },
        invoiceFileName: {
            type: String,
            default: ''
        },
        verifiedBy: {
            type: String,
            default: ''
        },
        verifiedAt: {
            type: Date
        },
        // Module 3: Automated PDF PO & Ethereal Email tracking
        emailedTo: {
            type: String,
            default: ''
        },
        emailedAt: {
            type: Date,
            default: null
        },
        emailMessageId: {
            type: String,
            default: ''
        },
        emailPreviewUrl: {
            type: String,
            default: ''
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('PurchaseOrder', purchaseOrderSchema);