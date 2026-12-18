// Lightweight sliding-window rate limiter shared between HTTP endpoints and Socket.io events.

const buckets = new Map();

function checkRateLimit(key, maxRequests = 20, windowMs = 30000) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = buckets.get(key) || [];
    const recent = timestamps.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
        buckets.set(key, recent);
        return { allowed: false, retryAfterMs: recent[0] + windowMs - now };
    }

    recent.push(now);
    buckets.set(key, recent);

    if (buckets.size > 2000) {
        for (const [entryKey, list] of buckets.entries()) {
            if (!list.length || list[list.length - 1] <= cutoff) {
                buckets.delete(entryKey);
            }
        }
    }

    return { allowed: true, retryAfterMs: 0 };
}

function expressRateLimit({ maxRequests = 20, windowMs = 30000, scope = 'connect' } = {}) {
    return (req, res, next) => {
        const identity = req.user?.id || req.ip || 'anon';
        const result = checkRateLimit(`${scope}:${identity}`, maxRequests, windowMs);
        if (!result.allowed) {
            return res.status(429).json({
                success: false,
                message: 'Too many messages sent in a short window. Please wait a few seconds.'
            });
        }
        return next();
    };
}

module.exports = {
    checkRateLimit,
    expressRateLimit
};
