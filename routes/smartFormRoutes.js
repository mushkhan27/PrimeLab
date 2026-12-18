const express = require('express');
const router = express.Router();

const smartFormController = require('../controllers/smartFormController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

const staffOnly = requireRole('Technician', 'Manager', 'Owner');
const adminOnly = requireRole('Manager', 'Owner');

// Safe calculation registry metadata
router.get('/calculations', verifyToken, smartFormController.getSupportedCalculations);

// MongoDB-driven Test Template endpoints (schemas alias kept for compatibility)
router.get('/templates', verifyToken, smartFormController.getTestTemplates);
router.get('/schemas', verifyToken, smartFormController.getTestTemplates);
router.get('/templates/:idOrCode', verifyToken, smartFormController.getTestTemplateByIdOrCode);
router.post('/templates', verifyToken, adminOnly, smartFormController.createTestTemplate);
router.put('/templates/:idOrCode', verifyToken, adminOnly, smartFormController.updateTestTemplate);
router.patch(
    '/templates/:idOrCode/status',
    verifyToken,
    adminOnly,
    smartFormController.toggleTestTemplateStatus
);
router.delete('/templates/:idOrCode', verifyToken, adminOnly, smartFormController.deleteTestTemplate);

// Smart Input Form drafts and submitted reports
router.get('/reports', verifyToken, smartFormController.getLabReports);
router.get('/reports/by-sample/:sampleId', verifyToken, smartFormController.getLabReportBySampleId);
router.get('/reports/:reportId', verifyToken, smartFormController.getLabReportById);
router.post('/reports', verifyToken, staffOnly, smartFormController.saveOrSubmitLabReport);
router.put('/reports/:reportId', verifyToken, staffOnly, smartFormController.updateLabReport);
router.delete('/reports/:reportId', verifyToken, staffOnly, smartFormController.deleteDraftReport);

module.exports = router;
