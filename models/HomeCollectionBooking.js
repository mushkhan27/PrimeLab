const mongoose = require('mongoose');

const BOOKING_STATUSES = [
    'Requested',
    'Confirmed',
    'Assigned',
    'On the Way',
    'Arrived',
    'Collected',
    'Cancelled',
    'Declined'
];

const TIME_SLOTS = [
    '07:00 AM - 09:00 AM',
    '09:00 AM - 11:00 AM',
    '11:00 AM - 01:00 PM',
    '03:00 PM - 05:00 PM',
    '05:00 PM - 07:00 PM'
];

const statusHistorySchema = new mongoose.Schema(
    {
        status: { type: String, required: true },
        changedByName: { type: String, default: '' },
        changedByRole: { type: String, default: '' },
        note: { type: String, default: '' },
        changedAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const linkedSampleSchema = new mongoose.Schema(
    {
        sampleId: { type: String, required: true },
        testType: { type: String, required: true },
        createdAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const homeCollectionBookingSchema = new mongoose.Schema(
    {
        bookingCode: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        patientUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true
        },
        patientId: {
            type: String,
            required: true,
            trim: true
        },
        patientName: {
            type: String,
            required: true,
            trim: true
        },
        contactPhone: {
            type: String,
            required: true,
            trim: true
        },
        selectedTests: {
            type: [String],
            required: true,
            validate: {
                validator: (arr) => Array.isArray(arr) && arr.length > 0,
                message: 'At least one laboratory test must be selected.'
            }
        },
        doctorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Doctor',
            default: null
        },
        address: {
            formattedAddress: { type: String, required: true, trim: true },
            area: { type: String, default: '', trim: true },
            landmark: { type: String, default: '', trim: true }
        },
        location: {
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            placeId: { type: String, default: '' },
            source: { type: String, default: 'manual' }
        },
        preferredDate: {
            type: String,
            required: true,
            trim: true
        },
        preferredTimeSlot: {
            type: String,
            enum: TIME_SLOTS,
            required: true
        },
        collectionInstructions: {
            type: String,
            default: '',
            trim: true,
            maxlength: 500
        },
        status: {
            type: String,
            enum: BOOKING_STATUSES,
            default: 'Requested',
            index: true
        },
        assignedCollectorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        assignedCollectorName: {
            type: String,
            default: '',
            trim: true
        },
        routeInfo: {
            available: { type: Boolean, default: false },
            originAddress: { type: String, default: '' },
            distanceText: { type: String, default: '' },
            distanceMeters: { type: Number, default: null },
            durationText: { type: String, default: '' },
            durationSeconds: { type: Number, default: null },
            encodedPolyline: { type: String, default: '' },
            calculatedAt: { type: Date, default: null },
            errorNote: { type: String, default: '' }
        },
        linkedSamples: {
            type: [linkedSampleSchema],
            default: []
        },
        samplesRegistered: {
            type: Boolean,
            default: false
        },
        linkedConversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Conversation',
            default: null
        },
        declineOrCancelReason: {
            type: String,
            default: '',
            trim: true
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: []
        }
    },
    { timestamps: true }
);

homeCollectionBookingSchema.index({ patientUserId: 1, createdAt: -1 });
homeCollectionBookingSchema.index({ status: 1, preferredDate: 1 });

module.exports = mongoose.model('HomeCollectionBooking', homeCollectionBookingSchema);
module.exports.BOOKING_STATUSES = BOOKING_STATUSES;
module.exports.TIME_SLOTS = TIME_SLOTS;
