const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true
        },
        password: {
            type: String,
            required: true,
            minlength: 6
        },
        role: {
            type: String,
            enum: ['Patient', 'Technician', 'Manager', 'Owner', 'Supplier'],
            default: 'Technician'
        },
        badgeOrPatientId: {
            type: String,
            default: ''
        },
        // Supplier profile fields (used when role is 'Supplier')
        companyName: {
            type: String,
            default: '',
            trim: true
        },
        contactPhone: {
            type: String,
            default: '',
            trim: true
        },
        companyAddress: {
            type: String,
            default: '',
            trim: true
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);