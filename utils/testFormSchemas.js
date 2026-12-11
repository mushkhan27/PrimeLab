// Canonical registry of dynamic medical test schemas for Smart Input Forms (Moumita - Module 2).
// Single source of truth used by both backend validation and frontend dynamic form rendering.

const TEST_FORM_SCHEMAS = [
    {
        testType: 'Dengue Test',
        testCode: 'DENGUE',
        aliases: ['Dengue', 'Dengue Test', 'Dengue NS1/IgM/IgG'],
        category: 'Serology',
        sampleType: 'Blood',
        description: 'Serological screening for Dengue NS1 Antigen, IgM, and IgG antibodies.',
        fields: [
            {
                key: 'ns1Antigen',
                label: 'NS1 Antigen',
                inputType: 'radio',
                required: true,
                options: ['Positive', 'Negative', 'Indeterminate'],
                abnormalValues: ['Positive'],
                referenceText: 'Expected: Negative'
            },
            {
                key: 'dengueIgM',
                label: 'Dengue IgM',
                inputType: 'radio',
                required: true,
                options: ['Positive', 'Negative', 'Indeterminate'],
                abnormalValues: ['Positive'],
                referenceText: 'Expected: Negative'
            },
            {
                key: 'dengueIgG',
                label: 'Dengue IgG',
                inputType: 'radio',
                required: true,
                options: ['Positive', 'Negative', 'Indeterminate'],
                abnormalValues: ['Positive'],
                referenceText: 'Expected: Negative'
            }
        ]
    },
    {
        testType: 'CBC Test',
        testCode: 'CBC',
        aliases: ['CBC', 'CBC Test', 'Complete Blood Count'],
        category: 'Hematology',
        sampleType: 'Blood',
        description: 'Complete Blood Count measuring haemoglobin, white/red cells, platelets, and indices.',
        fields: [
            {
                key: 'haemoglobin',
                label: 'Haemoglobin (Hb)',
                inputType: 'number',
                required: true,
                unit: 'g/dL',
                step: '0.1',
                min: 12.0,
                max: 17.5,
                validMin: 1,
                validMax: 25,
                placeholder: 'e.g. 14.2',
                referenceText: '12.0 - 17.5 g/dL'
            },
            {
                key: 'wbcCount',
                label: 'WBC Count',
                inputType: 'number',
                required: true,
                unit: '×10⁹/L',
                step: '0.1',
                min: 4.0,
                max: 11.0,
                validMin: 0.1,
                validMax: 200,
                placeholder: 'e.g. 6.2',
                referenceText: '4.0 - 11.0 ×10⁹/L'
            },
            {
                key: 'rbcCount',
                label: 'RBC Count',
                inputType: 'number',
                required: true,
                unit: '×10¹²/L',
                step: '0.1',
                min: 4.2,
                max: 5.9,
                validMin: 0.5,
                validMax: 12,
                placeholder: 'e.g. 4.8',
                referenceText: '4.2 - 5.9 ×10¹²/L'
            },
            {
                key: 'plateletCount',
                label: 'Platelet Count',
                inputType: 'number',
                required: false,
                unit: '×10⁹/L',
                step: '1',
                min: 150,
                max: 450,
                validMin: 5,
                validMax: 2000,
                placeholder: 'e.g. 250',
                referenceText: '150 - 450 ×10⁹/L'
            },
            {
                key: 'haematocrit',
                label: 'Haematocrit (Hct)',
                inputType: 'number',
                required: true,
                unit: '%',
                step: '0.1',
                min: 36,
                max: 50,
                validMin: 5,
                validMax: 80,
                placeholder: 'e.g. 42',
                referenceText: '36 - 50 %'
            },
            {
                key: 'mcv',
                label: 'MCV',
                inputType: 'number',
                required: false,
                unit: 'fL',
                step: '0.1',
                min: 80,
                max: 100,
                validMin: 30,
                validMax: 160,
                placeholder: 'e.g. 88',
                referenceText: '80 - 100 fL'
            }
        ]
    },
    {
        testType: 'Blood Sugar',
        testCode: 'GLUCOSE',
        aliases: ['Blood Sugar', 'Blood Sugar Test', 'Glucose', 'Fasting Blood Sugar'],
        category: 'Biochemistry',
        sampleType: 'Blood',
        description: 'Fasting and post-prandial blood glucose measurements.',
        fields: [
            {
                key: 'fastingBloodGlucose',
                label: 'Fasting Blood Glucose',
                inputType: 'number',
                required: true,
                unit: 'mg/dL',
                step: '0.1',
                min: 70,
                max: 100,
                validMin: 20,
                validMax: 800,
                placeholder: 'e.g. 94',
                referenceText: '70 - 100 mg/dL'
            },
            {
                key: 'postPrandialGlucose',
                label: 'Post-Prandial Glucose (2hr)',
                inputType: 'number',
                required: false,
                unit: 'mg/dL',
                step: '0.1',
                min: 70,
                max: 140,
                validMin: 20,
                validMax: 1000,
                placeholder: 'e.g. 125',
                referenceText: '< 140 mg/dL'
            }
        ]
    },
    {
        testType: 'Lipid Profile',
        testCode: 'LIPID',
        aliases: ['Lipid Profile', 'Cholesterol', 'Lipid Panel'],
        category: 'Biochemistry',
        sampleType: 'Serum',
        description: 'Serum cholesterol, LDL, HDL, and triglycerides panel.',
        fields: [
            {
                key: 'totalCholesterol',
                label: 'Total Cholesterol',
                inputType: 'number',
                required: true,
                unit: 'mg/dL',
                step: '1',
                min: 0,
                max: 200,
                validMin: 20,
                validMax: 1000,
                placeholder: 'e.g. 185',
                referenceText: '< 200 mg/dL'
            },
            {
                key: 'ldlCholesterol',
                label: 'LDL Cholesterol',
                inputType: 'number',
                required: true,
                unit: 'mg/dL',
                step: '1',
                min: 0,
                max: 100,
                validMin: 10,
                validMax: 800,
                placeholder: 'e.g. 92',
                referenceText: '< 100 mg/dL'
            },
            {
                key: 'hdlCholesterol',
                label: 'HDL Cholesterol',
                inputType: 'number',
                required: true,
                unit: 'mg/dL',
                step: '1',
                min: 40,
                max: 120,
                validMin: 5,
                validMax: 250,
                placeholder: 'e.g. 52',
                referenceText: '> 40 mg/dL'
            },
            {
                key: 'triglycerides',
                label: 'Triglycerides',
                inputType: 'number',
                required: true,
                unit: 'mg/dL',
                step: '1',
                min: 0,
                max: 150,
                validMin: 10,
                validMax: 2000,
                placeholder: 'e.g. 130',
                referenceText: '< 150 mg/dL'
            }
        ]
    },
    {
        testType: 'HbA1c',
        testCode: 'HBA1C',
        aliases: ['HbA1c', 'Glycated Haemoglobin'],
        category: 'Biochemistry',
        sampleType: 'Blood',
        description: '3-month average blood glucose control indicator.',
        fields: [
            {
                key: 'hba1cLevel',
                label: 'HbA1c Level',
                inputType: 'number',
                required: true,
                unit: '%',
                step: '0.1',
                min: 4.0,
                max: 5.6,
                validMin: 2,
                validMax: 20,
                placeholder: 'e.g. 5.4',
                referenceText: '4.0 - 5.6 %'
            },
            {
                key: 'estimatedAvgGlucose',
                label: 'Estimated Average Glucose (eAG)',
                inputType: 'number',
                required: false,
                unit: 'mg/dL',
                step: '1',
                min: 68,
                max: 114,
                validMin: 30,
                validMax: 600,
                placeholder: 'e.g. 108',
                referenceText: '68 - 114 mg/dL'
            }
        ]
    },
    {
        testType: 'Thyroid Panel',
        testCode: 'THYROID',
        aliases: ['Thyroid Panel', 'Thyroid Function Test', 'TFT'],
        category: 'Endocrinology',
        sampleType: 'Serum',
        description: 'Thyroid stimulating hormone (TSH) and free thyroid hormone levels.',
        fields: [
            {
                key: 'tsh',
                label: 'TSH',
                inputType: 'number',
                required: true,
                unit: 'mIU/L',
                step: '0.01',
                min: 0.4,
                max: 4.0,
                validMin: 0.001,
                validMax: 200,
                placeholder: 'e.g. 2.1',
                referenceText: '0.4 - 4.0 mIU/L'
            },
            {
                key: 'freeT4',
                label: 'Free T4',
                inputType: 'number',
                required: true,
                unit: 'ng/dL',
                step: '0.01',
                min: 0.8,
                max: 1.8,
                validMin: 0.05,
                validMax: 20,
                placeholder: 'e.g. 1.25',
                referenceText: '0.8 - 1.8 ng/dL'
            },
            {
                key: 'freeT3',
                label: 'Free T3',
                inputType: 'number',
                required: false,
                unit: 'pg/mL',
                step: '0.1',
                min: 2.3,
                max: 4.2,
                validMin: 0.2,
                validMax: 30,
                placeholder: 'e.g. 3.1',
                referenceText: '2.3 - 4.2 pg/mL'
            }
        ]
    }
];

function resolveTestSchema(testTypeInput) {
    if (!testTypeInput) {
        return null;
    }

    const normalized = String(testTypeInput).trim().toLowerCase();

    return (
        TEST_FORM_SCHEMAS.find(
            (schema) =>
                schema.testType.toLowerCase() === normalized ||
                schema.testCode.toLowerCase() === normalized ||
                schema.aliases.some((alias) => alias.toLowerCase() === normalized)
        ) || null
    );
}

function validateAndSanitizeResults(schema, rawResults, { isDraft = false } = {}) {
    if (!schema) {
        return { ok: false, message: 'Unsupported testType selected.' };
    }

    if (rawResults !== undefined && (typeof rawResults !== 'object' || rawResults === null || Array.isArray(rawResults))) {
        return { ok: false, message: 'results must be a JSON object.' };
    }

    const input = rawResults || {};
    const allowedFieldMap = new Map(schema.fields.map((field) => [field.key, field]));

    // Enforce strict schema isolation: reject fields belonging to other medical tests
    for (const key of Object.keys(input)) {
        if (!allowedFieldMap.has(key)) {
            return {
                ok: false,
                message: `Field "${key}" is not allowed for ${schema.testType}.`
            };
        }
    }

    const sanitizedResults = {};
    const fieldUnits = {};
    const referenceRanges = {};
    const abnormalFlags = [];

    for (const field of schema.fields) {
        if (field.unit) {
            fieldUnits[field.key] = field.unit;
        }
        if (field.referenceText) {
            referenceRanges[field.key] = field.referenceText;
        }

        const rawValue = input[field.key];
        const isEmpty = rawValue === undefined || rawValue === null || String(rawValue).trim() === '';

        if (isEmpty) {
            if (!isDraft && field.required) {
                return {
                    ok: false,
                    message: `${field.label} is required to submit ${schema.testType}.`
                };
            }
            continue;
        }

        if (field.inputType === 'radio') {
            const matchedOption = field.options.find(
                (opt) => opt.toLowerCase() === String(rawValue).trim().toLowerCase()
            );
            if (!matchedOption) {
                return {
                    ok: false,
                    message: `Invalid value for ${field.label}. Expected one of: ${field.options.join(', ')}.`
                };
            }
            sanitizedResults[field.key] = matchedOption;

            if (field.abnormalValues && field.abnormalValues.includes(matchedOption)) {
                abnormalFlags.push({
                    key: field.key,
                    label: field.label,
                    value: matchedOption,
                    flag: matchedOption,
                    referenceText: field.referenceText || ''
                });
            }
        } else if (field.inputType === 'number') {
            const numericValue = Number(rawValue);
            if (!Number.isFinite(numericValue)) {
                return {
                    ok: false,
                    message: `${field.label} must be a valid number.`
                };
            }
            if (field.validMin !== undefined && numericValue < field.validMin) {
                return {
                    ok: false,
                    message: `${field.label} (${numericValue}) is below physiological minimum (${field.validMin}).`
                };
            }
            if (field.validMax !== undefined && numericValue > field.validMax) {
                return {
                    ok: false,
                    message: `${field.label} (${numericValue}) exceeds physiological maximum (${field.validMax}).`
                };
            }

            sanitizedResults[field.key] = numericValue;

            if (field.min !== undefined && numericValue < field.min) {
                abnormalFlags.push({
                    key: field.key,
                    label: field.label,
                    value: numericValue,
                    flag: 'Low',
                    referenceText: field.referenceText || ''
                });
            } else if (field.max !== undefined && numericValue > field.max) {
                abnormalFlags.push({
                    key: field.key,
                    label: field.label,
                    value: numericValue,
                    flag: 'High',
                    referenceText: field.referenceText || ''
                });
            }
        } else {
            sanitizedResults[field.key] = String(rawValue).trim();
        }
    }

    return {
        ok: true,
        sanitizedResults,
        fieldUnits,
        referenceRanges,
        abnormalFlags
    };
}

module.exports = {
    TEST_FORM_SCHEMAS,
    resolveTestSchema,
    validateAndSanitizeResults
};
