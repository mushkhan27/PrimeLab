const express = require('express');
const router = express.Router();
const commissionController = require('../controllers/commissionController');

// Doctors (the "seed" route must stay above the ":doctorId" routes)
router.post('/doctors/seed', commissionController.seedDoctors);
router.post('/doctors', commissionController.addDoctor);
router.get('/doctors', commissionController.getDoctors);
router.get('/doctors/:doctorId', commissionController.getDoctor);
router.put('/doctors/:doctorId', commissionController.updateDoctor);
router.get('/doctors/:doctorId/ledger', commissionController.getDoctorLedger);

// Commissions
router.post('/commissions/log', commissionController.logCommission);
router.post('/commissions/sync', commissionController.syncCompletedSamples);
router.get('/commissions', commissionController.getCommissions);
router.put('/commissions/:entryId/pay', commissionController.payCommission);

module.exports = router;
