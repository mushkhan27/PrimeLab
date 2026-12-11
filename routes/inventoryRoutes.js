const express = require('express');
const router = express.Router();
const Inventory = require('../models/Inventory');
const PurchaseOrder = require('../models/PurchaseOrder');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

// Helper: calculate stock status ("OK", "Low stock", "Expiring in 30 days", "Expired")
function getStockStatus(item) {
    const today = new Date();
    const parsedExpiry = new Date(item.expiryDate);

    if (!isNaN(parsedExpiry.getTime())) {
        const diffMs = parsedExpiry.getTime() - today.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays < 0) {
            return 'Expired';
        }
        if (diffDays <= 30) {
            return 'Expiring in 30 days';
        }
    }

    if (item.quantity <= item.minThreshold) {
        return 'Low stock';
    }

    return 'OK';
}

// GET /api/inventory -> Fetch all reagents with computed alert statuses
router.get('/', async (req, res) => {
    try {
        const items = await Inventory.find().sort({ itemName: 1 });
        const enrichedItems = [];

        for (let i = 0; i < items.length; i++) {
            const plainItem = items[i].toObject();
            plainItem.status = getStockStatus(plainItem);
            enrichedItems.push(plainItem);
        }

        res.status(200).json({
            success: true,
            data: enrichedItems
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Feature 01 (Module 1): Usage-Based Auto-Deduction
// POST /api/inventory/deduct
router.post('/deduct', async (req, res) => {
    try {
        const { itemName, amountUsed } = req.body;

        if (!itemName || !amountUsed || Number(amountUsed) <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Valid itemName and positive amountUsed are required.'
            });
        }

        const existing = await Inventory.findOne({ itemName: itemName });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Item not found in inventory.'
            });
        }

        if (existing.quantity < Number(amountUsed)) {
            return res.status(400).json({
                success: false,
                message: `Insufficient stock. Only ${existing.quantity} ${existing.unit} available.`
            });
        }

        const updatedItem = await Inventory.findOneAndUpdate(
            { itemName: itemName },
            { $inc: { quantity: -Number(amountUsed) } },
            { returnDocument: 'after' }
        );

        res.status(200).json({
            success: true,
            message: 'Stock deducted successfully',
            updatedItem: updatedItem,
            data: updatedItem
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Feature 02 (Module 2 - Postman Direct Endpoint): Closed-Loop Restock Verification
// POST /api/inventory/restock
router.post('/restock', async (req, res) => {
    try {
        const { itemName, receivedQuantity, isManagerApproved } = req.body;

        if (!isManagerApproved) {
            return res.status(403).json({
                success: false,
                message: 'Manager approval required'
            });
        }

        const restockedItem = await Inventory.findOneAndUpdate(
            { itemName: itemName },
            { $inc: { quantity: Number(receivedQuantity) } },
            { returnDocument: 'after' }
        );

        if (!restockedItem) {
            return res.status(404).json({
                success: false,
                message: 'Item not found in inventory'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Restock verified and inventory updated',
            restockedItem: restockedItem,
            data: restockedItem
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/inventory/purchase-orders -> Fetch all Purchase Orders
router.get('/purchase-orders', async (req, res) => {
    try {
        const orders = await PurchaseOrder.find().sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: orders });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/inventory/purchase-orders -> Generate a new Pending Purchase Order from selected items
router.post('/purchase-orders', verifyToken, async (req, res) => {
    try {
        const { supplier, items } = req.body;

        if (!items || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Select at least one reagent to generate a Purchase Order.'
            });
        }

        const count = await PurchaseOrder.countDocuments();
        const nextNumber = String(143 + count).padStart(4, '0');
        const poNumber = `PO-2026-${nextNumber}`;

        const todayText = new Date().toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });

        const formattedItems = [];
        for (let i = 0; i < items.length; i++) {
            formattedItems.push({
                itemName: items[i].itemName,
                orderedQuantity: Number(items[i].orderedQuantity) || 20,
                unit: items[i].unit || 'bottles',
                receivedQuantity: Number(items[i].orderedQuantity) || 20,
                batchNo: items[i].batchNo || '',
                expiryDate: items[i].expiryDate || ''
            });
        }

        const newPO = await PurchaseOrder.create({
            poNumber: poNumber,
            supplier: supplier || 'MediChem Supplies Ltd',
            orderedOn: todayText,
            status: 'Pending',
            items: formattedItems
        });

        res.status(201).json({
            success: true,
            message: `Purchase Order ${poNumber} created and queued for manager verification.`,
            data: newPO
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Feature 02 (Module 2 - Manager-Only Closed-Loop Verification)
// POST /api/inventory/purchase-orders/:poNumber/receive
router.post('/purchase-orders/:poNumber/receive', verifyToken, requireRole('Manager', 'Owner'), async (req, res) => {
    try {
        const { poNumber } = req.params;
        const { items, invoiceNumber, invoiceFileName } = req.body;

        const po = await PurchaseOrder.findOne({ poNumber: poNumber });
        if (!po) {
            return res.status(404).json({
                success: false,
                message: `Purchase Order ${poNumber} not found.`
            });
        }

        if (po.status === 'Received') {
            return res.status(409).json({
                success: false,
                message: `Purchase Order ${poNumber} has already been verified and received.`
            });
        }

        // Validate every line item against Figma rules before touching inventory
        const validationErrors = [];

        if (!invoiceNumber || !invoiceNumber.trim()) {
            validationErrors.push('Supplier invoice number is required.');
        }

        for (let i = 0; i < items.length; i++) {
            const line = items[i];
            const receivedQty = Number(line.receivedQuantity);

            if (isNaN(receivedQty) || receivedQty < 0) {
                validationErrors.push(`${line.itemName}: Received quantity cannot be negative.`);
            }
            if (receivedQty > line.orderedQuantity) {
                validationErrors.push(`${line.itemName}: Received quantity (${receivedQty}) exceeds ordered quantity (${line.orderedQuantity}).`);
            }
            if (!line.expiryDate || !line.expiryDate.trim()) {
                validationErrors.push(`${line.itemName}: Expiry date is required.`);
            }
            if (!line.batchNo || !line.batchNo.trim()) {
                validationErrors.push(`${line.itemName}: Batch number is required.`);
            }
        }

        if (validationErrors.length > 0) {
            return res.status(400).json({
                success: false,
                message: `${validationErrors.length} problem(s) to fix before confirming receipt.`,
                errors: validationErrors
            });
        }

        // All checks passed -> Atomically increment inventory stock and update batch/expiry
        for (let i = 0; i < items.length; i++) {
            const line = items[i];
            const receivedQty = Number(line.receivedQuantity);

            if (receivedQty > 0) {
                await Inventory.findOneAndUpdate(
                    { itemName: line.itemName },
                    {
                        $inc: { quantity: receivedQty },
                        $set: {
                            batchNo: line.batchNo.trim(),
                            expiryDate: line.expiryDate.trim()
                        }
                    }
                );
            }
        }

        po.items = items;
        po.invoiceNumber = invoiceNumber.trim();
        po.invoiceFileName = invoiceFileName ? invoiceFileName.trim() : '';
        po.status = 'Received';
        po.verifiedBy = req.user.name;
        po.verifiedAt = new Date();
        await po.save();

        res.status(200).json({
            success: true,
            message: `Receipt confirmed for ${poNumber}. Inventory stock updated.`,
            data: po
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/inventory/seed-demo -> Seed Figma reagents + Purchase Orders
router.post('/seed-demo', async (req, res) => {
    try {
        await Inventory.deleteMany({});
        await PurchaseOrder.deleteMany({});

        const nextWeek = new Date();
        nextWeek.setDate(nextWeek.getDate() + 18);
        const expiringSoonText = nextWeek.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });

        await Inventory.create([
            {
                itemName: 'Glucose reagent (GOD-PAP)',
                batchNo: 'GL-88213',
                quantity: 3,
                minThreshold: 12,
                unit: 'bottles',
                expiryDate: '14 Mar 2027'
            },
            {
                itemName: 'Urine test strips',
                batchNo: 'US-1190',
                quantity: 2,
                minThreshold: 10,
                unit: 'boxes',
                expiryDate: expiringSoonText
            },
            {
                itemName: 'CBC diluent',
                batchNo: 'CD-19806',
                quantity: 5,
                minThreshold: 20,
                unit: 'bottles',
                expiryDate: '02 Feb 2027'
            },
            {
                itemName: 'HbA1c reagent kit',
                batchNo: 'HB-5101',
                quantity: 14,
                minThreshold: 6,
                unit: 'kits',
                expiryDate: '20 Jan 2027'
            }
        ]);

        await PurchaseOrder.create([
            {
                poNumber: 'PO-2026-0142',
                supplier: 'MediChem Supplies Ltd',
                orderedOn: '18 Oct 2026',
                status: 'Pending',
                items: [
                    {
                        itemName: 'Glucose reagent (GOD-PAP)',
                        orderedQuantity: 24,
                        unit: 'bottles',
                        receivedQuantity: 24,
                        batchNo: 'GL-88213',
                        expiryDate: '14 Mar 2027'
                    },
                    {
                        itemName: 'CBC diluent',
                        orderedQuantity: 48,
                        unit: 'bottles',
                        receivedQuantity: 48,
                        batchNo: 'CD-20417',
                        expiryDate: '02 Aug 2027'
                    },
                    {
                        itemName: 'HbA1c reagent kit',
                        orderedQuantity: 10,
                        unit: 'kits',
                        receivedQuantity: 10,
                        batchNo: 'HB-5530',
                        expiryDate: '15 Sep 2027'
                    }
                ]
            },
            {
                poNumber: 'PO-2026-0141',
                supplier: 'BioDiagnostics Corp',
                orderedOn: '04 Oct 2026',
                status: 'Received',
                invoiceNumber: 'INV-77109',
                invoiceFileName: 'invoice-77109.pdf',
                verifiedBy: 'Mushroor Khan (Manager)',
                items: [
                    {
                        itemName: 'Urine test strips',
                        orderedQuantity: 15,
                        unit: 'boxes',
                        receivedQuantity: 15,
                        batchNo: 'US-1190',
                        expiryDate: expiringSoonText
                    }
                ]
            }
        ]);

        res.status(200).json({
            success: true,
            message: 'Inventory reagents and Purchase Orders seeded!'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;