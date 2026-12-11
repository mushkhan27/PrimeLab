const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const MedicalReport = require('../models/MedicalReport');

const REPORT_SECRET = process.env.JWT_SECRET || 'primelab_qr_seal_2026';

// Helper: Generate SHA-256 anti-forgery signature for a report
function buildVerificationHash(reportId, patientId, testType, resultValue) {
    const payload = `${reportId}|${patientId}|${testType}|${Number(resultValue)}|${REPORT_SECRET}`;
    return crypto.createHash('sha256').update(payload).digest('hex');
}

// Helper: Determine clinical reference range & Normal/High/Low flag
function evaluateTestResult(testType, value) {
    const num = Number(value);

    if (testType === 'Cholesterol') {
        return {
            unit: 'mg/dL',
            referenceRange: 'Under 200 mg/dL',
            flag: num >= 200 ? 'High' : 'Normal'
        };
    }
    if (testType === 'Blood Sugar (Fasting)') {
        let flag = 'Normal';
        if (num > 100) flag = 'High';
        if (num < 70) flag = 'Low';
        return {
            unit: 'mg/dL',
            referenceRange: '70 - 100 mg/dL',
            flag
        };
    }
    if (testType === 'Hemoglobin') {
        let flag = 'Normal';
        if (num > 16.6) flag = 'High';
        if (num < 13.2) flag = 'Low';
        return {
            unit: 'g/dL',
            referenceRange: '13.2 - 16.6 g/dL',
            flag
        };
    }
    if (testType === 'HbA1c') {
        return {
            unit: '%',
            referenceRange: '4.0% - 5.6%',
            flag: num > 5.6 ? 'High' : 'Normal'
        };
    }

    return {
        unit: 'units',
        referenceRange: 'Standard Clinical Range',
        flag: 'Normal'
    };
}

// GET /api/reports -> List all issued medical reports
router.get('/', async (req, res) => {
    try {
        const reports = await MedicalReport.find().sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: reports });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/reports -> Issue a new verified medical report with QR signature
router.post('/', async (req, res) => {
    try {
        const { sampleId, patientId, patientName, testType, resultValue, issuedBy } = req.body;

        if (!patientId || !patientName || !testType || resultValue === undefined || resultValue === '') {
            return res.status(400).json({
                success: false,
                message: 'Patient ID, patient name, test type, and result value are required.'
            });
        }

        const randomDigits = Math.floor(1000 + Math.random() * 9000);
        const reportId = `RPT-2026-${randomDigits}`;
        const meta = evaluateTestResult(testType, resultValue);
        const verificationHash = buildVerificationHash(reportId, patientId.trim(), testType, resultValue);

        const report = await MedicalReport.create({
            reportId,
            sampleId: sampleId ? sampleId.trim() : '',
            patientId: patientId.trim(),
            patientName: patientName.trim(),
            testType,
            resultValue: Number(resultValue),
            unit: meta.unit,
            referenceRange: meta.referenceRange,
            flag: meta.flag,
            issuedBy: issuedBy || 'Dr. Nusrat (Chief Pathologist)',
            verificationHash
        });

        res.status(201).json({
            success: true,
            message: `Verified report ${reportId} issued with QR security seal.`,
            data: report
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/reports/verify/:reportId -> Public QR code verification endpoint
router.get('/verify/:reportId', async (req, res) => {
    try {
        const cleanId = req.params.reportId.trim().toUpperCase();
        const report = await MedicalReport.findOne({ reportId: cleanId });

        if (!report) {
            return res.status(404).json({
                success: false,
                verified: false,
                message: `Verification Failed: Report ID "${cleanId}" does not exist in PrimeLab records.`
            });
        }

        // Recompute SHA-256 hash to ensure zero tampering in database
        const expectedHash = buildVerificationHash(
            report.reportId,
            report.patientId,
            report.testType,
            report.resultValue
        );

        if (expectedHash !== report.verificationHash) {
            return res.status(409).json({
                success: false,
                verified: false,
                message: 'Security Alert: Digital signature mismatch. This report may have been tampered with.'
            });
        }

        report.scanCount += 1;
        await report.save();

        res.status(200).json({
            success: true,
            verified: true,
            message: 'Authentic PrimeLab Diagnostic Report Verified.',
            data: report
        });
    } catch (error) {
        res.status(500).json({ success: false, verified: false, message: error.message });
    }
});

// POST /api/reports/seed-demo -> Seed 3 verified reports for live viva demo
router.post('/seed-demo', async (req, res) => {
    try {
        await MedicalReport.deleteMany({});

        const samples = [
            {
                reportId: 'RPT-2026-1940',
                sampleId: 'SMP-101',
                patientId: 'P-1940',
                patientName: 'Raisha Tasnim Khan',
                testType: 'Blood Sugar (Fasting)',
                resultValue: 92,
                issuedBy: 'Dr. Nusrat (Chief Pathologist)'
            },
            {
                reportId: 'RPT-2026-1631',
                sampleId: 'SMP-102',
                patientId: 'P-1631',
                patientName: 'Mushroor Khan',
                testType: 'Cholesterol',
                resultValue: 214,
                issuedBy: 'Dr. Karim (Cardiology Lab)'
            },
            {
                reportId: 'RPT-2026-2045',
                sampleId: 'SMP-103',
                patientId: 'P-2045',
                patientName: 'Aritra Das Argha',
                testType: 'Hemoglobin',
                resultValue: 14.8,
                issuedBy: 'Dr. Rahman (Hematology)'
            }
        ];

        const docsToCreate = [];
        for (let i = 0; i < samples.length; i++) {
            const item = samples[i];
            const meta = evaluateTestResult(item.testType, item.resultValue);
            const hash = buildVerificationHash(item.reportId, item.patientId, item.testType, item.resultValue);

            docsToCreate.push({
                ...item,
                unit: meta.unit,
                referenceRange: meta.referenceRange,
                flag: meta.flag,
                verificationHash: hash
            });
        }

        await MedicalReport.create(docsToCreate);

        res.status(200).json({
            success: true,
            message: 'Demo verified reports seeded!'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;