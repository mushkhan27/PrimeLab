const crypto = require('crypto');
const mongoose = require('mongoose');
const LabReport = require('../models/LabReport');
const Sample = require('../models/Sample');
const {
    TEST_FORM_SCHEMAS,
    resolveTestSchema,
    validateAndSanitizeResults
} = require('../utils/testFormSchemas');

function sendResponse(res, statusCode, success, message, data = null) {
    return res.status(statusCode).json({
        success,
        message,
        data
    });
}

function generateReportId(sampleId) {
    const cleanSample = String(sampleId || 'LAB')
        .trim()
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, 18)
        .toUpperCase();
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `REP-${cleanSample}-${suffix}`;
}

function formatCollectionDate(dateValue) {
    if (!dateValue) {
        return new Date().toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        });
    }
    return new Date(dateValue).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
}

// GET /api/smart-forms/schemas?q=...
exports.getTestSchemas = async (req, res) => {
    try {
        const query = String(req.query.q || '').trim().toLowerCase();
        const schemas = query
            ? TEST_FORM_SCHEMAS.filter(
                  (schema) =>
                      schema.testType.toLowerCase().includes(query) ||
                      schema.testCode.toLowerCase().includes(query) ||
                      schema.category.toLowerCase().includes(query) ||
                      schema.aliases.some((alias) => alias.toLowerCase().includes(query))
              )
            : TEST_FORM_SCHEMAS;

        return sendResponse(res, 200, true, 'Test form schemas fetched successfully.', schemas);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/smart-forms/reports?status=...&sampleId=...&patientId=...&testType=...
exports.getLabReports = async (req, res) => {
    try {
        const filter = {};
        if (req.query.status) {
            filter.status = req.query.status;
        }
        if (req.query.sampleId) {
            filter.sampleId = req.query.sampleId;
        }
        if (req.query.patientId) {
            filter.patientId = req.query.patientId;
        }
        if (req.query.testType) {
            const schema = resolveTestSchema(req.query.testType);
            filter.testType = schema ? schema.testType : req.query.testType;
        }

        const reports = await LabReport.find(filter).sort({ updatedAt: -1 }).lean();
        return sendResponse(res, 200, true, 'Lab reports fetched successfully.', reports);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/smart-forms/reports/:reportId
exports.getLabReportById = async (req, res) => {
    try {
        const report = await LabReport.findOne({ reportId: req.params.reportId }).lean();
        if (!report) {
            return sendResponse(res, 404, false, 'Lab report not found.');
        }
        return sendResponse(res, 200, true, 'Lab report fetched successfully.', report);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/smart-forms/reports/by-sample/:sampleId
exports.getLabReportBySampleId = async (req, res) => {
    try {
        const reports = await LabReport.find({ sampleId: req.params.sampleId })
            .sort({ updatedAt: -1 })
            .lean();

        if (!reports.length) {
            return sendResponse(res, 404, false, 'No lab report found for this sampleId.');
        }

        const latestSubmitted = reports.find((item) => item.status === 'Submitted') || reports[0];
        return sendResponse(res, 200, true, 'Sample lab report fetched successfully.', latestSubmitted);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// POST /api/smart-forms/reports
exports.saveOrSubmitLabReport = async (req, res) => {
    try {
        const body = req.body || {};
        const targetStatus = body.status === 'Submitted' ? 'Submitted' : 'Draft';
        const isDraft = targetStatus === 'Draft';

        const schema = resolveTestSchema(body.testType);
        if (!schema) {
            return sendResponse(
                res,
                400,
                false,
                'Invalid or unsupported testType. Please select a valid medical test.'
            );
        }

        const sampleId = String(body.sampleId || '').trim();
        if (!sampleId) {
            return sendResponse(res, 400, false, 'sampleId is required.');
        }

        // Read-only lookup from Module 1 Sample schema (Playbook rule: read-only cross-module access)
        const linkedSample = await Sample.findOne({ sampleId }).lean();

        const patientId = String(body.patientId || linkedSample?.patientId || '').trim();
        const patientName = String(body.patientName || linkedSample?.patientName || '').trim();

        if (!patientId || !patientName) {
            return sendResponse(res, 400, false, 'patientId and patientName are required.');
        }

        let doctorId = body.doctorId || linkedSample?.doctorId || null;
        if (doctorId && !mongoose.isValidObjectId(doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not a valid ObjectId.');
        }

        const validation = validateAndSanitizeResults(schema, body.results, { isDraft });
        if (!validation.ok) {
            return sendResponse(res, 400, false, validation.message);
        }

        const payload = {
            sampleId,
            patientId,
            patientName,
            ageGender: String(body.ageGender || '').trim(),
            doctorId: doctorId || null,
            assignedTechnician: String(body.assignedTechnician || 'Tech-A').trim() || 'Tech-A',
            sampleType: String(body.sampleType || schema.sampleType || 'Blood').trim(),
            collectionDate:
                String(body.collectionDate || '').trim() ||
                formatCollectionDate(linkedSample?.createdAt),
            testType: schema.testType,
            testCode: schema.testCode,
            status: targetStatus,
            results: validation.sanitizedResults,
            fieldUnits: validation.fieldUnits,
            referenceRanges: validation.referenceRanges,
            abnormalFlags: validation.abnormalFlags,
            remarks: String(body.remarks || '').trim(),
            submittedAt: targetStatus === 'Submitted' ? new Date() : null
        };

        // Check if updating an existing reportId or resuming an existing Draft for the same sample + testType
        let existingReport = null;
        if (body.reportId) {
            existingReport = await LabReport.findOne({ reportId: String(body.reportId).trim() });
        } else {
            existingReport = await LabReport.findOne({
                sampleId,
                testType: schema.testType,
                status: 'Draft'
            });
        }

        let savedReport;
        let statusCode = 201;

        if (existingReport) {
            if (existingReport.status === 'Submitted' && !body.allowUpdate) {
                return sendResponse(
                    res,
                    409,
                    false,
                    `A submitted report (${existingReport.reportId}) already exists for this sample.`
                );
            }
            Object.assign(existingReport, payload);
            savedReport = await existingReport.save();
            statusCode = 200;
        } else {
            const alreadySubmitted = await LabReport.findOne({
                sampleId,
                testType: schema.testType,
                status: 'Submitted'
            }).lean();

            if (alreadySubmitted && !isDraft) {
                return sendResponse(
                    res,
                    409,
                    false,
                    `Results for ${sampleId} (${schema.testType}) have already been submitted (${alreadySubmitted.reportId}).`
                );
            }

            savedReport = await LabReport.create({
                reportId: generateReportId(sampleId),
                ...payload
            });
        }

        const io = req.app.get('io');
        if (io) {
            io.emit('labReportUpdated', {
                reportId: savedReport.reportId,
                sampleId: savedReport.sampleId,
                testType: savedReport.testType,
                status: savedReport.status
            });
        }

        const message =
            targetStatus === 'Submitted'
                ? 'Laboratory test results submitted successfully.'
                : 'Draft saved successfully.';

        return sendResponse(res, statusCode, true, message, savedReport);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/smart-forms/reports/:reportId
exports.updateLabReport = async (req, res) => {
    try {
        const existingReport = await LabReport.findOne({ reportId: req.params.reportId });
        if (!existingReport) {
            return sendResponse(res, 404, false, 'Lab report not found.');
        }

        const body = req.body || {};
        const nextTestType = body.testType || existingReport.testType;
        const schema = resolveTestSchema(nextTestType);
        if (!schema) {
            return sendResponse(res, 400, false, 'Invalid or unsupported testType.');
        }

        const targetStatus =
            body.status === 'Submitted' || existingReport.status === 'Submitted'
                ? 'Submitted'
                : 'Draft';
        const isDraft = targetStatus === 'Draft';

        const resultsToValidate = body.results !== undefined ? body.results : existingReport.results;
        const validation = validateAndSanitizeResults(schema, resultsToValidate, { isDraft });
        if (!validation.ok) {
            return sendResponse(res, 400, false, validation.message);
        }

        if (body.doctorId && !mongoose.isValidObjectId(body.doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not a valid ObjectId.');
        }

        existingReport.patientId = body.patientId
            ? String(body.patientId).trim()
            : existingReport.patientId;
        existingReport.patientName = body.patientName
            ? String(body.patientName).trim()
            : existingReport.patientName;
        existingReport.ageGender =
            body.ageGender !== undefined ? String(body.ageGender).trim() : existingReport.ageGender;
        existingReport.assignedTechnician =
            body.assignedTechnician !== undefined
                ? String(body.assignedTechnician).trim()
                : existingReport.assignedTechnician;
        existingReport.doctorId =
            body.doctorId !== undefined ? body.doctorId || null : existingReport.doctorId;
        existingReport.testType = schema.testType;
        existingReport.testCode = schema.testCode;
        existingReport.sampleType = schema.sampleType;
        existingReport.status = targetStatus;
        existingReport.results = validation.sanitizedResults;
        existingReport.fieldUnits = validation.fieldUnits;
        existingReport.referenceRanges = validation.referenceRanges;
        existingReport.abnormalFlags = validation.abnormalFlags;
        if (body.remarks !== undefined) {
            existingReport.remarks = String(body.remarks).trim();
        }
        if (targetStatus === 'Submitted' && !existingReport.submittedAt) {
            existingReport.submittedAt = new Date();
        }

        const updatedReport = await existingReport.save();

        const io = req.app.get('io');
        if (io) {
            io.emit('labReportUpdated', {
                reportId: updatedReport.reportId,
                sampleId: updatedReport.sampleId,
                testType: updatedReport.testType,
                status: updatedReport.status
            });
        }

        return sendResponse(
            res,
            200,
            true,
            targetStatus === 'Submitted'
                ? 'Laboratory test results submitted successfully.'
                : 'Draft updated successfully.',
            updatedReport
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// DELETE /api/smart-forms/reports/:reportId (Drafts only)
exports.deleteDraftReport = async (req, res) => {
    try {
        const existingReport = await LabReport.findOne({ reportId: req.params.reportId });
        if (!existingReport) {
            return sendResponse(res, 404, false, 'Lab report not found.');
        }
        if (existingReport.status === 'Submitted') {
            return sendResponse(
                res,
                403,
                false,
                'Submitted medical reports cannot be deleted.'
            );
        }

        await LabReport.deleteOne({ _id: existingReport._id });
        return sendResponse(res, 200, true, 'Draft deleted successfully.', {
            reportId: existingReport.reportId
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};
