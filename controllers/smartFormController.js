const crypto = require('crypto');
const mongoose = require('mongoose');
const LabReport = require('../models/LabReport');
const Sample = require('../models/Sample');
const TestTemplate = require('../models/TestTemplate');
const Inventory = require('../models/Inventory');
const { getTestPrice } = require('../utils/testPrices');
const {
    getSupportedCalculations,
    computeCalculationValue
} = require('../utils/calculationRegistry');
const {
    validateAndNormalizeTemplate,
    formatTemplateForClient,
    buildTemplateSnapshot,
    validateAndSanitizeResults
} = require('../utils/templateValidation');
const { isStaffRole } = require('../socket/socketAuth');

function sendResponse(res, statusCode, success, message, data = null) {
    return res.status(statusCode).json({
        success,
        message,
        data
    });
}

function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

async function findTemplateByInput(testTypeInput, { activeOnly = false } = {}) {
    const trimmed = String(testTypeInput || '').trim();
    if (!trimmed) return null;

    const exactRegex = new RegExp(`^${escapeRegex(trimmed)}$`, 'i');
    const query = {
        $or: [
            { testCode: trimmed.toUpperCase() },
            { testName: exactRegex },
            { aliases: exactRegex }
        ]
    };
    if (activeOnly) {
        query.isActive = true;
    }
    return TestTemplate.findOne(query);
}

async function findTemplateByIdOrCode(idOrCode) {
    const raw = String(idOrCode || '').trim();
    if (!raw) return null;
    if (mongoose.isValidObjectId(raw)) {
        const byId = await TestTemplate.findById(raw);
        if (byId) return byId;
    }
    return TestTemplate.findOne({ testCode: raw.toUpperCase() });
}

/**
 * Checks downstream module integration readiness without inventing prices or formulas.
 */
async function buildIntegrationMeta(template) {
    const namesToCheck = [template.testName, template.testCode, ...(template.aliases || [])];
    let configuredPrice = undefined;
    for (const candidate of namesToCheck) {
        const price = getTestPrice(candidate);
        if (price !== undefined) {
            configuredPrice = price;
            break;
        }
    }

    let matchingInventoryCount = 0;
    try {
        const keyword = escapeRegex(template.testName.split(' ')[0] || template.testCode);
        matchingInventoryCount = await Inventory.countDocuments({
            itemName: new RegExp(keyword, 'i')
        });
    } catch {
        matchingInventoryCount = 0;
    }

    return {
        billingAndCommissionConfigured: configuredPrice !== undefined,
        configuredPrice: configuredPrice ?? null,
        matchingInventoryItems: matchingInventoryCount,
        note:
            configuredPrice === undefined
                ? 'No price configured in utils/testPrices.js for this test yet. Billing and Commission modules will require price configuration before invoicing.'
                : `Configured price: ৳${configuredPrice}`
    };
}

// ---------- Test Template Management (MongoDB-Driven) ----------

// GET /api/smart-forms/calculations
exports.getSupportedCalculations = async (_req, res) => {
    return sendResponse(
        res,
        200,
        true,
        'Supported safe calculation functions fetched successfully.',
        getSupportedCalculations()
    );
};

// GET /api/smart-forms/templates (and /schemas alias)
exports.getTestTemplates = async (req, res) => {
    try {
        const filter = {};
        if (req.query.activeOnly === 'true' || req.path === '/schemas') {
            filter.isActive = true;
        }
        if (req.query.category && req.query.category !== 'All') {
            filter.category = String(req.query.category).trim();
        }

        const templates = await TestTemplate.find(filter).sort({ testName: 1 }).lean();
        const query = String(req.query.q || '').trim().toLowerCase();

        const filtered = query
            ? templates.filter(
                  (tpl) =>
                      tpl.testName.toLowerCase().includes(query) ||
                      tpl.testCode.toLowerCase().includes(query) ||
                      tpl.category.toLowerCase().includes(query) ||
                      (tpl.aliases || []).some((alias) => alias.toLowerCase().includes(query))
              )
            : templates;

        const formatted = filtered.map((tpl) => ({
            ...formatTemplateForClient(tpl),
            billingConfigured:
                getTestPrice(tpl.testName) !== undefined ||
                (tpl.aliases || []).some((a) => getTestPrice(a) !== undefined)
        }));

        return sendResponse(res, 200, true, 'Test templates fetched from database.', formatted);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/smart-forms/templates/:idOrCode
exports.getTestTemplateByIdOrCode = async (req, res) => {
    try {
        const template = await findTemplateByIdOrCode(req.params.idOrCode);
        if (!template) {
            return sendResponse(res, 404, false, 'Test template not found.');
        }

        const formatted = formatTemplateForClient(template);
        formatted.integration = await buildIntegrationMeta(template);
        return sendResponse(res, 200, true, 'Test template fetched successfully.', formatted);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// POST /api/smart-forms/templates (Manager / Owner only)
exports.createTestTemplate = async (req, res) => {
    try {
        const validation = validateAndNormalizeTemplate(req.body);
        if (!validation.ok) {
            return sendResponse(res, 400, false, validation.message);
        }

        const existingCode = await TestTemplate.findOne({ testCode: validation.data.testCode });
        if (existingCode) {
            return sendResponse(
                res,
                409,
                false,
                `A test template with code "${validation.data.testCode}" already exists.`
            );
        }

        const existingName = await TestTemplate.findOne({
            testName: new RegExp(`^${escapeRegex(validation.data.testName)}$`, 'i')
        });
        if (existingName) {
            return sendResponse(
                res,
                409,
                false,
                `A test template named "${validation.data.testName}" already exists.`
            );
        }

        const actorId = req.user?.id || null;
        const actorName = req.user?.name || 'Administrator';

        const created = await TestTemplate.create({
            ...validation.data,
            version: 1,
            createdBy: actorId,
            createdByName: actorName,
            updatedBy: actorId,
            updatedByName: actorName
        });

        const formatted = formatTemplateForClient(created);
        formatted.integration = await buildIntegrationMeta(created);

        return sendResponse(
            res,
            201,
            true,
            `Test template "${created.testName}" (${created.testCode}) created in database.`,
            formatted
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PUT /api/smart-forms/templates/:idOrCode (Manager / Owner only)
exports.updateTestTemplate = async (req, res) => {
    try {
        const existing = await findTemplateByIdOrCode(req.params.idOrCode);
        if (!existing) {
            return sendResponse(res, 404, false, 'Test template not found.');
        }

        const validation = validateAndNormalizeTemplate({
            ...req.body,
            testCode: req.body?.testCode || existing.testCode
        });
        if (!validation.ok) {
            return sendResponse(res, 400, false, validation.message);
        }

        if (validation.data.testCode !== existing.testCode) {
            const clash = await TestTemplate.findOne({
                testCode: validation.data.testCode,
                _id: { $ne: existing._id }
            });
            if (clash) {
                return sendResponse(
                    res,
                    409,
                    false,
                    `Another template already uses code "${validation.data.testCode}".`
                );
            }
        }

        const nameClash = await TestTemplate.findOne({
            testName: new RegExp(`^${escapeRegex(validation.data.testName)}$`, 'i'),
            _id: { $ne: existing._id }
        });
        if (nameClash) {
            return sendResponse(
                res,
                409,
                false,
                `Another template already uses name "${validation.data.testName}".`
            );
        }

        existing.testCode = validation.data.testCode;
        existing.testName = validation.data.testName;
        existing.aliases = validation.data.aliases;
        existing.description = validation.data.description;
        existing.category = validation.data.category;
        existing.sampleType = validation.data.sampleType;
        existing.isActive = validation.data.isActive;
        existing.parameters = validation.data.parameters;
        existing.version = (existing.version || 1) + 1;
        existing.updatedBy = req.user?.id || null;
        existing.updatedByName = req.user?.name || 'Administrator';

        const saved = await existing.save();
        const formatted = formatTemplateForClient(saved);
        formatted.integration = await buildIntegrationMeta(saved);

        return sendResponse(
            res,
            200,
            true,
            `Test template "${saved.testName}" updated to version ${saved.version}.`,
            formatted
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// PATCH /api/smart-forms/templates/:idOrCode/status (Manager / Owner only)
exports.toggleTestTemplateStatus = async (req, res) => {
    try {
        const existing = await findTemplateByIdOrCode(req.params.idOrCode);
        if (!existing) {
            return sendResponse(res, 404, false, 'Test template not found.');
        }

        const nextActive =
            req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !existing.isActive;
        existing.isActive = nextActive;
        existing.updatedBy = req.user?.id || null;
        existing.updatedByName = req.user?.name || 'Administrator';

        const saved = await existing.save();
        return sendResponse(
            res,
            200,
            true,
            `Test template "${saved.testName}" is now ${saved.isActive ? 'Active' : 'Inactive'}.`,
            formatTemplateForClient(saved)
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// DELETE /api/smart-forms/templates/:idOrCode (Manager / Owner only, blocked if referenced)
exports.deleteTestTemplate = async (req, res) => {
    try {
        const existing = await findTemplateByIdOrCode(req.params.idOrCode);
        if (!existing) {
            return sendResponse(res, 404, false, 'Test template not found.');
        }

        const names = Array.from(
            new Set([existing.testName, existing.testCode, ...(existing.aliases || [])])
        );
        const [referencedReport, referencedSample] = await Promise.all([
            LabReport.exists({
                $or: [{ templateId: existing._id }, { testCode: existing.testCode }]
            }),
            Sample.exists({ testType: { $in: names } })
        ]);

        if (referencedReport || referencedSample) {
            return sendResponse(
                res,
                409,
                false,
                `Cannot delete "${existing.testName}" because it is referenced by existing samples or laboratory reports. Deactivate the template instead.`
            );
        }

        await TestTemplate.deleteOne({ _id: existing._id });
        return sendResponse(
            res,
            200,
            true,
            `Test template "${existing.testName}" deleted successfully.`,
            { testCode: existing.testCode }
        );
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// ---------- Lab Reports (Database-Driven Validation + Snapshots) ----------

// GET /api/smart-forms/reports
exports.getLabReports = async (req, res) => {
    try {
        const filter = {};
        if (req.user && !isStaffRole(req.user.role)) {
            const patientKey = String(req.user.badgeOrPatientId || '').trim();
            if (!patientKey) {
                return sendResponse(res, 200, true, 'Lab reports fetched successfully.', []);
            }
            filter.patientId = patientKey;
            filter.status = 'Submitted';
        } else if (req.query.status) {
            filter.status = req.query.status;
        }

        if (req.query.sampleId) {
            filter.sampleId = req.query.sampleId;
        }
        if (req.query.patientId && isStaffRole(req.user?.role)) {
            filter.patientId = req.query.patientId;
        }
        if (req.query.testType) {
            const matchedTemplate = await findTemplateByInput(req.query.testType);
            filter.testType = matchedTemplate ? matchedTemplate.testName : req.query.testType;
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
        if (req.user && !isStaffRole(req.user.role)) {
            if (
                report.patientId !== req.user.badgeOrPatientId ||
                report.status !== 'Submitted'
            ) {
                return sendResponse(res, 403, false, 'Access denied to this laboratory report.');
            }
        }
        return sendResponse(res, 200, true, 'Lab report fetched successfully.', report);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

// GET /api/smart-forms/reports/by-sample/:sampleId
exports.getLabReportBySampleId = async (req, res) => {
    try {
        const filter = { sampleId: req.params.sampleId };
        if (req.user && !isStaffRole(req.user.role)) {
            const patientKey = String(req.user.badgeOrPatientId || '').trim();
            if (!patientKey) {
                return sendResponse(res, 403, false, 'Access denied.');
            }
            filter.patientId = patientKey;
            filter.status = 'Submitted';
        }

        const reports = await LabReport.find(filter).sort({ updatedAt: -1 }).lean();
        if (!reports.length) {
            return sendResponse(res, 404, false, 'No lab report found for this sampleId.');
        }

        const latestSubmitted = reports.find((item) => item.status === 'Submitted') || reports[0];
        return sendResponse(res, 200, true, 'Sample lab report fetched successfully.', latestSubmitted);
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
};

function enrichWithSafeCalculations(template, rawResults) {
    if (!rawResults || typeof rawResults !== 'object' || Array.isArray(rawResults)) {
        return rawResults;
    }
    const next = { ...rawResults };
    const params = template.parameters || template.fields || [];
    for (const param of params) {
        if (!param.calculationId) continue;
        const current = next[param.key];
        const isEmpty = current === undefined || current === null || String(current).trim() === '';
        if (isEmpty) {
            const computed = computeCalculationValue(param.calculationId, next);
            if (computed !== null) {
                next[param.key] = computed;
            }
        }
    }
    return next;
}

// POST /api/smart-forms/reports (Staff only)
exports.saveOrSubmitLabReport = async (req, res) => {
    try {
        const body = req.body || {};
        const targetStatus = body.status === 'Submitted' ? 'Submitted' : 'Draft';
        const isDraft = targetStatus === 'Draft';

        const sampleId = String(body.sampleId || '').trim();
        if (!sampleId) {
            return sendResponse(res, 400, false, 'sampleId is required.');
        }

        // Check if updating an existing reportId or resuming an existing Draft
        let existingReport = null;
        if (body.reportId) {
            existingReport = await LabReport.findOne({ reportId: String(body.reportId).trim() });
        }

        let liveTemplate = await findTemplateByInput(body.testType, { activeOnly: false });
        if (!liveTemplate && existingReport?.templateSnapshot) {
            liveTemplate = existingReport.templateSnapshot;
        }

        if (!liveTemplate) {
            return sendResponse(
                res,
                400,
                false,
                'Invalid or unsupported testType. Please select a test template stored in the database.'
            );
        }

        // New reports cannot use deactivated templates
        if (!existingReport && liveTemplate.isActive === false) {
            return sendResponse(
                res,
                400,
                false,
                `Test template "${liveTemplate.testName}" is currently inactive.`
            );
        }

        if (!existingReport) {
            existingReport = await LabReport.findOne({
                sampleId,
                testType: liveTemplate.testName,
                status: 'Draft'
            });
        }

        // Historical drafts/reports retain the template snapshot active when they were created
        const validationTemplate =
            existingReport?.templateSnapshot || formatTemplateForClient(liveTemplate);

        // Read-only lookup from Module 1 Sample schema
        const linkedSample = await Sample.findOne({ sampleId }).lean();
        const patientId = String(body.patientId || linkedSample?.patientId || '').trim();
        const patientName = String(body.patientName || linkedSample?.patientName || '').trim();

        if (!patientId || !patientName) {
            return sendResponse(res, 400, false, 'patientId and patientName are required.');
        }

        const doctorId = body.doctorId || linkedSample?.doctorId || null;
        if (doctorId && !mongoose.isValidObjectId(doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not a valid ObjectId.');
        }

        const enrichedResults = enrichWithSafeCalculations(validationTemplate, body.results);
        const validation = validateAndSanitizeResults(validationTemplate, enrichedResults, {
            isDraft
        });
        if (!validation.ok) {
            return sendResponse(res, 400, false, validation.message);
        }

        const snapshot = existingReport?.templateSnapshot || buildTemplateSnapshot(liveTemplate);
        const defaultTechnician = req.user?.name || 'Tech-A';

        const payload = {
            sampleId,
            patientId,
            patientName,
            ageGender: String(body.ageGender || '').trim(),
            doctorId: doctorId || null,
            assignedTechnician:
                String(body.assignedTechnician || defaultTechnician).trim() || defaultTechnician,
            sampleType: String(
                body.sampleType || validationTemplate.sampleType || 'Blood'
            ).trim(),
            collectionDate:
                String(body.collectionDate || '').trim() ||
                formatCollectionDate(linkedSample?.createdAt),
            testType: validationTemplate.testName,
            testCode: validationTemplate.testCode,
            templateId: snapshot.templateId || liveTemplate._id || null,
            templateVersion: snapshot.version || 1,
            templateSnapshot: snapshot,
            status: targetStatus,
            results: validation.sanitizedResults,
            fieldUnits: validation.fieldUnits,
            referenceRanges: validation.referenceRanges,
            abnormalFlags: validation.abnormalFlags,
            remarks: String(body.remarks || '').trim(),
            submittedAt: targetStatus === 'Submitted' ? new Date() : null
        };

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
                testType: validationTemplate.testName,
                status: 'Submitted'
            }).lean();

            if (alreadySubmitted && !isDraft) {
                return sendResponse(
                    res,
                    409,
                    false,
                    `Results for ${sampleId} (${validationTemplate.testName}) have already been submitted (${alreadySubmitted.reportId}).`
                );
            }

            savedReport = await LabReport.create({
                reportId: generateReportId(sampleId),
                ...payload
            });
        }

        const io = req.app.get('io');
        if (io) {
            io.to('role:staff').emit('labReportUpdated', {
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

// PUT /api/smart-forms/reports/:reportId (Staff only)
exports.updateLabReport = async (req, res) => {
    try {
        const existingReport = await LabReport.findOne({ reportId: req.params.reportId });
        if (!existingReport) {
            return sendResponse(res, 404, false, 'Lab report not found.');
        }

        const body = req.body || {};
        const requestedTest = body.testType || existingReport.testType;
        let validationTemplate = existingReport.templateSnapshot;

        if (!validationTemplate || (body.testType && body.testType !== existingReport.testType)) {
            const liveTemplate = await findTemplateByInput(requestedTest);
            if (!liveTemplate) {
                return sendResponse(res, 400, false, 'Invalid or unsupported testType.');
            }
            validationTemplate = buildTemplateSnapshot(liveTemplate);
        }

        const targetStatus =
            body.status === 'Submitted' || existingReport.status === 'Submitted'
                ? 'Submitted'
                : 'Draft';
        const isDraft = targetStatus === 'Draft';

        const rawResults =
            body.results !== undefined ? body.results : existingReport.results;
        const enrichedResults = enrichWithSafeCalculations(validationTemplate, rawResults);
        const validation = validateAndSanitizeResults(validationTemplate, enrichedResults, {
            isDraft
        });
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
        existingReport.testType = validationTemplate.testName;
        existingReport.testCode = validationTemplate.testCode;
        existingReport.sampleType = validationTemplate.sampleType;
        existingReport.templateId = validationTemplate.templateId || existingReport.templateId;
        existingReport.templateVersion = validationTemplate.version || existingReport.templateVersion;
        existingReport.templateSnapshot = validationTemplate;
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
            io.to('role:staff').emit('labReportUpdated', {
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

// DELETE /api/smart-forms/reports/:reportId (Drafts only, Staff only)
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
