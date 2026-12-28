const express = require('express');
const router = express.Router();
const User = require('../models/User');
const PurchaseOrder = require('../models/PurchaseOrder');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');
const { generatePurchaseOrderPdf } = require('../utils/poMailer');

const VALID_PO_STATUSES = ['Pending', 'Confirmed', 'Dispatched', 'Declined', 'Received'];

// Helper: verify the logged-in supplier owns this Purchase Order
function isOrderOwnedBySupplier(po, user) {
    if (!po || !user) {
        return false;
    }

    if (po.supplierId) {
        return String(po.supplierId) === String(user.id);
    }

    // Legacy fallback for older POs created before supplierId was linked
    if (po.supplierEmail && user.email) {
        return po.supplierEmail.toLowerCase().trim() === user.email.toLowerCase().trim();
    }

    return false;
}

// Helper: MongoDB filter matching only orders assigned to this supplier
function buildSupplierOrderFilter(user) {
    const orConditions = [{ supplierId: user.id }];
    const normalizedEmail = String(user.email || '').toLowerCase().trim();

    if (normalizedEmail) {
        orConditions.push({
            supplierId: null,
            supplierEmail: normalizedEmail
        });
    }

    return { $or: orConditions };
}

// GET /api/supplier/list -> Registered suppliers for Management PO dropdown
router.get('/list', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const suppliers = await User.find({ role: 'Supplier' })
            .select('_id name email companyName contactPhone companyAddress badgeOrPatientId')
            .sort({ companyName: 1, name: 1 });

        res.status(200).json({
            success: true,
            data: suppliers
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/supplier/profile -> Logged-in supplier's profile
router.get('/profile', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const supplier = await User.findById(req.user.id).select('-password');
        if (!supplier) {
            return res.status(404).json({ success: false, message: 'Supplier account not found.' });
        }

        res.status(200).json({
            success: true,
            data: supplier
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// PUT /api/supplier/profile -> Update supplier contact/company profile (never role/email/password)
router.put('/profile', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const body = req.body || {};
        const name = body.name !== undefined ? String(body.name).trim() : undefined;
        const companyName = body.companyName !== undefined ? String(body.companyName).trim() : undefined;
        const contactPhone = body.contactPhone !== undefined ? String(body.contactPhone).trim() : undefined;
        const companyAddress = body.companyAddress !== undefined ? String(body.companyAddress).trim() : undefined;

        if (name !== undefined && !name) {
            return res.status(400).json({ success: false, message: 'Representative name cannot be empty.' });
        }

        if (companyName !== undefined && !companyName) {
            return res.status(400).json({ success: false, message: 'Company name cannot be empty.' });
        }

        const updateFields = {};
        if (name !== undefined) updateFields.name = name;
        if (companyName !== undefined) updateFields.companyName = companyName;
        if (contactPhone !== undefined) updateFields.contactPhone = contactPhone;
        if (companyAddress !== undefined) updateFields.companyAddress = companyAddress;

        const updatedSupplier = await User.findByIdAndUpdate(
            req.user.id,
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        ).select('-password');

        if (!updatedSupplier) {
            return res.status(404).json({ success: false, message: 'Supplier account not found.' });
        }

        res.status(200).json({
            success: true,
            message: 'Supplier profile updated.',
            data: updatedSupplier
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/supplier/orders -> Supplier's incoming & past orders + KPI counts
router.get('/orders', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const baseFilter = buildSupplierOrderFilter(req.user);
        const requestedStatus = req.query.status ? String(req.query.status).trim() : '';

        if (requestedStatus && requestedStatus !== 'All') {
            let statusIsValid = false;
            for (let i = 0; i < VALID_PO_STATUSES.length; i++) {
                if (VALID_PO_STATUSES[i] === requestedStatus) {
                    statusIsValid = true;
                    break;
                }
            }
            if (!statusIsValid) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status filter. Allowed: All, ${VALID_PO_STATUSES.join(', ')}.`
                });
            }
        }

        const orderQuery = { ...baseFilter };
        if (requestedStatus && requestedStatus !== 'All') {
            orderQuery.status = requestedStatus;
        }

        const [orders, allSupplierStatuses] = await Promise.all([
            PurchaseOrder.find(orderQuery).sort({ createdAt: -1 }),
            PurchaseOrder.find(baseFilter).select('status')
        ]);

        const summary = {
            total: allSupplierStatuses.length,
            pending: 0,
            confirmed: 0,
            dispatched: 0,
            declined: 0,
            received: 0
        };

        for (let i = 0; i < allSupplierStatuses.length; i++) {
            const st = allSupplierStatuses[i].status;
            if (st === 'Pending') summary.pending++;
            else if (st === 'Confirmed') summary.confirmed++;
            else if (st === 'Dispatched') summary.dispatched++;
            else if (st === 'Declined') summary.declined++;
            else if (st === 'Received') summary.received++;
        }

        res.status(200).json({
            success: true,
            summary,
            data: orders
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/supplier/orders/:poNumber -> Single order detail (ownership checked)
router.get('/orders/:poNumber', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({ success: false, message: `Purchase Order ${req.params.poNumber} not found.` });
        }

        if (!isOrderOwnedBySupplier(po, req.user)) {
            return res.status(403).json({ success: false, message: 'Access denied to this Purchase Order.' });
        }

        res.status(200).json({ success: true, data: po });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/supplier/orders/:poNumber/pdf -> Download PO PDF (ownership checked)
router.get('/orders/:poNumber/pdf', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({ success: false, message: `Purchase Order ${req.params.poNumber} not found.` });
        }

        if (!isOrderOwnedBySupplier(po, req.user)) {
            return res.status(403).json({ success: false, message: 'Access denied to this Purchase Order.' });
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

// PATCH /api/supplier/orders/:poNumber/confirm -> Pending -> Confirmed
router.patch('/orders/:poNumber/confirm', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({ success: false, message: `Purchase Order ${req.params.poNumber} not found.` });
        }

        if (!isOrderOwnedBySupplier(po, req.user)) {
            return res.status(403).json({ success: false, message: 'Access denied to this Purchase Order.' });
        }

        if (po.status !== 'Pending') {
            return res.status(409).json({
                success: false,
                message: `Only Pending orders can be confirmed (current status: ${po.status}).`
            });
        }

        const body = req.body || {};
        const expectedDeliveryDate = String(body.expectedDeliveryDate || '').trim();
        const supplierNote = String(body.supplierNote || '').trim();

        if (!expectedDeliveryDate) {
            return res.status(400).json({
                success: false,
                message: 'Expected delivery date is required to confirm the order.'
            });
        }

        po.status = 'Confirmed';
        po.expectedDeliveryDate = expectedDeliveryDate;
        po.supplierNote = supplierNote;
        po.confirmedAt = new Date();
        if (!po.supplierId) {
            po.supplierId = req.user.id;
        }
        await po.save();

        res.status(200).json({
            success: true,
            message: `Purchase Order ${po.poNumber} confirmed. Ready to dispatch items.`,
            data: po
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// PATCH /api/supplier/orders/:poNumber/dispatch -> Confirmed -> Dispatched (send items back with batch/expiry)
router.patch('/orders/:poNumber/dispatch', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({ success: false, message: `Purchase Order ${req.params.poNumber} not found.` });
        }

        if (!isOrderOwnedBySupplier(po, req.user)) {
            return res.status(403).json({ success: false, message: 'Access denied to this Purchase Order.' });
        }

        if (po.status !== 'Confirmed') {
            return res.status(409).json({
                success: false,
                message: `Order must be Confirmed before dispatching items (current status: ${po.status}).`
            });
        }

        const body = req.body || {};
        const submittedItems = Array.isArray(body.items) ? body.items : [];
        const supplierInvoiceNumber = String(body.supplierInvoiceNumber || '').trim();
        const supplierNote = body.supplierNote !== undefined ? String(body.supplierNote).trim() : po.supplierNote;

        if (submittedItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Provide item dispatch details (quantity, batch number, and expiry date).'
            });
        }

        // Index submitted items by exact itemName
        const submittedByName = {};
        for (let i = 0; i < submittedItems.length; i++) {
            const entry = submittedItems[i] || {};
            const nameKey = String(entry.itemName || '').trim();
            if (!nameKey) {
                return res.status(400).json({ success: false, message: `Item #${i + 1} is missing itemName.` });
            }
            submittedByName[nameKey] = entry;
        }

        const validationErrors = [];
        let totalDispatchedUnits = 0;

        for (let i = 0; i < po.items.length; i++) {
            const poItem = po.items[i];
            const entry = submittedByName[poItem.itemName];

            if (!entry) {
                validationErrors.push(`${poItem.itemName}: Dispatch details are required (use 0 if unavailable).`);
                continue;
            }

            const qty = Number(entry.dispatchedQuantity);
            const batchNo = String(entry.batchNo || '').trim();
            const expiryDate = String(entry.expiryDate || '').trim();

            if (!Number.isFinite(qty) || qty < 0) {
                validationErrors.push(`${poItem.itemName}: Dispatched quantity cannot be negative.`);
                continue;
            }
            if (qty > poItem.orderedQuantity) {
                validationErrors.push(
                    `${poItem.itemName}: Dispatched quantity (${qty}) exceeds ordered quantity (${poItem.orderedQuantity}).`
                );
                continue;
            }
            if (qty > 0) {
                if (!batchNo) {
                    validationErrors.push(`${poItem.itemName}: Batch number is required when dispatching.`);
                }
                if (!expiryDate) {
                    validationErrors.push(`${poItem.itemName}: Expiry date is required when dispatching.`);
                }
                totalDispatchedUnits += qty;
            }
        }

        if (totalDispatchedUnits === 0 && validationErrors.length === 0) {
            validationErrors.push('At least one item must have a dispatched quantity greater than 0. Decline the order instead if out of stock.');
        }

        if (validationErrors.length > 0) {
            return res.status(400).json({
                success: false,
                message: `${validationErrors.length} problem(s) found in dispatch details.`,
                errors: validationErrors
            });
        }

        // Apply validated dispatch details to each PO line item
        for (let i = 0; i < po.items.length; i++) {
            const poItem = po.items[i];
            const entry = submittedByName[poItem.itemName];
            const qty = Number(entry.dispatchedQuantity);

            poItem.dispatchedQuantity = qty;
            poItem.batchNo = qty > 0 ? String(entry.batchNo).trim() : '';
            poItem.expiryDate = qty > 0 ? String(entry.expiryDate).trim() : '';
        }

        po.status = 'Dispatched';
        po.supplierInvoiceNumber = supplierInvoiceNumber;
        po.supplierNote = supplierNote;
        po.dispatchedAt = new Date();
        if (body.expectedDeliveryDate !== undefined && String(body.expectedDeliveryDate).trim()) {
            po.expectedDeliveryDate = String(body.expectedDeliveryDate).trim();
        }
        await po.save();

        res.status(200).json({
            success: true,
            message: `Purchase Order ${po.poNumber} dispatched back to PrimeLab for manager verification.`,
            data: po
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// PATCH /api/supplier/orders/:poNumber/decline -> Pending -> Declined
router.patch('/orders/:poNumber/decline', verifyToken, requireRole('Supplier'), async (req, res) => {
    try {
        const po = await PurchaseOrder.findOne({ poNumber: req.params.poNumber });
        if (!po) {
            return res.status(404).json({ success: false, message: `Purchase Order ${req.params.poNumber} not found.` });
        }

        if (!isOrderOwnedBySupplier(po, req.user)) {
            return res.status(403).json({ success: false, message: 'Access denied to this Purchase Order.' });
        }

        if (po.status !== 'Pending') {
            return res.status(409).json({
                success: false,
                message: `Only Pending orders can be declined (current status: ${po.status}).`
            });
        }

        const reason = String((req.body && req.body.declineReason) || '').trim();
        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'A short reason is required to decline an order.'
            });
        }

        po.status = 'Declined';
        po.declineReason = reason;
        po.declinedAt = new Date();
        if (!po.supplierId) {
            po.supplierId = req.user.id;
        }
        await po.save();

        res.status(200).json({
            success: true,
            message: `Purchase Order ${po.poNumber} declined.`,
            data: po
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;