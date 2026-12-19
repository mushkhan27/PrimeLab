// A small client for Stripe (card payments, TEST mode). Module 3 (Argha).
// It uses the "fetch" that comes with Node 18+, so no new package is needed.
//
// Settings come from the .env file:
//   STRIPE_SECRET_KEY      a TEST secret key from your Stripe sandbox. It starts with sk_test_
//   BACKEND_URL, FRONTEND_URL   (where our server and our website run)
//
// How a payment works with Stripe:
//   1. We ask Stripe for a "Checkout Session". Stripe gives back a web address (the card page).
//   2. The patient pays on that Stripe page. Stripe sends the patient back to our server.
//   3. Our server asks Stripe "was this session really paid?" and only then marks the bill paid.
//
// The answers are changed to the same shape that utils/sslcommerz.js gives, so the rest of
// the code (paymentController.js) works the same for both gateways.

const GatewayError = require('./gatewayError');

const STRIPE_URL = 'https://api.stripe.com';

// Stripe does not accept a charge worth less than about 50 US cents. 100 taka is safely above that.
const MIN_AMOUNT = 100;

function getConfig() {
    return {
        secretKey: process.env.STRIPE_SECRET_KEY || '',
        // STRIPE_BASE_URL is only for testing with a pretend Stripe on our own computer.
        baseUrl: (process.env.STRIPE_BASE_URL || STRIPE_URL).replace(/\/+$/, ''),
        backendUrl: (process.env.BACKEND_URL || 'http://localhost:1631').replace(/\/+$/, ''),
        frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '')
    };
}

// Only TEST keys are allowed. A live key (sk_live_) would move real money, so we refuse it.
function isConfigured() {
    return /^(sk|rk)_test_/.test(getConfig().secretKey);
}

function notSetUpMessage() {
    const key = getConfig().secretKey;
    if (/^(sk|rk)_live_/.test(key)) {
        return 'This project only uses Stripe TEST keys (they start with sk_test_). A live key is not allowed.';
    }
    return 'Online payment is not set up yet. Add STRIPE_SECRET_KEY (a test key that starts with sk_test_) to the .env file and restart the backend.';
}

function assertConfigured() {
    if (!isConfigured()) {
        throw new GatewayError(notSetUpMessage());
    }
}

// Stripe wants nested values like  line_items[0][quantity]=1  in the request body.
function flatten(value, prefix, out) {
    if (value === undefined || value === null) {
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => flatten(item, prefix + '[' + index + ']', out));
    } else if (typeof value === 'object') {
        Object.keys(value).forEach((key) => flatten(value[key], prefix ? prefix + '[' + key + ']' : key, out));
    } else {
        out.push([prefix, String(value)]);
    }
}

function encode(params) {
    const pairs = [];
    flatten(params || {}, '', pairs);
    return new URLSearchParams(pairs).toString();
}

// Sends one request to Stripe. Gives back { status, json }. A Stripe error answer is NOT thrown here,
// because for a refund we want to show Stripe's reason. Only "could not reach" and "unreadable" are thrown.
async function callStripe(method, path, params, extraHeaders) {
    const config = getConfig();
    const headers = Object.assign({ Authorization: 'Bearer ' + config.secretKey }, extraHeaders || {});
    const options = { method, headers, signal: AbortSignal.timeout(20000) };
    let url = config.baseUrl + path;
    const body = encode(params);

    if (method === 'GET') {
        if (body) {
            url += '?' + body;
        }
    } else {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        options.body = body;
    }

    let response;
    try {
        response = await fetch(url, options);
    } catch {
        throw new GatewayError('Could not reach Stripe. Check the internet connection and try again.');
    }

    let json;
    try {
        json = JSON.parse(await response.text());
    } catch {
        throw new GatewayError('Stripe sent an answer we could not read. Please try again.');
    }
    if (response.status === 401) {
        throw new GatewayError('Stripe did not accept the secret key. Check STRIPE_SECRET_KEY in the .env file.');
    }
    return { status: response.status, json };
}

function stripeReason(json) {
    return (json && json.error && json.error.message) || '';
}

// 1. Start a payment. Gives back the Stripe page where the patient pays.
async function initSession({ tranId, amount, billNumber, patientName, source }) {
    assertConfigured();
    const config = getConfig();
    const { json } = await callStripe('POST', '/v1/checkout/sessions', {
        mode: 'payment',
        allowed_payment_method_types: ['card'],
        client_reference_id: tranId,
        success_url: config.backendUrl + '/api/payments/success?tran_id=' + encodeURIComponent(tranId) + '&session_id={CHECKOUT_SESSION_ID}',
        cancel_url: config.backendUrl + '/api/payments/cancel?tran_id=' + encodeURIComponent(tranId),
        line_items: [{
            quantity: 1,
            price_data: {
                currency: 'bdt',
                unit_amount: Math.round(Number(amount) * 100), // Stripe counts in the smallest unit (poisha)
                product_data: { name: 'Lab tests ' + billNumber }
            }
        }],
        metadata: { tranId, billNumber, source: source || 'Staff' },
        payment_intent_data: {
            description: 'Lab tests ' + billNumber + ' - ' + (patientName || 'Patient'),
            metadata: { tranId, billNumber }
        }
    });

    if (json.error || !json.id || !json.url) {
        throw new GatewayError('Stripe did not start the payment. ' + (stripeReason(json) || 'Please check the secret key.'));
    }
    return { sessionKey: json.id, gatewayUrl: json.url };
}

// 2. Ask Stripe "was this payment really made?"  "valId" is the Checkout Session id.
// The answer is changed to the same shape as the SSLCommerz validation answer.
async function validatePayment(sessionId) {
    assertConfigured();
    const { status, json } = await callStripe('GET', '/v1/checkout/sessions/' + encodeURIComponent(sessionId), {
        expand: ['payment_intent.latest_charge']
    });
    if (json.error) {
        if (status === 404) {
            return { status: 'INVALID_TRANSACTION' };
        }
        throw new GatewayError('Stripe could not check this payment. ' + stripeReason(json));
    }

    const intent = json.payment_intent && typeof json.payment_intent === 'object' ? json.payment_intent : {};
    const charge = intent.latest_charge && typeof intent.latest_charge === 'object' ? intent.latest_charge : {};
    const card = (charge.payment_method_details && charge.payment_method_details.card) || {};
    const riskLevel = (charge.outcome && charge.outcome.risk_level) || '';
    const isRisky = riskLevel === 'elevated' || riskLevel === 'highest';

    return {
        status: json.payment_status === 'paid' ? 'VALID' : 'UNPAID',
        tran_id: json.client_reference_id || (json.metadata && json.metadata.tranId) || '',
        val_id: json.id,
        bank_tran_id: intent.id || (typeof json.payment_intent === 'string' ? json.payment_intent : ''),
        card_type: card.brand ? card.brand + ' ending ' + (card.last4 || '') : '',
        amount: (Number(json.amount_total) || 0) / 100,
        currency_type: String(json.currency || '').toUpperCase(),
        risk_level: isRisky ? 1 : 0,
        risk_title: isRisky ? 'Stripe risk level: ' + riskLevel : ''
    };
}

// 3. Look up a payment by its Checkout Session. Gives back a list (empty when nothing is paid yet).
async function queryTransaction(tranId, sessionKey) {
    assertConfigured();
    if (!sessionKey) {
        return [];
    }
    const answer = await validatePayment(sessionKey);
    if (answer.status !== 'VALID') {
        return [];
    }
    return [{ status: 'VALID', tran_id: answer.tran_id, val_id: answer.val_id }];
}

// 4. Ask for a refund. Stripe says "succeeded", "pending" or "failed".
// "bankTranId" is the Stripe PaymentIntent id that we saved when the payment was confirmed.
async function requestRefund({ bankTranId, refundTransId, amount, remarks }) {
    assertConfigured();
    const { json } = await callStripe('POST', '/v1/refunds', {
        payment_intent: bankTranId,
        amount: Math.round(Number(amount) * 100),
        reason: 'requested_by_customer',
        metadata: { refundTransId, remarks: String(remarks || '').slice(0, 400) }
    }, { 'Idempotency-Key': refundTransId });

    if (json.error || !json.id) {
        return { status: 'failed', refundRefId: '', errorReason: stripeReason(json) || 'Stripe did not accept the refund request.' };
    }
    let status = 'failed';
    if (json.status === 'succeeded') status = 'success';
    if (json.status === 'pending' || json.status === 'requires_action') status = 'processing';
    return { status, refundRefId: json.id, errorReason: json.failure_reason || '' };
}

// 5. Ask how a refund is going. Gives "refunded", "processing" or "cancelled".
async function queryRefund(refundRefId) {
    assertConfigured();
    const { json } = await callStripe('GET', '/v1/refunds/' + encodeURIComponent(refundRefId));
    if (json.error) {
        throw new GatewayError('Stripe could not check this refund. ' + stripeReason(json));
    }
    let status = 'cancelled';
    if (json.status === 'succeeded') status = 'refunded';
    if (json.status === 'pending' || json.status === 'requires_action') status = 'processing';
    return { status, errorReason: json.failure_reason || '' };
}

module.exports = {
    name: 'stripe',
    label: 'Stripe',
    minAmount: MIN_AMOUNT,
    notSetUpMessage,
    GatewayError,
    getConfig,
    isConfigured,
    initSession,
    validatePayment,
    queryTransaction,
    requestRefund,
    queryRefund
};
