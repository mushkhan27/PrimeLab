const mongoose = require('mongoose');

const testResultSchema = new mongoose.Schema({
    testType: { type: String, required: true },
    value: { type: Number, required: true },
    date: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model('TestResult', testResultSchema);