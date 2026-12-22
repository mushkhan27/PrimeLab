const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const PDFDocument = require('pdfkit');
const router = express.Router();
const MedicalReport = require('../models/MedicalReport');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');
const { evaluateClinicalResult } = require('../utils/doctorRecommendation');
const { normalizePhoneNumber, sendReportReadySms } = require('../utils/twilioSms');

const REPORT_SECRET = process.env.JWT_SECRET || 'primelab_qr_seal_2026';
const DOWNLOAD_JWT_SECRET = process.env.REPORT_DOWNLOAD_JWT_SECRET || REPORT_SECRET;

const ALLOWED_EXPIRY_MAP = {
    '1m': '1 minute',
    '1h': '1 hour',
    '24h': '24 hours',
    '7d': '7 days'
};

// Helper: Generate SHA-256 anti-forgery signature (kept identical for existing reports)
function buildVerificationHash(reportId, patientId, testType, resultValue) {
    const payload = `${reportId}|${patientId}|${testType}|${Number(resultValue)}|${REPORT_SECRET}`;
    return crypto.createHash('sha256').update(payload).digest('hex');
}

// Helper: Compute unique Report ID without colliding with existing records
async function generateUniqueReportId() {
    for (let i = 0; i < 5; i++) {
        const candidate = `RPT-2026-${Math.floor(1000 + Math.random() * 9000)}`;
        const exists = await MedicalReport.exists({ reportId: candidate });
        if (!exists) return candidate;
    }
    return `RPT-2026-${Date.now().toString().slice(-6)}`;
}

// Helper: Attach live Smart Doctor Recommendation for older reports stored before M3
function serializeReport(reportDoc) {
    const obj = typeof reportDoc.toObject === 'function' ? reportDoc.toObject() : { ...reportDoc };
    const clinical = evaluateClinicalResult(obj.testType, obj.resultValue);

    obj.unit = obj.unit || clinical.unit;
    obj.referenceRange = obj.referenceRange || clinical.referenceRange;
    obj.flag = obj.flag || clinical.flag;
    obj.severity = obj.severity || clinical.severity;
    obj.alertLabel = obj.alertLabel || clinical.alertLabel;
    if (!obj.recommendation || !obj.recommendation.specialty || !obj.recommendation.reason) {
        obj.recommendation = clinical.recommendation;
    }
    obj.reportStatus = obj.reportStatus || 'Pending';
    obj.smsNotification = obj.smsNotification || { status: 'Not Sent' };
    return obj;
}

// Helper: Restrict SMS link host to configured frontend or localhost
function buildSafeFrontendBase(rawOrigin) {
    if (process.env.FRONTEND_URL) {
        return process.env.FRONTEND_URL.replace(/\/+$/, '');
    }
    if (typeof rawOrigin === 'string' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(rawOrigin.trim())) {
        return rawOrigin.trim().replace(/\/+$/, '');
    }
    return 'http://localhost:5173';
}

// Helper: Verify a patient download JWT and cross-check DB record + SHA-256 seal
async function verifyDownloadJwt(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') {
        return { ok: false, status: 400, expired: false, message: 'Download token is missing.' };
    }

    let payload;
    try {
        payload = jwt.verify(rawToken, DOWNLOAD_JWT_SECRET);
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return {
                ok: false,
                status: 401,
                expired: true,
                message: 'This secure download link has expired. Please request a fresh link from PrimeLab.'
            };
        }
        return {
            ok: false,
            status: 401,
            expired: false,
            message: 'Invalid or tampered download link.'
        };
    }

    if (payload.purpose !== 'report_download' || !payload.reportId) {
        return {
            ok: false,
            status: 401,
            expired: false,
            message: 'Token is not authorized for medical report downloads.'
        };
    }

    const report = await MedicalReport.findOne({ reportId: payload.reportId });
    if (!report) {
        return {
            ok: false,
            status: 404,
            expired: false,
            message: `Report ${payload.reportId} was not found.`
        };
    }

    const expectedHash = buildVerificationHash(
        report.reportId,
        report.patientId,
        report.testType,
        report.resultValue
    );

    if (expectedHash !== report.verificationHash) {
        return {
            ok: false,
            status: 409,
            expired: false,
            message: 'Security Alert: Digital signature mismatch. Download blocked.'
        };
    }

    return {
        ok: true,
        report: serializeReport(report),
        expiresAt: new Date(payload.exp * 1000).toISOString()
    };
}

// Helper: Build downloadable medical report PDF in memory via pdfkit
function generateMedicalReportPdf(report) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50, size: 'A4' });
        const chunks = [];

        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        // Header banner
        doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f766e').text('PrimeLab Central Diagnostic Lab', 50, 46);
        doc.font('Helvetica').fontSize(10).fillColor('#475569').text('Dhaka, Bangladesh  |  Verified Clinical Report', 50, 72);
        doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a').text(report.reportId, 390, 50, { width: 155, align: 'right' });
        doc.font('Helvetica').fontSize(9).fillColor('#059669').text('SHA-256 Verified', 390, 68, { width: 155, align: 'right' });

        doc.moveTo(50, 94).lineTo(545, 94).strokeColor('#cbd5e1').lineWidth(1).stroke();

        // Patient metadata
        let y = 112;
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Patient Name:', 50, y);
        doc.font('Helvetica').text(report.patientName, 145, y);
        doc.font('Helvetica-Bold').text('Patient ID:', 335, y);
        doc.font('Helvetica').text(report.patientId, 420, y);

        y += 20;
        doc.font('Helvetica-Bold').text('Sample ID:', 50, y);
        doc.font('Helvetica').text(report.sampleId || 'N/A', 145, y);
        doc.font('Helvetica-Bold').text('Report Status:', 335, y);
        doc.font('Helvetica').text(report.reportStatus || 'Ready', 420, y);

        y += 20;
        doc.font('Helvetica-Bold').text('Authorized By:', 50, y);
        doc.font('Helvetica').text(report.issuedBy || 'PrimeLab Pathology Desk', 145, y);
        doc.font('Helvetica-Bold').text('Ready Date:', 335, y);
        const readyText = report.readyAt ? new Date(report.readyAt).toLocaleString('en-GB') : new Date().toLocaleDateString('en-GB');
        doc.font('Helvetica').text(readyText, 420, y);

        // Result box
        y += 42;
        const severityColor =
            report.severity === 'Critical' ? '#dc2626' : report.severity === 'Warning' ? '#d97706' : '#059669';
        const severityBg =
            report.severity === 'Critical' ? '#fef2f2' : report.severity === 'Warning' ? '#fffbeb' : '#ecfdf5';

        doc.roundedRect(50, y, 495, 78, 8).fillAndStroke('#f8fafc', '#cbd5e1');
        doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('BIOMARKER / TEST', 68, y + 14);
        doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a').text(report.testType, 68, y + 28);
        doc.font('Helvetica').fontSize(10).fillColor('#475569').text(`Reference Range: ${report.referenceRange}`, 68, y + 52);

        doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f172a').text(`${report.resultValue} ${report.unit}`, 335, y + 18, { width: 192, align: 'right' });
        doc.font('Helvetica-Bold').fontSize(10).fillColor(severityColor).text(`${report.alertLabel || report.flag} (${report.severity})`, 335, y + 48, { width: 192, align: 'right' });

        // Smart Doctor Recommendation panel
        y += 102;
        const rec = report.recommendation || {};
        doc.roundedRect(50, y, 495, 148, 8).fillAndStroke(severityBg, severityColor);
        doc.font('Helvetica-Bold').fontSize(11).fillColor(severityColor).text('SMART DOCTOR RECOMMENDATION', 68, y + 14);
        doc.font('Helvetica-Bold').fontSize(14).fillColor('#0f172a').text(`Suggested Specialist: ${rec.specialty || 'General Physician'}`, 68, y + 34);
        doc.font('Helvetica-Bold').fontSize(10).fillColor(severityColor).text(`Urgency: ${rec.urgency || 'Routine check-up only'}`, 68, y + 56);
        doc.font('Helvetica').fontSize(10).fillColor('#334155').text((rec.reason || '').replace(/\u2265/g, '>=').replace(/\u2264/g, '<='), 68, y + 76, { width: 458 });

        const steps = Array.isArray(rec.nextSteps) ? rec.nextSteps : [];
        let stepY = y + 108;
        steps.slice(0, 2).forEach((step) => {
            doc.font('Helvetica').fontSize(9).fillColor('#1e293b').text(`• ${step}`, 68, stepY, { width: 458 });
            stepY += 16;
        });

        // SHA-256 anti-forgery seal box
        y += 174;
        doc.roundedRect(50, y, 495, 52, 6).fillAndStroke('#f0fdfa', '#5eead4');
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#115e59').text('SHA-256 ANTI-FORGERY SIGNATURE SEAL', 64, y + 12);
        doc.font('Courier').fontSize(8).fillColor('#0f766e').text(report.verificationHash, 64, y + 27, { width: 468 });

        doc.font('Helvetica').fontSize(8.5).fillColor('#64748b').text(
            'This automated recommendation supports clinical triage and does not replace medical diagnosis. ' +
            'Always confirm abnormal results with a licensed physician.',
            50,
            758,
            { width: 495, align: 'center' }
        );

        doc.end();
    });
}

// GET /api/reports -> List all issued medical reports (enriched with specialist advice)
router.get('/', async (req, res) => {
    try {
        const reports = await MedicalReport.find().sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: reports.map(serializeReport) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/reports -> Issue a new verified medical report with QR seal & doctor advice
router.post('/', async (req, res) => {
    try {
        const { sampleId, patientId, patientName, patientPhone, testType, resultValue, issuedBy } = req.body;

        if (!patientId || !patientName || !testType || resultValue === undefined || resultValue === '') {
            return res.status(400).json({
                success: false,
                message: 'Patient ID, patient name, test type, and result value are required.'
            });
        }

        let normalizedPhone = '';
        if (patientPhone && String(patientPhone).trim()) {
            const check = normalizePhoneNumber(patientPhone);
            if (!check.valid) {
                return res.status(400).json({ success: false, message: check.error });
            }
            normalizedPhone = check.value;
        }

        const reportId = await generateUniqueReportId();
        const clinical = evaluateClinicalResult(testType, resultValue);
        const verificationHash = buildVerificationHash(reportId, patientId.trim(), testType, resultValue);

        const report = await MedicalReport.create({
            reportId,
            sampleId: sampleId ? sampleId.trim() : '',
            patientId: patientId.trim(),
            patientName: patientName.trim(),
            patientPhone: normalizedPhone,
            testType,
            resultValue: Number(resultValue),
            unit: clinical.unit,
            referenceRange: clinical.referenceRange,
            flag: clinical.flag,
            severity: clinical.severity,
            alertLabel: clinical.alertLabel,
            recommendation: clinical.recommendation,
            reportStatus: 'Pending',
            issuedBy: issuedBy || 'Dr. Nusrat (Chief Pathologist)',
            verificationHash
        });

        res.status(201).json({
            success: true,
            message: `Verified report ${reportId} issued with QR seal and specialist recommendation.`,
            data: serializeReport(report)
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/reports/verify-token?token=... -> Validate time-sensitive JWT download link
router.get('/verify-token', async (req, res) => {
    try {
        const result = await verifyDownloadJwt(req.query.token);
        if (!result.ok) {
            return res.status(result.status).json({
                success: false,
                valid: false,
                expired: result.expired,
                message: result.message
            });
        }

        res.status(200).json({
            success: true,
            valid: true,
            expired: false,
            reportId: result.report.reportId,
            expiresAt: result.expiresAt,
            message: 'Secure download link is valid and active.'
        });
    } catch (error) {
        res.status(500).json({ success: false, valid: false, message: error.message });
    }
});

// GET /api/reports/download?token=... -> Serve PDF report for a valid, unexpired JWT
router.get('/download', async (req, res) => {
    try {
        const result = await verifyDownloadJwt(req.query.token);
        if (!result.ok) {
            return res.status(result.status).json({
                success: false,
                expired: result.expired,
                message: result.message
            });
        }

        const pdfBuffer = await generateMedicalReportPdf(result.report);
        const safeFilename = `${String(result.report.reportId).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
        res.setHeader('Content-Length', pdfBuffer.length);
        res.send(pdfBuffer);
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
            data: serializeReport(report)
        });
    } catch (error) {
        res.status(500).json({ success: false, verified: false, message: error.message });
    }
});

// =====================================================================
// Feature 02 (Module 3 - Member 1): "Report Ready" + Twilio SMS + JWT Link
// =====================================================================

// POST /api/reports/:reportId/ready -> Mark Ready, mint expiring JWT link, send SMS
router.post('/:reportId/ready', verifyToken, requireRole('Technician', 'Manager', 'Owner'), async (req, res) => {
    try {
        const cleanId = req.params.reportId.trim().toUpperCase();
        const report = await MedicalReport.findOne({ reportId: cleanId });

        if (!report) {
            return res.status(404).json({
                success: false,
                message: `Report ${cleanId} not found.`
            });
        }

        // Block dispatch if report fails SHA-256 integrity check
        const expectedHash = buildVerificationHash(
            report.reportId,
            report.patientId,
            report.testType,
            report.resultValue
        );
        if (expectedHash !== report.verificationHash) {
            return res.status(409).json({
                success: false,
                message: 'Security Alert: Report signature mismatch. Cannot send SMS link.'
            });
        }

        const rawPhone = req.body?.patientPhone ?? report.patientPhone;
        const phoneCheck = normalizePhoneNumber(rawPhone);
        if (!phoneCheck.valid) {
            return res.status(400).json({
                success: false,
                message: phoneCheck.error
            });
        }

        const requestedExpiry = String(req.body?.expiresIn || '24h');
        const expiresIn = ALLOWED_EXPIRY_MAP[requestedExpiry] ? requestedExpiry : '24h';
        const expiryLabel = ALLOWED_EXPIRY_MAP[expiresIn];

        // Mint time-sensitive JWT exclusively for viewing/downloading this report
        const downloadToken = jwt.sign(
            {
                purpose: 'report_download',
                reportId: report.reportId,
                patientId: report.patientId
            },
            DOWNLOAD_JWT_SECRET,
            { expiresIn }
        );
        const decoded = jwt.decode(downloadToken);
        const expiresAt = new Date(decoded.exp * 1000);

        const frontendBase = buildSafeFrontendBase(req.body?.frontendOrigin);
        const securePatientUrl = `${frontendBase}/verify/${encodeURIComponent(report.reportId)}?token=${encodeURIComponent(downloadToken)}`;
        const apiBase = `${req.protocol}://${req.get('host')}`;
        const directPdfUrl = `${apiBase}/api/reports/download?token=${encodeURIComponent(downloadToken)}`;

        const clinical = evaluateClinicalResult(report.testType, report.resultValue);
        const urgentLine =
            clinical.severity === 'Critical'
                ? ` Alert: ${clinical.alertLabel} — consult a ${clinical.recommendation.specialty}.`
                : '';

        const messageBody =
            `PrimeLab: Hi ${report.patientName}, your ${report.testType} report (${report.reportId}) is READY.` +
            `${urgentLine} View/Download (expires in ${expiryLabel}): ${securePatientUrl}`;

        const smsResult = await sendReportReadySms({
            to: phoneCheck.value,
            messageBody
        });

        report.patientPhone = phoneCheck.value;
        report.severity = clinical.severity;
        report.alertLabel = clinical.alertLabel;
        report.recommendation = clinical.recommendation;
        report.reportStatus = 'Ready';
        report.readyAt = new Date();
        report.readyMarkedBy = req.user.name || req.user.email || 'PrimeLab Staff';
        report.downloadTokenExpiresAt = expiresAt;
        report.smsNotification = {
            status: smsResult.status,
            mode: smsResult.mode,
            recipientPhone: phoneCheck.value,
            messageSid: smsResult.messageSid,
            previewBody: messageBody,
            downloadUrl: securePatientUrl,
            directPdfUrl,
            note: smsResult.note,
            sentAt: new Date()
        };
        await report.save();

        const statusMessage =
            smsResult.status === 'Sent'
                ? `Report ${report.reportId} marked Ready and SMS sent via Twilio to ${phoneCheck.value}.`
                : smsResult.status === 'Simulated'
                    ? `Report ${report.reportId} marked Ready. Simulated SMS preview created for ${phoneCheck.value} (expires in ${expiryLabel}).`
                    : `Report ${report.reportId} marked Ready, but SMS delivery failed: ${smsResult.note}`;

        res.status(200).json({
            success: true,
            message: statusMessage,
            smsResult,
            downloadUrl: securePatientUrl,
            directPdfUrl,
            expiresAt: expiresAt.toISOString(),
            data: serializeReport(report)
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/reports/seed-demo -> Seed Normal, Warning, Critical High & Critical Low demo reports
router.post('/seed-demo', async (req, res) => {
    try {
        await MedicalReport.deleteMany({});

        const samples = [
            {
                reportId: 'RPT-2026-1940',
                sampleId: 'SMP-101',
                patientId: 'P-1940',
                patientName: 'Raisha Tasnim Khan',
                patientPhone: '+8801700000001',
                testType: 'Blood Sugar (Fasting)',
                resultValue: 92,
                issuedBy: 'Dr. Nusrat (Chief Pathologist)'
            },
            {
                reportId: 'RPT-2026-1631',
                sampleId: 'SMP-102',
                patientId: 'P-1631',
                patientName: 'Mushroor Khan',
                patientPhone: '+8801700000002',
                testType: 'Cholesterol',
                resultValue: 214,
                issuedBy: 'Dr. Karim (Cardiology Lab)'
            },
            {
                reportId: 'RPT-2026-1345',
                sampleId: 'SMP-103',
                patientId: 'P-1345',
                patientName: 'Moumita Das',
                patientPhone: '+8801700000003',
                testType: 'Blood Sugar (Fasting)',
                resultValue: 162,
                issuedBy: 'Dr. Nusrat (Chief Pathologist)'
            },
            {
                reportId: 'RPT-2026-2045',
                sampleId: 'SMP-104',
                patientId: 'P-2045',
                patientName: 'Aritra Das Argha',
                patientPhone: '+8801700000004',
                testType: 'Hemoglobin',
                resultValue: 8.9,
                issuedBy: 'Dr. Rahman (Hematology)'
            }
        ];

        const docsToCreate = samples.map((item) => {
            const clinical = evaluateClinicalResult(item.testType, item.resultValue);
            const hash = buildVerificationHash(item.reportId, item.patientId, item.testType, item.resultValue);
            return {
                ...item,
                unit: clinical.unit,
                referenceRange: clinical.referenceRange,
                flag: clinical.flag,
                severity: clinical.severity,
                alertLabel: clinical.alertLabel,
                recommendation: clinical.recommendation,
                reportStatus: 'Pending',
                verificationHash: hash
            };
        });

        await MedicalReport.create(docsToCreate);

        res.status(200).json({
            success: true,
            message: 'Demo reports seeded (Normal, Warning, Critical High, and Critical Low).'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
