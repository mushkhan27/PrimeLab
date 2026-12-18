const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');
const { rateLimit } = require('../utils/rateLimit');

// Module 3 - online payment (Stripe cards, or SSLCommerz), QR pay link and refunds.
//
// Who can do what:
//  - staff (Technician, Manager, Owner) can start a payment, make a QR link and check a payment
//  - only Manager and Owner can refund, approve or reject a held payment
//  - the pay link page and the messages from the gateway are PUBLIC (a patient or the gateway cannot log in)
//
// As in billRoutes.js, the login check is added on each route and not on the whole router,
// because this router is mounted on "/api" together with other modules.
const staff = [verifyToken, requireRole('Technician', 'Manager', 'Owner')];
const managers = [verifyToken, requireRole('Manager', 'Owner')];

// SSLCommerz sends its messages as an HTML form, so these routes need the form reader.
// Stripe brings the patient back with a plain link (GET), so the same routes also answer GET.
const readForm = express.urlencoded({ extended: true });

// The public pay page: at most 40 requests in 10 minutes from one IP address.
const slowDown = rateLimit({ windowMinutes: 10, max: 40, message: 'Too many tries. Please wait a few minutes.' });

// Staff
router.post('/payments/init', ...staff, paymentController.initPayment);
router.post('/payments/paylink', ...staff, paymentController.createPayLink);
router.get('/payments/bill/:billId', ...staff, paymentController.getBillPayments);
router.post('/payments/:tranId/check', ...staff, paymentController.checkPayment);

// Managers ("attention" must stay above the ":tranId" routes)
router.get('/payments/attention', ...managers, paymentController.getAttention);
router.post('/payments/:tranId/approve', ...managers, paymentController.approveHeld);
router.post('/payments/:tranId/reject', ...managers, paymentController.rejectHeld);
router.post('/payments/:tranId/refund', ...managers, paymentController.refundMismatch);
router.post('/bills/:billId/refund', ...managers, paymentController.refundBill);
router.post('/bills/:billId/refunds/:refundId/check', ...managers, paymentController.checkBillRefund);

// Public: what the gateway sends us (the gateway ALWAYS gets asked again before a bill is marked paid)
router.post('/payments/success', readForm, paymentController.handleSuccess);
router.post('/payments/fail', readForm, paymentController.handleFail);
router.post('/payments/cancel', readForm, paymentController.handleCancel);
router.post('/payments/ipn', readForm, paymentController.handleIpn);
router.get('/payments/success', paymentController.handleSuccess);
router.get('/payments/fail', paymentController.handleFail);
router.get('/payments/cancel', paymentController.handleCancel);

// Public: the QR pay link page
router.get('/pay/:token', slowDown, paymentController.getPayLink);
router.post('/pay/:token/start', slowDown, paymentController.startPayLink);

module.exports = router;
