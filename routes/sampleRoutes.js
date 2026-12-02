const express = require('express');
const router = express.Router();

const sampleController = require('../controllers/sampleController');

// Create a new sample
router.post('/', sampleController.createSample);

// Get all samples
router.get('/', sampleController.getAllSamples);

// Update sample status
router.put('/:sampleId/status', sampleController.updateSampleStatus);

module.exports = router;