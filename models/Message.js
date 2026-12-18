const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
    {
        conversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Conversation',
            required: true,
            index: true
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },
        senderName: {
            type: String,
            required: true,
            trim: true
        },
        senderRole: {
            type: String,
            enum: ['Patient', 'Technician', 'Manager', 'Owner'],
            required: true
        },
        content: {
            type: String,
            required: true,
            trim: true,
            minlength: 1,
            maxlength: 2000
        },
        clientMessageId: {
            type: String,
            trim: true
        },
        readByPatient: {
            type: Boolean,
            default: false
        },
        readByStaff: {
            type: Boolean,
            default: false
        },
        readAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index(
    { conversationId: 1, senderId: 1, clientMessageId: 1 },
    {
        unique: true,
        partialFilterExpression: { clientMessageId: { $type: 'string' } }
    }
);

module.exports = mongoose.model('Message', messageSchema);
