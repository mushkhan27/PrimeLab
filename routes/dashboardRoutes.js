const express = require('express');
const router = express.Router();
const dashboardController = require('../controllers/dashboardController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

// Module 3 - Revenue dashboard and Security dashboard. Managers and owners only.
// The login check is on each route (not on the whole router), because this router is
// mounted on "/api" together with other modules.
const managers = [verifyToken, requireRole('Manager', 'Owner')];

router.get('/dashboard/revenue', ...managers, dashboardController.getRevenue);
router.get('/dashboard/security', ...managers, dashboardController.getSecurityOverview);

// "verify" must stay above any ":id" style route
router.get('/audit/verify', ...managers, dashboardController.verifyAudit);
router.get('/audit', ...managers, dashboardController.getAudit);

router.get('/alerts', ...managers, dashboardController.getAlerts);
router.put('/alerts/:alertId/review', ...managers, dashboardController.reviewAlert);

module.exports = router;
