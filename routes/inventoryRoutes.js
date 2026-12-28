const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Inventory = require('../models/Inventory');
const PurchaseOrder = require('../models/PurchaseOrder');
const AnomalyAlert = require('../models/AnomalyAlert');
const User = require('../models/User');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');
const { generatePurchaseOrderPdf, sendPurchaseOrderEmail, sendExpiryAlertEmail } = require('../utils/poMailer');
const { scanInventoryAlerts } = require('../utils/expiryCron');

// Helper: calculate stock status ("OK", "Low stock", "Expiring in 30 days", "Expired")
function getStockStatus(item) {
    const today = new Date();
    const parsedExpiry = new Date(item.expiryDate);

    if (!isNaN(parsedExpiry.getTime())) {
        const diffMs = parsedExpiry.getTime() - today.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays < 0) return 'Expired';
        if (diffDays <= 30) return 'Expiring in 30 days';
    }

    if (item.quantity <= item.minThreshold) return 'Low stock';
    return 'OK';
}

// Helper: build next PO number (reused by both PO routes)
async function generatePoNumber() {
    const count = await PurchaseOrder.countDocuments();
    const nextNumber = String(143 + count).padStart(4, '0');
    return `PO-2026-${nextNumber}`;
}

// Helper: format today's date consistently
function getTodayText() {
    return new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
}

// Helper: resolve a registered Supplier account to attach to a Purchase Order
async function findSupplierForPo({ supplierId, supplier, supplierEmail }) {
    if (supplierId) {
        if (!mongoose.isValidObjectId(supplierId)) {
            return { error: 'Invalid supplierId provided.' };
        }
        const byId = await User.findOne({ _id: supplierId, role: 'Supplier' })
            .select('_id name email companyName');
        if (!byId) {
            return { error: 'Selected supplier account was not found.' };
        }
        return {
            supplierId: byId._id,
            supplier: byId.companyName || byId.name,
            supplierEmail: byId.email
        };
    }

    const cleanEmail = String(supplierEmail || '').trim().toLowerCase();
    const cleanName = String(supplier || 'MediChem Supplies Ltd').trim();
    const allSuppliers = await User.find({ role: 'Supplier' })
        .select('_id name email companyName');

    for (let i = 0; i < allSuppliers.length; i++) {
        const candidate = allSuppliers[i];
        const candidateEmail = String(candidate.email || '').trim().toLowerCase();
        const candidateCompany = String(candidate.companyName || '').trim().toLowerCase();
        const candidateName = String(candidate.name || '').trim().toLowerCase();

        if (cleanEmail && candidateEmail === cleanEmail) {
            return {
                supplierId: candidate._id,
                supplier: candidate.companyName || candidate.name,
                supplierEmail: candidate.email
            };
        }
        if (cleanName && (candidateCompany === cleanName.toLowerCase() || candidateName === cleanName.toLowerCase())) {
            return {
                supplierId: candidate._id,
                supplier: candidate.companyName || candidate.name,
                supplierEmail: candidate.email
            };
        }
    }

    return {
        supplierId: null,
        supplier: cleanName,
        supplierEmail: cleanEmail
    };
}

// GET /api/inventory -> Fetch all reagents with computed alert statuses
router.get('/', async (req, res) => {
    try {
        const items = await Inventory.find().sort({ itemName: 1 });
        const enrichedItems = items.map((item) => {
            const plainItem = item.toObject();
            plainItem.status = getStockStatus(plainItem);
            return plainItem;
        });

        res.status(200).json({ success: true, data: enrichedItems });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Feature 01 (Module 1): Usage-Based Auto-Deduction
// POST /api/inventory/deduct
router.post('/deduct', async (req, res) => {
    try {
        const { itemName, amountUsed } = req.body;
        const usedQty = Number(amountUsed);

        if (!itemName || !usedQty || usedQty <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Valid itemName and positive amountUsed are required.'
            });
        }

        const existing = await Inventory.findOne({ itemName });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Item not found in inventory.'
            });
        }

        if (existing.quantity < usedQty) {
            return res.status(400).json({
                success: false,
                message: `Insufficient stock. Only ${existing.quantity} ${existing.unit} available.`
            });
        }

        // Track both remaining quantity AND total deducted for Module 3 cycle math
        const updatedItem = await Inventory.findOneAndUpdate(
            { itemName },
            {
                $inc: {
                    quantity: -usedQty,
                    totalDeducted: usedQty
                }
            },
            { returnDocument: 'after' }
        );

        res.status(200).json({
            success: true,
            message: 'Stock deducted successfully',
            updatedItem,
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
            { itemName },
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
            restockedItem,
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

// POST /api/inventory/purchase-orders -> Generate a new Pending Purchase Order
router.post('/purchase-orders', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const { supplierId, supplier, supplierEmail, items } = req.body || {};

        if (!items || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Select at least one reagent to generate a Purchase Order.'
            });
        }

        const supplierInfo = await findSupplierForPo({ supplierId, supplier, supplierEmail });
        if (supplierInfo.error) {
            return res.status(400).json({
                success: false,
                message: supplierInfo.error
            });
        }

        const poNumber = await generatePoNumber();
        const formattedItems = [];
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const orderedQty = Number(item.orderedQuantity) || 20;
            formattedItems.push({
                itemName: item.itemName,
                orderedQuantity: orderedQty,
                unit: item.unit || 'bottles',
                dispatchedQuantity: 0,
                receivedQuantity: 0,
                batchNo: item.batchNo || '',
                expiryDate: item.expiryDate || ''
            });
        }

        const newPO = await PurchaseOrder.create({
            poNumber,
            supplierId: supplierInfo.supplierId,
            supplier: supplierInfo.supplier,
            supplierEmail: supplierInfo.supplierEmail,
            orderedOn: getTodayText(),
            status: 'Pending',
            items: formattedItems
        });

        res.status(201).json({
            success: true,
            message: `Purchase Order ${poNumber} created and sent to ${supplierInfo.supplier}.`,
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
        const { items, invoiceNumber, invoiceFileName } = req.body || {};

        const po = await PurchaseOrder.findOne({ poNumber });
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

        if (po.status === 'Declined') {
            return res.status(409).json({
                success: false,
                message: `Purchase Order ${poNumber} was declined by the supplier and cannot be received.`
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Provide item verification details to confirm receipt.'
            });
        }

        const submittedByName = {};
        for (let i = 0; i < items.length; i++) {
            const line = items[i] || {};
            const nameKey = String(line.itemName || '').trim();
            if (nameKey) {
                submittedByName[nameKey] = line;
            }
        }

        const validationErrors = [];
        if (!invoiceNumber || !invoiceNumber.trim()) {
            validationErrors.push('Supplier invoice number is required.');
        }

        for (let i = 0; i < po.items.length; i++) {
            const poItem = po.items[i];
            const line = submittedByName[poItem.itemName];

            if (!line) {
                validationErrors.push(`${poItem.itemName}: Missing verification entry.`);
                continue;
            }

            const receivedQty = Number(line.receivedQuantity);
            const batchNo = String(line.batchNo || '').trim();
            const expiryDate = String(line.expiryDate || '').trim();

            if (isNaN(receivedQty) || receivedQty < 0) {
                validationErrors.push(`${poItem.itemName}: Received quantity cannot be negative.`);
            }
            if (receivedQty > poItem.orderedQuantity) {
                validationErrors.push(
                    `${poItem.itemName}: Received quantity (${receivedQty}) exceeds ordered quantity (${poItem.orderedQuantity}).`
                );
            }
            if (receivedQty > 0) {
                if (!expiryDate) {
                    validationErrors.push(`${poItem.itemName}: Expiry date is required.`);
                }
                if (!batchNo) {
                    validationErrors.push(`${poItem.itemName}: Batch number is required.`);
                }
            }
        }

        if (validationErrors.length > 0) {
            return res.status(400).json({
                success: false,
                message: `${validationErrors.length} problem(s) to fix before confirming receipt.`,
                errors: validationErrors
            });
        }

        // Update each existing PO line item in place (preserves supplier dispatchedQuantity)
        // and atomically increment Inventory stock
        for (let i = 0; i < po.items.length; i++) {
            const poItem = po.items[i];
            const line = submittedByName[poItem.itemName];
            const receivedQty = Number(line.receivedQuantity);
            const batchNo = String(line.batchNo || '').trim();
            const expiryDate = String(line.expiryDate || '').trim();

            poItem.receivedQuantity = receivedQty;
            if (batchNo) poItem.batchNo = batchNo;
            if (expiryDate) poItem.expiryDate = expiryDate;

            if (receivedQty > 0) {
                await Inventory.findOneAndUpdate(
                    { itemName: poItem.itemName },
                    {
                        $inc: { quantity: receivedQty },
                        $set: {
                            batchNo,
                            expiryDate,
                            totalDeducted: 0
                        }
                    }
                );
            }
        }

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

// =====================================================================
// Feature 03 (Module 3): Silent Theft & Anomaly Detection
// =====================================================================

// POST /api/inventory/restock-requests
// Looks like a normal restock request. Checks spill math silently in the background.
router.post('/restock-requests', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const { itemName, physicalRemaining, requestedQuantity, supplierId, supplier } = req.body || {};
        const reqQty = Number(requestedQuantity);

        if (!itemName || !String(itemName).trim()) {
            return res.status(400).json({ success: false, message: 'Reagent name is required.' });
        }

        // Check explicitly against empty/null so 0 is accepted as a valid count
        if (physicalRemaining === undefined || physicalRemaining === null || physicalRemaining === '') {
            return res.status(400).json({ success: false, message: 'Physical stock remaining is required.' });
        }

        const reportedPhysical = Number(physicalRemaining);
        if (isNaN(reportedPhysical) || reportedPhysical < 0) {
            return res.status(400).json({ success: false, message: 'Physical stock remaining cannot be negative.' });
        }

        if (isNaN(reqQty) || reqQty <= 0) {
            return res.status(400).json({ success: false, message: 'Requested quantity must be greater than 0.' });
        }

        const item = await Inventory.findOne({ itemName: String(itemName).trim() });
        if (!item) {
            return res.status(404).json({ success: false, message: 'Reagent not found in inventory.' });
        }

        const supplierInfo = await findSupplierForPo({
            supplierId,
            supplier: supplier || 'MediChem Supplies Ltd'
        });
        if (supplierInfo.error) {
            return res.status(400).json({ success: false, message: supplierInfo.error });
        }

        // 1. Always create the Pending PO normally so the technician sees standard workflow
        const poNumber = await generatePoNumber();
        const newPO = await PurchaseOrder.create({
            poNumber,
            supplierId: supplierInfo.supplierId,
            supplier: supplierInfo.supplier,
            supplierEmail: supplierInfo.supplierEmail,
            orderedOn: getTodayText(),
            status: 'Pending',
            items: [
                {
                    itemName: item.itemName,
                    orderedQuantity: reqQty,
                    unit: item.unit,
                    dispatchedQuantity: 0,
                    receivedQuantity: 0,
                    batchNo: item.batchNo,
                    expiryDate: item.expiryDate
                }
            ]
        });

        // 2. Run discrepancy math silently (no alerts sent to requester or global Socket.io)
        const expectedStock = item.quantity;
        const deductedSoFar = item.totalDeducted || 0;
        const cycleBaseline = Math.max(expectedStock + deductedSoFar, 1);
        const tolerance = item.spillTolerancePercent !== undefined ? item.spillTolerancePercent : 5;

        const missingAmount = Math.max(expectedStock - reportedPhysical, 0);
        const missingPercent = Number(((missingAmount / cycleBaseline) * 100).toFixed(2));
        const isEarlyRestock = expectedStock > item.minThreshold;

        if (missingPercent > tolerance) {
            const severity = isEarlyRestock || missingPercent >= tolerance * 2 ? 'High' : 'Medium';
            const reasonParts = [
                `Expected ${expectedStock} ${item.unit}, reported ${reportedPhysical} ${item.unit}.`,
                `Missing ${missingAmount} ${item.unit} (${missingPercent}% of ${cycleBaseline}-unit cycle, tolerance ${tolerance}%).`
            ];
            if (isEarlyRestock) {
                reasonParts.push(`Early restock flagged: on-hand (${expectedStock}) is above minimum (${item.minThreshold}).`);
            }

            await AnomalyAlert.create({
                itemName: item.itemName,
                batchNo: item.batchNo,
                requestedBy: req.user.name,
                requestedByRole: req.user.role,
                expectedStock,
                reportedPhysicalStock: reportedPhysical,
                missingAmount,
                cycleBaseline,
                missingPercent,
                spillTolerancePercent: tolerance,
                unit: item.unit,
                isEarlyRestock,
                severity,
                status: 'Open',
                reason: reasonParts.join(' '),
                linkedPoNumber: poNumber
            });
        }

        // 3. Return identical neutral response regardless of whether an alert fired
        res.status(201).json({
            success: true,
            message: `Restock request submitted. Purchase Order ${poNumber} queued for manager review.`,
            data: newPO
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/inventory/anomalies -> Owner-only silent audit alerts + KPI summary
router.get('/anomalies', verifyToken, requireRole('Owner'), async (req, res) => {
    try {
        const filter = {};
        if (req.query.status && req.query.status !== 'All') {
            filter.status = req.query.status;
        }

        const [alerts, allAlerts] = await Promise.all([
            AnomalyAlert.find(filter).sort({ createdAt: -1 }),
            AnomalyAlert.find().select('status severity')
        ]);

        const summary = {
            total: allAlerts.length,
            open: 0,
            investigating: 0,
            resolved: 0,
            dismissed: 0,
            highSeverityOpen: 0
        };

        for (let i = 0; i < allAlerts.length; i++) {
            const a = allAlerts[i];
            if (a.status === 'Open') {
                summary.open++;
                if (a.severity === 'High') summary.highSeverityOpen++;
            } else if (a.status === 'Investigating') {
                summary.investigating++;
            } else if (a.status === 'Resolved') {
                summary.resolved++;
            } else if (a.status === 'Dismissed') {
                summary.dismissed++;
            }
        }

        res.status(200).json({ success: true, summary, data: alerts });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// PATCH /api/inventory/anomalies/:id -> Owner-only status/note update
router.patch('/anomalies/:id', verifyToken, requireRole('Owner'), async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'Invalid alert ID.' });
        }

        const alert = await AnomalyAlert.findById(id);
        if (!alert) {
            return res.status(404).json({ success: false, message: 'Anomaly alert not found.' });
        }

        const { status, ownerNote } = req.body || {};
        const allowedStatuses = ['Open', 'Investigating', 'Resolved', 'Dismissed'];

        if (status !== undefined) {
            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(', ')}.`
                });
            }
            alert.status = status;
        }

        if (ownerNote !== undefined) {
            alert.ownerNote = String(ownerNote).trim();
        }

        alert.reviewedBy = req.user.name;
        alert.reviewedAt = new Date();
        await alert.save();

        res.status(200).json({
            success: true,
            message: `Alert marked as ${alert.status}.`,
            data: alert
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// =====================================================================
// Feature 04 (Module 3): Expiry & PO Automation (PDF + Ethereal Email)
// =====================================================================

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/inventory/purchase-orders/:poNumber/pdf -> Download PO as PDF (lab staff)
router.get('/purchase-orders/:poNumber/pdf', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({
                success: false,
                message: `Purchase Order ${req.params.poNumber} not found.`
            });
        }

        const pdfBuffer = await generatePurchaseOrderPdf(po);
        const safeFilename = `${String(po.poNumber).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
        res.setHeader('Content-Length', pdfBuffer.length);
        res.send(pdfBuffer);
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/inventory/purchase-orders/:poNumber/send-email -> Email PDF PO via Ethereal
router.post('/purchase-orders/:poNumber/send-email', verifyToken, requireRole('Manager', 'Owner'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({
                success: false,
                message: `Purchase Order ${req.params.poNumber} not found.`
            });
        }

        const targetEmail = String(
            req.body?.recipientEmail || po.supplierEmail || 'supplier-demo@medichem.example'
        ).trim();

        if (!SIMPLE_EMAIL_REGEX.test(targetEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid supplier email address.'
            });
        }

        const result = await sendPurchaseOrderEmail(po, targetEmail);

        po.supplierEmail = result.sentTo;
        po.emailedTo = result.sentTo;
        po.emailedAt = new Date();
        po.emailMessageId = result.messageId;
        po.emailPreviewUrl = result.previewUrl;
        await po.save();

        res.status(200).json({
            success: true,
            message: `Purchase Order ${po.poNumber} emailed to ${result.sentTo}.`,
            previewUrl: result.previewUrl,
            sentTo: result.sentTo,
            data: po
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/inventory/expiry-summary -> Check expiring & low-stock items (no email sent)
router.get('/expiry-summary', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const { expiringItems, lowStockItems } = await scanInventoryAlerts();
        res.status(200).json({
            success: true,
            expiringCount: expiringItems.length,
            lowStockCount: lowStockItems.length,
            expiringItems,
            lowStockItems
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/inventory/expiry-alerts/send -> Manual trigger for the 6 AM scan + email
router.post('/expiry-alerts/send', verifyToken, requireRole('Manager', 'Owner'), async (req, res) => {
    try {
        const targetEmail = String(req.body?.recipientEmail || 'owner@primelab.local').trim();
        if (!SIMPLE_EMAIL_REGEX.test(targetEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid recipient email address.'
            });
        }

        const { expiringItems, lowStockItems } = await scanInventoryAlerts();
        if (expiringItems.length === 0 && lowStockItems.length === 0) {
            return res.status(200).json({
                success: true,
                sent: false,
                message: 'All reagents look healthy — no alert email needed.',
                expiringItems,
                lowStockItems
            });
        }

        const result = await sendExpiryAlertEmail(expiringItems, lowStockItems, targetEmail);
        res.status(200).json({
            success: true,
            sent: true,
            message: `Alert email sent to ${result.sentTo} (${expiringItems.length} expiring, ${lowStockItems.length} low-stock).`,
            previewUrl: result.previewUrl,
            sentTo: result.sentTo,
            expiringItems,
            lowStockItems
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/inventory/seed-demo -> Seed Figma reagents, Purchase Orders & reset alerts
router.post('/seed-demo', async (req, res) => {
    try {
        await Inventory.deleteMany({});
        await PurchaseOrder.deleteMany({});
        await AnomalyAlert.deleteMany({});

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
                expiryDate: '14 Mar 2027',
                totalDeducted: 45,
                spillTolerancePercent: 5
            },
            {
                itemName: 'Urine test strips',
                batchNo: 'US-1190',
                quantity: 2,
                minThreshold: 10,
                unit: 'boxes',
                expiryDate: expiringSoonText,
                totalDeducted: 38,
                spillTolerancePercent: 5
            },
            {
                itemName: 'CBC diluent',
                batchNo: 'CD-19806',
                quantity: 5,
                minThreshold: 20,
                unit: 'bottles',
                expiryDate: '02 Feb 2027',
                totalDeducted: 55,
                spillTolerancePercent: 5
            },
            {
                itemName: 'HbA1c reagent kit',
                batchNo: 'HB-5101',
                quantity: 14,
                minThreshold: 6,
                unit: 'kits',
                expiryDate: '20 Jan 2027',
                totalDeducted: 6,
                spillTolerancePercent: 5
            }
        ]);

        const mediChemInfo = await findSupplierForPo({
            supplier: 'MediChem Supplies Ltd',
            supplierEmail: 'supplier@medichem.com'
        });
        const bioDiagInfo = await findSupplierForPo({
            supplier: 'BioDiagnostics Corp',
            supplierEmail: 'supplier@biodiagnostics.com'
        });

        await PurchaseOrder.create([
            {
                poNumber: 'PO-2026-0142',
                supplierId: mediChemInfo.supplierId,
                supplier: mediChemInfo.supplier,
                supplierEmail: mediChemInfo.supplierEmail,
                orderedOn: '18 Oct 2026',
                status: 'Pending',
                items: [
                    {
                        itemName: 'Glucose reagent (GOD-PAP)',
                        orderedQuantity: 24,
                        unit: 'bottles',
                        dispatchedQuantity: 0,
                        receivedQuantity: 0,
                        batchNo: 'GL-88213',
                        expiryDate: '14 Mar 2027'
                    },
                    {
                        itemName: 'CBC diluent',
                        orderedQuantity: 48,
                        unit: 'bottles',
                        dispatchedQuantity: 0,
                        receivedQuantity: 0,
                        batchNo: 'CD-20417',
                        expiryDate: '02 Aug 2027'
                    },
                    {
                        itemName: 'HbA1c reagent kit',
                        orderedQuantity: 10,
                        unit: 'kits',
                        dispatchedQuantity: 0,
                        receivedQuantity: 0,
                        batchNo: 'HB-5530',
                        expiryDate: '15 Sep 2027'
                    }
                ]
            },
            {
                poNumber: 'PO-2026-0141',
                supplierId: bioDiagInfo.supplierId,
                supplier: bioDiagInfo.supplier,
                supplierEmail: bioDiagInfo.supplierEmail,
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
                        dispatchedQuantity: 15,
                        receivedQuantity: 15,
                        batchNo: 'US-1190',
                        expiryDate: expiringSoonText
                    }
                ]
            }
        ]);

        res.status(200).json({
            success: true,
            message: 'Inventory reagents, Purchase Orders, and audit baseline seeded!'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;