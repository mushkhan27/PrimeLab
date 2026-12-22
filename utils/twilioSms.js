// Sends SMS via Twilio REST API using built-in fetch (no extra npm dependency).
// Falls back transparently to simulated preview mode when Twilio env vars are absent.

function normalizePhoneNumber(rawPhone) {
    const cleaned = String(rawPhone || '').replace(/[\s\-()]/g, '');
    if (!cleaned) {
        return { valid: false, value: '', error: 'Patient phone number is required.' };
    }

    // Convenience: convert local Bangladesh mobile numbers (01XXXXXXXXX) to E.164
    let formatted = cleaned;
    if (/^01\d{9}$/.test(cleaned)) {
        formatted = `+88${cleaned}`;
    } else if (/^8801\d{9}$/.test(cleaned)) {
        formatted = `+${cleaned}`;
    }

    if (!/^\+[1-9]\d{7,14}$/.test(formatted)) {
        return {
            valid: false,
            value: formatted,
            error: 'Use a valid mobile number (e.g., +8801711000000 or 01711000000).'
        };
    }

    return { valid: true, value: formatted, error: '' };
}

async function sendReportReadySms({ to, messageBody }) {
    const phoneCheck = normalizePhoneNumber(to);
    if (!phoneCheck.valid) {
        return {
            sent: false,
            mode: 'validation',
            status: 'Failed',
            to: phoneCheck.value,
            messageSid: '',
            body: messageBody,
            note: phoneCheck.error
        };
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const fromNumber = process.env.TWILIO_PHONE_NUMBER;

    if (!accountSid || !authToken || !fromNumber) {
        console.log(`[Twilio Preview Mode] SMS to ${phoneCheck.value}:\n${messageBody}`);
        return {
            sent: false,
            mode: 'simulated',
            status: 'Simulated',
            to: phoneCheck.value,
            messageSid: '',
            body: messageBody,
            note: 'Twilio credentials not set in .env — SMS preview logged without sending to a live carrier.'
        };
    }

    try {
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
        const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
        const payload = new URLSearchParams({
            To: phoneCheck.value,
            From: fromNumber,
            Body: messageBody
        });

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${authHeader}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: payload.toString()
        });

        const data = await response.json();
        if (!response.ok) {
            return {
                sent: false,
                mode: 'twilio',
                status: 'Failed',
                to: phoneCheck.value,
                messageSid: '',
                body: messageBody,
                note: data.message || `Twilio API returned HTTP ${response.status}.`
            };
        }

        console.log(`[Twilio SMS Sent] SID ${data.sid} -> ${phoneCheck.value}`);
        return {
            sent: true,
            mode: 'twilio',
            status: 'Sent',
            to: phoneCheck.value,
            messageSid: data.sid || '',
            body: messageBody,
            note: `Dispatched via Twilio SMS API (status: ${data.status || 'queued'}).`
        };
    } catch (error) {
        return {
            sent: false,
            mode: 'twilio',
            status: 'Failed',
            to: phoneCheck.value,
            messageSid: '',
            body: messageBody,
            note: `Twilio request failed: ${error.message}`
        };
    }
}

module.exports = {
    normalizePhoneNumber,
    sendReportReadySms
};