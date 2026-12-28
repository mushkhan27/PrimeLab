const mongoose = require('mongoose');

const purchaseOrderItemSchema = new mongoose.Schema({
    itemName: { type: String, required: true },
    orderedQuantity: { type: Number, required: true },
    unit: { type: String, default: 'bottles' },
    dispatchedQuantity: { type: Number, default: 0 },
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
        supplierId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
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
            enum: ['Pending', 'Confirmed', 'Dispatched', 'Declined', 'Received'],
            default: 'Pending'
        },
        items: [purchaseOrderItemSchema],
        // Supplier confirmation / dispatch fields
        expectedDeliveryDate: {
            type: String,
            default: ''
        },
        supplierNote: {
            type: String,
            default: ''
        },
        supplierInvoiceNumber: {
            type: String,
            default: ''
        },
        confirmedAt: {
            type: Date,
            default: null
        },
        dispatchedAt: {
            type: Date,
            default: null
        },
        declinedAt: {
            type: Date,
            default: null
        },
        declineReason: {
            type: String,
            default: ''
        },
        // Management verification fields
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