const express = require('express');
const router = express.Router();

const smartFormController = require('../controllers/smartFormController');

// Dynamic test form schema definitions
router.get('/schemas', smartFormController.getTestSchemas);

// Smart Input Form drafts and submitted reports
router.get('/reports', smartFormController.getLabReports);
router.get('/reports/by-sample/:sampleId', smartFormController.getLabReportBySampleId);
router.get('/reports/:reportId', smartFormController.getLabReportById);
router.post('/reports', smartFormController.saveOrSubmitLabReport);
router.put('/reports/:reportId', smartFormController.updateLabReport);
router.delete('/reports/:reportId', smartFormController.deleteDraftReport);

module.exports = router;
