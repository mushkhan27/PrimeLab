
const mongoose = require('mongoose');

const sampleSchema = new mongoose.Schema({

    sampleId: {
        type: String,
        required: true,
        unique: true
    },

    patientId: {
        type: String,
        required: true
    },

    patientName: {
        type: String,
        required: true
    },

    testType: {
        type: String,
        required: true
    },

    doctorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Doctor',
        required: true
    },

    status: {
        type: String,
        enum: ['Collected', 'Processing', 'Completed'],
        default: 'Collected'
    },

    source: {
        type: String,
        enum: ['Lab', 'HomeCollection'],
        default: 'Lab'
    },

    homeCollectionBookingId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'HomeCollectionBooking',
        default: null
    }

}, { timestamps: true });

sampleSchema.index({ patientId: 1, createdAt: -1 });

module.exports = mongoose.model('Sample', sampleSchema);
