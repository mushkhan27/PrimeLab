const mongoose = require('mongoose');
const TestTemplate = require('../models/TestTemplate');
const { TEST_FORM_SCHEMAS } = require('../utils/testFormSchemas');

function mapLegacySchemaToTemplate(schema) {
    const parameters = (schema.fields || []).map((field, index) => {
        const isQualitative = field.inputType === 'radio' || field.inputType === 'select';
        const options = Array.isArray(field.options) ? field.options : [];
        const abnormalValues = Array.isArray(field.abnormalValues) ? field.abnormalValues : [];
        const normalValues = isQualitative
            ? options.filter((opt) => !abnormalValues.includes(opt) && opt !== 'Indeterminate')
            : [];

        return {
            key: field.key,
            label: field.label,
            inputType: field.inputType,
            unit: field.unit || '',
            referenceMin: field.min ?? null,
            referenceMax: field.max ?? null,
            referenceText: field.referenceText || '',
            validMin: field.validMin ?? null,
            validMax: field.validMax ?? null,
            required: field.required !== false,
            options,
            normalValues,
            abnormalValues,
            placeholder: field.placeholder || '',
            displayOrder: index + 1,
            helpText: '',
            step: field.step || 'any',
            calculationId: field.key === 'estimatedAvgGlucose' ? 'hba1c_eag' : '',
            warningRules: { warnBelow: null, warnAbove: null, warnMessage: '' }
        };
    });

    const aliases = Array.from(
        new Set([schema.testType, ...(schema.aliases || [])].filter(Boolean))
    );
    if (schema.testCode === 'GLUCOSE' && !aliases.includes('Blood Sugar (Fasting)')) {
        aliases.push('Blood Sugar (Fasting)');
    }

    return {
        testCode: schema.testCode.toUpperCase(),
        testName: schema.testType,
        aliases,
        description: schema.description || '',
        category: schema.category || 'General',
        sampleType: schema.sampleType || 'Blood',
        isActive: true,
        version: 1,
        parameters,
        createdByName: 'Legacy Schema Migration',
        updatedByName: 'Legacy Schema Migration'
    };
}

/**
 * Idempotent migration: transfers all baseline test schemas from utils/testFormSchemas.js
 * into MongoDB TestTemplate without overwriting existing admin-customized templates
 * and without touching LabReport documents.
 */
async function migrateTestTemplates({ logger = console } = {}) {
    let inserted = 0;
    let skipped = 0;

    for (const schema of TEST_FORM_SCHEMAS) {
        const existing = await TestTemplate.findOne({ testCode: schema.testCode.toUpperCase() });
        if (existing) {
            skipped += 1;
            continue;
        }
        await TestTemplate.create(mapLegacySchemaToTemplate(schema));
        inserted += 1;
    }

    logger.log(`[migrateTestTemplates] Completed. Inserted: ${inserted}, Skipped existing: ${skipped}`);
    return { inserted, skipped, totalLegacy: TEST_FORM_SCHEMAS.length };
}

if (require.main === module) {
    require('dotenv').config();
    (async () => {
        if (!process.env.MONGO_URI) {
            console.error('MONGO_URI is required to run migration.');
            process.exit(1);
        }
        try {
            await mongoose.connect(process.env.MONGO_URI);
            await migrateTestTemplates();
            await mongoose.disconnect();
            process.exit(0);
        } catch (error) {
            console.error('Migration failed:', error.message);
            process.exit(1);
        }
    })();
}

module.exports = {
    mapLegacySchemaToTemplate,
    migrateTestTemplates
};
