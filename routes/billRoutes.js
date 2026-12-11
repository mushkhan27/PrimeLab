const express = require('express');
const router = express.Router();
const billController = require('../controllers/billController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

// Who can do what:
//  - staff (Technician, Manager, Owner) can make bills, add a code to a bill and mark it paid
//  - only Manager and Owner can manage discount codes and cancel a bill
//  - Patients cannot use billing
// The login check is added on each route (not on the whole router), because
// this router is mounted on "/api" together with other modules.
const staff = [verifyToken, requireRole('Technician', 'Manager', 'Owner')];
const managers = [verifyToken, requireRole('Manager', 'Owner')];

// Discount codes (the "seed" route must stay above the ":discountId" route)
router.post('/discounts/seed', ...managers, billController.seedDiscounts);
router.get('/discounts', ...staff, billController.getDiscounts);
router.post('/discounts', ...managers, billController.createDiscount);
router.put('/discounts/:discountId', ...managers, billController.updateDiscount);

// Bills (the "unbilled" route must stay above the ":billId" routes)
router.get('/bills/unbilled', ...staff, billController.getUnbilledPatients);
router.post('/bills', ...staff, billController.createBill);
router.get('/bills', ...staff, billController.getBills);
router.get('/bills/:billId', ...staff, billController.getBill);
router.put('/bills/:billId/discount', ...staff, billController.applyDiscount);
router.delete('/bills/:billId/discount', ...staff, billController.removeDiscount);
router.put('/bills/:billId/pay', ...staff, billController.payBill);
router.put('/bills/:billId/cancel', ...managers, billController.cancelBill);

module.exports = router;
