const express = require('express');
const router = express.Router();

const chatController = require('../controllers/chatController');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');
const { expressRateLimit } = require('../middleware/rateLimiter');

const staffOnly = requireRole('Technician', 'Manager', 'Owner');
const messageLimiter = expressRateLimit({ maxRequests: 20, windowMs: 30000, scope: 'connect_msg' });

router.get('/quick-replies', verifyToken, staffOnly, chatController.getQuickReplies);
router.get('/conversations', verifyToken, chatController.getConversations);
router.post('/conversations', verifyToken, messageLimiter, chatController.createConversation);
router.get('/conversations/:id/messages', verifyToken, chatController.getConversationMessages);
router.post('/conversations/:id/messages', verifyToken, messageLimiter, chatController.sendMessage);
router.put('/conversations/:id/read', verifyToken, chatController.markRead);
router.put('/conversations/:id/assign', verifyToken, staffOnly, chatController.assignConversation);
router.put('/conversations/:id/status', verifyToken, chatController.updateConversationStatus);

module.exports = router;
