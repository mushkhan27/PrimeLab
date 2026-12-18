const { authenticateSocket, joinBaseRooms } = require('./socketAuth');
const {
    findAccessibleConversation,
    makeRoomName,
    persistAndBroadcastMessage,
    markConversationAsRead
} = require('../services/chatService');
const { checkRateLimit } = require('../middleware/rateLimiter');

/**
 * Registers authenticated Socket.io middleware and private room handlers for
 * Sample Tracker, Smart Forms, PrimeLab Connect, and Home Blood Collection.
 */
function registerSocketHandlers(io) {
    io.use(authenticateSocket);

    io.on('connection', (socket) => {
        joinBaseRooms(socket);

        // Join an authorized private conversation room
        socket.on('chat:join', async (payload = {}, ack) => {
            try {
                const conversation = await findAccessibleConversation(
                    payload.conversationId,
                    socket.user
                );
                const room = makeRoomName(conversation._id);
                await socket.join(room);
                if (typeof ack === 'function') {
                    ack({ ok: true, room });
                }
            } catch (error) {
                if (typeof ack === 'function') {
                    ack({ ok: false, message: error.message });
                }
            }
        });

        socket.on('chat:leave', async (payload = {}) => {
            if (payload.conversationId) {
                await socket.leave(makeRoomName(payload.conversationId));
            }
        });

        // Persist message to MongoDB before broadcasting to private room
        socket.on('chat:send', async (payload = {}, ack) => {
            try {
                const rate = checkRateLimit(`sock_msg:${socket.user.id}`, 20, 30000);
                if (!rate.allowed) {
                    if (typeof ack === 'function') {
                        ack({ ok: false, message: 'Rate limit exceeded. Please wait briefly.' });
                    }
                    return;
                }

                const result = await persistAndBroadcastMessage({
                    conversationId: payload.conversationId,
                    user: socket.user,
                    content: payload.content,
                    clientMessageId: payload.clientMessageId,
                    io
                });

                if (typeof ack === 'function') {
                    ack({ ok: true, data: result });
                }
            } catch (error) {
                if (typeof ack === 'function') {
                    ack({ ok: false, message: error.message });
                }
            }
        });

        socket.on('chat:typing', async (payload = {}) => {
            try {
                if (!payload.conversationId) return;
                const conversation = await findAccessibleConversation(
                    payload.conversationId,
                    socket.user
                );
                socket.to(makeRoomName(conversation._id)).emit('chat:typing', {
                    conversationId: String(conversation._id),
                    senderName: socket.user.name,
                    senderRole: socket.user.role,
                    isTyping: Boolean(payload.isTyping)
                });
            } catch {
                // Silently ignore unauthorized typing notifications
            }
        });

        socket.on('chat:markRead', async (payload = {}, ack) => {
            try {
                if (!payload.conversationId) return;
                const conversation = await markConversationAsRead({
                    conversationId: payload.conversationId,
                    user: socket.user,
                    io
                });
                if (typeof ack === 'function') {
                    ack({ ok: true, conversation });
                }
            } catch (error) {
                if (typeof ack === 'function') {
                    ack({ ok: false, message: error.message });
                }
            }
        });
    });
}

module.exports = { registerSocketHandlers };
