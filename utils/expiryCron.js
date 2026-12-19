const cron = require('node-cron');
const Inventory = require('../models/Inventory');
const { sendExpiryAlertEmail } = require('./poMailer');

function getDaysUntilExpiry(expiryDate) {
    const parsed = new Date(expiryDate);
    if (isNaN(parsed.getTime())) return null;
    const diffMs = parsed.getTime() - Date.now();
    return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

// Shared scanner used by BOTH the daily cron job AND the manual API route
async function scanInventoryAlerts() {
    const items = await Inventory.find().sort({ itemName: 1 });
    const expiringItems = [];
    const lowStockItems = [];

    for (const item of items) {
        const plain = item.toObject();
        const daysLeft = getDaysUntilExpiry(plain.expiryDate);

        if (daysLeft !== null && daysLeft <= 30) {
            expiringItems.push({
                ...plain,
                daysLeft,
                alertType: daysLeft < 0 ? 'Expired' : 'Expiring in 30 days'
            });
        }

        if (plain.quantity <= plain.minThreshold) {
            lowStockItems.push(plain);
        }
    }

    return { expiringItems, lowStockItems };
}

// Runs once every morning at 6:00 AM Dhaka time
function startExpiryCron() {
    const timezone = process.env.LAB_TIMEZONE || 'Asia/Dhaka';

    cron.schedule(
        '0 6 * * *',
        async () => {
            try {
                const { expiringItems, lowStockItems } = await scanInventoryAlerts();
                if (expiringItems.length === 0 && lowStockItems.length === 0) {
                    console.log('[ExpiryCron] All reagents OK — no alert email needed.');
                    return;
                }

                await sendExpiryAlertEmail(expiringItems, lowStockItems, 'owner@primelab.local');
            } catch (error) {
                console.error('[ExpiryCron] Daily scan failed:', error.message);
            }
        },
        { timezone }
    );

    console.log(`Daily expiry & low-stock cron scheduled (6:00 AM ${timezone})`);
}

module.exports = {
    scanInventoryAlerts,
    startExpiryCron
};