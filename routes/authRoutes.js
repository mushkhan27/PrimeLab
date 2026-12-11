const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { verifyToken } = require('../middleware/authMiddleware');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'primelab_cse471_secret_key';

function createToken(user) {
    return jwt.sign(
        {
            id: user._id,
            name: user.name,
            email: user.email,
            role: user.role
        },
        JWT_SECRET,
        { expiresIn: '7d' }
    );
}

// POST /api/auth/register -> Create a new account
router.post('/register', async (req, res) => {
    try {
        const { name, email, password, role, badgeOrPatientId } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Name, email, and password are required.'
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 6 characters long.'
            });
        }

        const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists.'
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const user = await User.create({
            name: name.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            role: role || 'Technician',
            badgeOrPatientId: badgeOrPatientId || ''
        });

        const token = createToken(user);

        res.status(201).json({
            success: true,
            message: 'Account registered successfully.',
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                badgeOrPatientId: user.badgeOrPatientId
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/auth/login -> Sign in and get JWT token
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email and password are required.'
            });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        const token = createToken(user);

        res.status(200).json({
            success: true,
            message: 'Signed in successfully.',
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                badgeOrPatientId: user.badgeOrPatientId
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET /api/auth/me -> Get current logged-in user profile
router.get('/me', verifyToken, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('-password');
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found.' });
        }
        res.status(200).json({ success: true, user });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST /api/auth/seed-demo -> Create 4 quick demo accounts (password: 123456)
router.post('/seed-demo', async (req, res) => {
    try {
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash('123456', salt);

        const demoAccounts = [
            { name: 'Mushroor Khan (Manager)', email: 'manager@primelab.com', password: hashedPassword, role: 'Manager', badgeOrPatientId: 'MGR-1631' },
            { name: 'Lab Technician', email: 'tech@primelab.com', password: hashedPassword, role: 'Technician', badgeOrPatientId: 'TECH-204' },
            { name: 'Diagnostic Owner', email: 'owner@primelab.com', password: hashedPassword, role: 'Owner', badgeOrPatientId: 'OWN-001' },
            { name: 'Raisha Tasnim (Patient)', email: 'patient@primelab.com', password: hashedPassword, role: 'Patient', badgeOrPatientId: 'P-1940' }
        ];

        for (let i = 0; i < demoAccounts.length; i++) {
            await User.findOneAndUpdate(
                { email: demoAccounts[i].email },
                demoAccounts[i],
                { upsert: true, new: true }
            );
        }

        res.status(200).json({
            success: true,
            message: 'Demo accounts ready (Password for all: 123456).'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;