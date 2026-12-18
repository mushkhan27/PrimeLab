// Small helpers shared by the Module 3 screens (payments, revenue, security).

// Where our backend runs. The pay page uses the same computer name the browser used,
// so a phone that opens http://192.168.0.5:5173 also talks to http://192.168.0.5:1631.
export const SERVER_URL = 'http://localhost:1631';

// 1250 -> "৳1,250.00"
export function formatMoney(amount) {
    const number = Number(amount) || 0;
    return '৳' + number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// 12 Dec 2026
export function formatDate(dateText) {
    if (!dateText) {
        return '-';
    }
    return new Date(dateText).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// 12 Dec, 9:41 PM
export function formatDateTime(dateText) {
    if (!dateText) {
        return '-';
    }
    return new Date(dateText).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}

// Takes the message our API sent. If the server cannot be reached, says so clearly.
export function getErrorMessage(error) {
    if (error && error.response && error.response.data && error.response.data.message) {
        return error.response.data.message;
    }
    return 'Cannot reach the server. Check that the backend is running on port 1631.';
}

// Today as YYYY-MM-DD in the browser's own time (Bangladesh time for our users).
export function todayText(daysBack = 0) {
    const date = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
    return date.toLocaleDateString('en-CA');
}
