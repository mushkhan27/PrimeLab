const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'primelab_cse471_secret_key';
const STAFF_ROLES = ['Technician', 'Manager', 'Owner'];

function isStaffRole(role) {
    return STAFF_ROLES.includes(role);
}

/**
 * Extracts and verifies the JWT token from Socket.io handshake auth or headers.
 */
function authenticateSocket(socket, next) {
    try {
        const authToken = socket.handshake?.auth?.token;
        const headerAuth = socket.handshake?.headers?.authorization;
        const bearerToken =
            headerAuth && headerAuth.startsWith('Bearer ')
                ? headerAuth.split(' ')[1]
                : null;
        const token = authToken || bearerToken;

        if (!token) {
            return next(new Error('Authentication required for real-time connection.'));
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        socket.user = decoded;
        return next();
    } catch {
        return next(new Error('Invalid or expired authentication token.'));
    }
}

/**
 * Attaches base user and role rooms on every authenticated Socket.io connection.
 */
function joinBaseRooms(socket) {
    if (!socket.user) return;
    socket.join(`user:${socket.user.id}`);
    if (isStaffRole(socket.user.role)) {
        socket.join('role:staff');
    }
}

module.exports = {
    STAFF_ROLES,
    isStaffRole,
    authenticateSocket,
    joinBaseRooms
};
