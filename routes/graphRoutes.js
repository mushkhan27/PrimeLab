const express = require('express');
const router = express.Router();
const TestResult = require('../models/TestResult');

// Get all results 
router.get('/:testType', async (req, res) => {
    try {
        const results = await TestResult.find({ testType: req.params.testType });
        res.status(200).json({ success: true, data: results });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Add new test result
router.post('/', async (req, res) => {
    try {
        const { testType, value, date } = req.body;
        const newResult = await TestResult.create({ testType, value, date });
        res.status(201).json({ success: true, data: newResult });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Seed the database 
router.post('/seed/demo', async (req, res) => {
    try {
        await TestResult.deleteMany({}); 
        await TestResult.create([
            { testType: 'Cholesterol', date: '01 Nov', value: 240 },
            { testType: 'Cholesterol', date: '15 Nov', value: 225 },
            { testType: 'Cholesterol', date: '01 Dec', value: 210 },
            { testType: 'Blood Sugar (Fasting)', date: '01 Nov', value: 130 },
            { testType: 'Blood Sugar (Fasting)', date: '15 Nov', value: 110 },
            { testType: 'Blood Sugar (Fasting)', date: '01 Dec', value: 95 }
        ]);
        res.status(200).json({ success: true, message: 'Graph database seeded!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;