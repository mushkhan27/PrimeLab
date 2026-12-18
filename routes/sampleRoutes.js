const express = require('express');
const router = express.Router();

const sampleController = require('../controllers/sampleController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

const staffOnly = requireRole('Technician', 'Manager', 'Owner');

// Create a new sample (staff only; Sample ID is auto-generated on server)
router.post('/', verifyToken, staffOnly, sampleController.createSample);

// Get samples (authenticated; patients scoped to their own patientId)
router.get('/', verifyToken, sampleController.getAllSamples);

// Update sample status (staff only)
router.put('/:sampleId/status', verifyToken, staffOnly, sampleController.updateSampleStatus);

module.exports = router;