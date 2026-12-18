const { isSupportedCalculationId } = require('./calculationRegistry');

const ALLOWED_INPUT_TYPES = ['number', 'text', 'select', 'radio'];

function toOptionalNumber(value) {
    if (value === undefined || value === null || String(value).trim() === '') {
        return null;
    }
    const num = Number(value);
    return Number.isFinite(num) ? num : NaN;
}

function toStringList(value) {
    if (Array.isArray(value)) {
        return value.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof value === 'string') {
        return value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return [];
}

/**
 * Validates and normalizes an administrator-submitted TestTemplate payload
 * before saving to MongoDB.
 */
function validateAndNormalizeTemplate(rawPayload = {}) {
    const testCode = String(rawPayload.testCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
    const testName = String(rawPayload.testName || rawPayload.testType || '').trim();
    const category = String(rawPayload.category || 'General').trim();
    const sampleType = String(rawPayload.sampleType || 'Blood').trim();
    const description = String(rawPayload.description || '').trim();
    const aliases = Array.from(
        new Set([testName, ...toStringList(rawPayload.aliases)].filter(Boolean))
    );
    const isActive = rawPayload.isActive === undefined ? true : Boolean(rawPayload.isActive);

    if (!testCode || testCode.length < 2) {
        return { ok: false, message: 'A valid testCode (at least 2 alphanumeric characters) is required.' };
    }
    if (!testName) {
        return { ok: false, message: 'testName is required.' };
    }
    if (!category) {
        return { ok: false, message: 'category is required.' };
    }
    if (!sampleType) {
        return { ok: false, message: 'sampleType is required.' };
    }

    const rawParams = Array.isArray(rawPayload.parameters)
        ? rawPayload.parameters
        : Array.isArray(rawPayload.fields)
          ? rawPayload.fields
          : [];

    if (rawParams.length === 0) {
        return { ok: false, message: 'At least one test parameter is required.' };
    }

    const seenKeys = new Set();
    const normalizedParams = [];

    for (let index = 0; index < rawParams.length; index++) {
        const param = rawParams[index] || {};
        const key = String(param.key || '').trim();
        const label = String(param.label || '').trim();
        const inputType = String(param.inputType || '').trim();

        if (!key || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
            return {
                ok: false,
                message: `Parameter #${index + 1} key must start with a letter and use only letters, numbers, or underscores.`
            };
        }
        if (seenKeys.has(key)) {
            return { ok: false, message: `Duplicate parameter key "${key}" within the same template.` };
        }
        seenKeys.add(key);

        if (!label) {
            return { ok: false, message: `Parameter "${key}" requires a display label.` };
        }
        if (!ALLOWED_INPUT_TYPES.includes(inputType)) {
            return {
                ok: false,
                message: `Parameter "${label}" has unsupported inputType "${inputType}". Allowed: ${ALLOWED_INPUT_TYPES.join(', ')}.`
            };
        }

        const referenceMin = toOptionalNumber(param.referenceMin ?? param.min);
        const referenceMax = toOptionalNumber(param.referenceMax ?? param.max);
        const validMin = toOptionalNumber(param.validMin);
        const validMax = toOptionalNumber(param.validMax);

        if (
            Number.isNaN(referenceMin) ||
            Number.isNaN(referenceMax) ||
            Number.isNaN(validMin) ||
            Number.isNaN(validMax)
        ) {
            return { ok: false, message: `Parameter "${label}" has invalid numeric range values.` };
        }

        if (referenceMin !== null && referenceMax !== null && referenceMin > referenceMax) {
            return {
                ok: false,
                message: `Parameter "${label}": referenceMin cannot exceed referenceMax.`
            };
        }
        if (validMin !== null && validMax !== null && validMin > validMax) {
            return {
                ok: false,
                message: `Parameter "${label}": validMin cannot exceed validMax.`
            };
        }

        const options = toStringList(param.options);
        let normalValues = toStringList(param.normalValues);
        let abnormalValues = toStringList(param.abnormalValues);

        if (inputType === 'radio' || inputType === 'select') {
            if (options.length === 0) {
                return {
                    ok: false,
                    message: `Parameter "${label}" (${inputType}) requires at least one option.`
                };
            }
            normalValues = normalValues.filter((val) => options.includes(val));
            abnormalValues = abnormalValues.filter((val) => options.includes(val));
        }

        const calculationId = String(param.calculationId || '').trim();
        if (calculationId && !isSupportedCalculationId(calculationId)) {
            return {
                ok: false,
                message: `Parameter "${label}" references unsupported calculationId "${calculationId}".`
            };
        }

        const rawWarn = param.warningRules || {};
        const warnBelow = toOptionalNumber(rawWarn.warnBelow);
        const warnAbove = toOptionalNumber(rawWarn.warnAbove);
        if (Number.isNaN(warnBelow) || Number.isNaN(warnAbove)) {
            return { ok: false, message: `Parameter "${label}" has invalid warning rule bounds.` };
        }

        const unit = String(param.unit || '').trim();
        let referenceText = String(param.referenceText || '').trim();
        if (!referenceText && inputType === 'number') {
            if (referenceMin !== null && referenceMax !== null) {
                referenceText = `${referenceMin} - ${referenceMax}${unit ? ` ${unit}` : ''}`;
            } else if (referenceMax !== null) {
                referenceText = `< ${referenceMax}${unit ? ` ${unit}` : ''}`;
            } else if (referenceMin !== null) {
                referenceText = `> ${referenceMin}${unit ? ` ${unit}` : ''}`;
            }
        }

        normalizedParams.push({
            key,
            label,
            inputType,
            unit,
            referenceMin,
            referenceMax,
            referenceText,
            validMin,
            validMax,
            required: param.required === undefined ? true : Boolean(param.required),
            options,
            normalValues,
            abnormalValues,
            placeholder: String(param.placeholder || '').trim(),
            displayOrder: Number.isFinite(Number(param.displayOrder))
                ? Number(param.displayOrder)
                : index + 1,
            helpText: String(param.helpText || '').trim(),
            step: String(param.step || 'any').trim() || 'any',
            calculationId,
            warningRules: {
                warnBelow,
                warnAbove,
                warnMessage: String(rawWarn.warnMessage || '').trim()
            }
        });
    }

    normalizedParams.sort((a, b) => a.displayOrder - b.displayOrder);

    return {
        ok: true,
        data: {
            testCode,
            testName,
            aliases,
            description,
            category,
            sampleType,
            isActive,
            parameters: normalizedParams
        }
    };
}

/**
 * Formats a MongoDB TestTemplate (or historical snapshot) into a consistent API object
 * exposing both canonical template keys (testName, parameters) and legacy aliases (testType, fields).
 */
function formatTemplateForClient(template) {
    if (!template) return null;
    const plain = typeof template.toObject === 'function' ? template.toObject() : template;
    const sortedParams = [...(plain.parameters || [])].sort(
        (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)
    );

    return {
        _id: plain._id || plain.templateId || null,
        templateId: plain._id || plain.templateId || null,
        testCode: plain.testCode,
        testName: plain.testName,
        testType: plain.testName,
        aliases: plain.aliases || [],
        description: plain.description || '',
        category: plain.category || 'General',
        sampleType: plain.sampleType || 'Blood',
        isActive: plain.isActive !== false,
        version: plain.version || 1,
        createdByName: plain.createdByName || 'System',
        updatedByName: plain.updatedByName || 'System',
        createdAt: plain.createdAt || null,
        updatedAt: plain.updatedAt || null,
        parameters: sortedParams,
        fields: sortedParams
    };
}

/**
 * Creates a self-contained snapshot stored on LabReport so future template edits
 * never alter historical report reference ranges, units, or parameter labels.
 */
function buildTemplateSnapshot(template) {
    const formatted = formatTemplateForClient(template);
    if (!formatted) return null;
    return {
        templateId: formatted._id,
        testCode: formatted.testCode,
        testName: formatted.testName,
        category: formatted.category,
        sampleType: formatted.sampleType,
        version: formatted.version,
        parameters: formatted.parameters
    };
}

/**
 * Validates and sanitizes laboratory results strictly against a MongoDB TestTemplate
 * (or historical LabReport templateSnapshot).
 * Distinguishes hard entry limits (validMin/validMax) from clinical reference ranges
 * (referenceMin/referenceMax) so clinically possible abnormal values are flagged, not rejected.
 */
function validateAndSanitizeResults(template, rawResults, { isDraft = false } = {}) {
    if (!template || !Array.isArray(template.parameters || template.fields)) {
        return { ok: false, message: 'No valid test template available for validation.' };
    }

    if (
        rawResults !== undefined &&
        (typeof rawResults !== 'object' || rawResults === null || Array.isArray(rawResults))
    ) {
        return { ok: false, message: 'results must be a JSON object.' };
    }

    const params = [...(template.parameters || template.fields)].sort(
        (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)
    );
    const input = rawResults || {};
    const allowedMap = new Map(params.map((p) => [p.key, p]));

    for (const key of Object.keys(input)) {
        if (!allowedMap.has(key)) {
            return {
                ok: false,
                message: `Field "${key}" is not allowed for ${template.testName || template.testType}.`
            };
        }
    }

    const sanitizedResults = {};
    const fieldUnits = {};
    const referenceRanges = {};
    const abnormalFlags = [];
    const warnings = [];

    for (const param of params) {
        if (param.unit) {
            fieldUnits[param.key] = param.unit;
        }
        if (param.referenceText) {
            referenceRanges[param.key] = param.referenceText;
        }

        const rawValue = input[param.key];
        const isEmpty = rawValue === undefined || rawValue === null || String(rawValue).trim() === '';

        if (isEmpty) {
            if (!isDraft && param.required) {
                return {
                    ok: false,
                    message: `${param.label} is required to submit ${template.testName || template.testType}.`
                };
            }
            continue;
        }

        if (param.inputType === 'radio' || param.inputType === 'select') {
            const matchedOption = (param.options || []).find(
                (opt) => opt.toLowerCase() === String(rawValue).trim().toLowerCase()
            );
            if (!matchedOption) {
                return {
                    ok: false,
                    message: `Invalid value for ${param.label}. Expected one of: ${(param.options || []).join(', ')}.`
                };
            }
            sanitizedResults[param.key] = matchedOption;

            const isExplicitAbnormal = (param.abnormalValues || []).includes(matchedOption);
            const hasNormalList = Array.isArray(param.normalValues) && param.normalValues.length > 0;
            const isOutsideNormal = hasNormalList && !param.normalValues.includes(matchedOption);

            if (isExplicitAbnormal || isOutsideNormal) {
                abnormalFlags.push({
                    key: param.key,
                    label: param.label,
                    value: matchedOption,
                    flag: matchedOption,
                    referenceText: param.referenceText || ''
                });
            }
        } else if (param.inputType === 'number') {
            const numericValue = Number(rawValue);
            if (!Number.isFinite(numericValue)) {
                return {
                    ok: false,
                    message: `${param.label} must be a valid number.`
                };
            }

            if (param.validMin !== null && param.validMin !== undefined && numericValue < param.validMin) {
                return {
                    ok: false,
                    message: `${param.label} (${numericValue}) is below valid entry limit (${param.validMin}).`
                };
            }
            if (param.validMax !== null && param.validMax !== undefined && numericValue > param.validMax) {
                return {
                    ok: false,
                    message: `${param.label} (${numericValue}) exceeds valid entry limit (${param.validMax}).`
                };
            }

            sanitizedResults[param.key] = numericValue;

            if (
                param.referenceMin !== null &&
                param.referenceMin !== undefined &&
                numericValue < param.referenceMin
            ) {
                abnormalFlags.push({
                    key: param.key,
                    label: param.label,
                    value: numericValue,
                    flag: 'Low',
                    referenceText: param.referenceText || ''
                });
            } else if (
                param.referenceMax !== null &&
                param.referenceMax !== undefined &&
                numericValue > param.referenceMax
            ) {
                abnormalFlags.push({
                    key: param.key,
                    label: param.label,
                    value: numericValue,
                    flag: 'High',
                    referenceText: param.referenceText || ''
                });
            }

            const rules = param.warningRules || {};
            if (
                (rules.warnBelow !== null && rules.warnBelow !== undefined && numericValue < rules.warnBelow) ||
                (rules.warnAbove !== null && rules.warnAbove !== undefined && numericValue > rules.warnAbove)
            ) {
                warnings.push({
                    key: param.key,
                    label: param.label,
                    value: numericValue,
                    message:
                        rules.warnMessage ||
                        `${param.label} (${numericValue}) triggered a configured review warning.`
                });
            }
        } else {
            sanitizedResults[param.key] = String(rawValue).trim();
        }
    }

    return {
        ok: true,
        sanitizedResults,
        fieldUnits,
        referenceRanges,
        abnormalFlags,
        warnings
    };
}

module.exports = {
    ALLOWED_INPUT_TYPES,
    validateAndNormalizeTemplate,
    formatTemplateForClient,
    buildTemplateSnapshot,
    validateAndSanitizeResults
};
