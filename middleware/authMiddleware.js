const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'primelab_cse471_secret_key';

// 1. Verify that the request has a valid JWT token
function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Access denied. No authentication token provided.'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: 'Invalid or expired token. Please sign in again.'
        });
    }
}

// 2. Check if the logged-in user's role is allowed to access the route
function requireRole(...allowedRoles) {
    return function (req, res, next) {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'User not authenticated.'
            });
        }

        let isAllowed = false;
        for (let i = 0; i < allowedRoles.length; i++) {
            if (req.user.role === allowedRoles[i]) {
                isAllowed = true;
                break;
            }
        }

        if (!isAllowed) {
            return res.status(403).json({
                success: false,
                message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`
            });
        }

        next();
    };
}

module.exports = { verifyToken, requireRole };