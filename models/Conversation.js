const mongoose = require('mongoose');

const CONVERSATION_CATEGORIES = [
    'Test Preparation',
    'Sample Collection',
    'Home Blood Collection',
    'Appointment Enquiry',
    'Laboratory Services',
    'General Support'
];

const CONVERSATION_STATUSES = ['Open', 'In Progress', 'Resolved'];

const conversationSchema = new mongoose.Schema(
    {
        conversationCode: {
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
            default: '',
            trim: true
        },
        patientName: {
            type: String,
            required: true,
            trim: true
        },
        assignedStaffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
            index: true
        },
        assignedStaffName: {
            type: String,
            default: '',
            trim: true
        },
        subject: {
            type: String,
            required: true,
            trim: true,
            maxlength: 160
        },
        category: {
            type: String,
            enum: CONVERSATION_CATEGORIES,
            required: true
        },
        status: {
            type: String,
            enum: CONVERSATION_STATUSES,
            default: 'Open',
            index: true
        },
        linkedBookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'HomeCollectionBooking',
            default: null
        },
        linkedBookingCode: {
            type: String,
            default: '',
            trim: true
        },
        lastMessagePreview: {
            type: String,
            default: '',
            maxlength: 180
        },
        lastMessageAt: {
            type: Date,
            default: Date.now,
            index: true
        },
        lastSenderRole: {
            type: String,
            default: ''
        },
        unreadByPatient: {
            type: Number,
            default: 0,
            min: 0
        },
        unreadByStaff: {
            type: Number,
            default: 0,
            min: 0
        },
        resolvedAt: {
            type: Date,
            default: null
        },
        resolvedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        }
    },
    { timestamps: true }
);

conversationSchema.index({ patientUserId: 1, lastMessageAt: -1 });
conversationSchema.index({ status: 1, category: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
module.exports.CONVERSATION_CATEGORIES = CONVERSATION_CATEGORIES;
module.exports.CONVERSATION_STATUSES = CONVERSATION_STATUSES;
