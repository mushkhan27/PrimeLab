// A tiny "slow down" guard for public routes (no new package needed).
// It remembers how many requests each IP address made in a time window.
function rateLimit({ windowMinutes, max, message }) {
    const hits = new Map();

    return function (req, res, next) {
        const now = Date.now();
        const key = req.ip || 'unknown';
        let record = hits.get(key);

        if (!record || record.resetAt <= now) {
            record = { count: 0, resetAt: now + windowMinutes * 60 * 1000 };
            hits.set(key, record);
        }
        record.count += 1;

        // Clean old records now and then so the map does not grow forever.
        if (hits.size > 5000) {
            for (const [ip, item] of hits) {
                if (item.resetAt <= now) {
                    hits.delete(ip);
                }
            }
        }

        if (record.count > max) {
            return res.status(429).json({ success: false, message: message || 'Too many requests. Please wait a few minutes.' });
        }
        next();
    };
}

module.exports = { rateLimit };
