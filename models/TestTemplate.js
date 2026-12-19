const mongoose = require('mongoose');

const warningRuleSchema = new mongoose.Schema(
    {
        warnBelow: { type: Number, default: null },
        warnAbove: { type: Number, default: null },
        warnMessage: { type: String, default: '', trim: true }
    },
    { _id: false }
);

const parameterSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, trim: true },
        label: { type: String, required: true, trim: true },
        inputType: {
            type: String,
            enum: ['number', 'text', 'select', 'radio'],
            required: true
        },
        unit: { type: String, default: '', trim: true },
        referenceMin: { type: Number, default: null },
        referenceMax: { type: Number, default: null },
        referenceText: { type: String, default: '', trim: true },
        validMin: { type: Number, default: null },
        validMax: { type: Number, default: null },
        required: { type: Boolean, default: true },
        options: { type: [String], default: [] },
        normalValues: { type: [String], default: [] },
        abnormalValues: { type: [String], default: [] },
        placeholder: { type: String, default: '', trim: true },
        displayOrder: { type: Number, default: 0 },
        helpText: { type: String, default: '', trim: true },
        step: { type: String, default: 'any', trim: true },
        calculationId: { type: String, default: '', trim: true },
        warningRules: { type: warningRuleSchema, default: () => ({}) }
    },
    { _id: false }
);

const testTemplateSchema = new mongoose.Schema(
    {
        testCode: {
            type: String,
            required: true,
            unique: true,
            uppercase: true,
            trim: true,
            index: true
        },
        testName: {
            type: String,
            required: true,
            trim: true,
            index: true
        },
        aliases: {
            type: [String],
            default: []
        },
        description: {
            type: String,
            default: '',
            trim: true
        },
        category: {
            type: String,
            required: true,
            trim: true,
            default: 'General'
        },
        sampleType: {
            type: String,
            required: true,
            trim: true,
            default: 'Blood'
        },
        isActive: {
            type: Boolean,
            default: true,
            index: true
        },
        version: {
            type: Number,
            default: 1,
            min: 1
        },
        parameters: {
            type: [parameterSchema],
            required: true,
            validate: {
                validator: function (params) {
                    if (!Array.isArray(params) || params.length === 0) {
                        return false;
                    }
                    const keys = new Set();
                    for (const param of params) {
                        if (!param.key || keys.has(param.key)) {
                            return false;
                        }
                        keys.add(param.key);
                    }
                    return true;
                },
                message: 'Test template must have at least one parameter with unique keys.'
            }
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        createdByName: {
            type: String,
            default: 'System'
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        updatedByName: {
            type: String,
            default: 'System'
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('TestTemplate', testTemplateSchema);
