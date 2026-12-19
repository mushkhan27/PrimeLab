const express = require('express');
const router = express.Router();

const homeCollectionController = require('../controllers/homeCollectionController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

const staffOnly = requireRole('Technician', 'Manager', 'Owner');

router.get('/config', verifyToken, homeCollectionController.getHomeCollectionConfig);
router.get('/collectors', verifyToken, staffOnly, homeCollectionController.getCollectors);
router.get('/bookings', verifyToken, homeCollectionController.getBookings);
router.post('/bookings', verifyToken, homeCollectionController.createBooking);
router.put(
    '/bookings/:id/confirm',
    verifyToken,
    staffOnly,
    homeCollectionController.confirmBooking
);
router.put(
    '/bookings/:id/decline',
    verifyToken,
    staffOnly,
    homeCollectionController.declineBooking
);
router.put(
    '/bookings/:id/assign',
    verifyToken,
    staffOnly,
    homeCollectionController.assignCollector
);
router.put('/bookings/:id/status', verifyToken, homeCollectionController.updateBookingStatus);
router.post(
    '/bookings/:id/route',
    verifyToken,
    staffOnly,
    homeCollectionController.calculateBookingRoute
);
router.post(
    '/bookings/:id/enquiry',
    verifyToken,
    homeCollectionController.createOrGetBookingEnquiry
);

module.exports = router;
