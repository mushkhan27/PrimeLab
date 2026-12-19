// A small client for the SSLCommerz payment gateway.
// It uses the "fetch" that comes with Node 18+, so no new package is needed.
//
// Settings come from the .env file:
//   SSLCOMMERZ_STORE_ID, SSLCOMMERZ_STORE_PASSWORD  (from your SSLCommerz sandbox store)
//   SSLCOMMERZ_SANDBOX=true                         (set to false only for the real, live store)
//   BACKEND_URL, FRONTEND_URL                       (where our server and our website run)

const SANDBOX_URL = 'https://sandbox.sslcommerz.com';
const LIVE_URL = 'https://securepay.sslcommerz.com';

// An error whose message is safe to show to staff (it never contains the store password).
const GatewayError = require('./gatewayError');

// SSLCommerz does not accept less than 10 taka.
const MIN_AMOUNT = 10;

function getConfig() {
    const isLive = String(process.env.SSLCOMMERZ_SANDBOX || 'true').toLowerCase() === 'false';
    // SSLCOMMERZ_BASE_URL is only for testing with a fake gateway on our own computer.
    const baseUrl = (process.env.SSLCOMMERZ_BASE_URL || (isLive ? LIVE_URL : SANDBOX_URL)).replace(/\/+$/, '');
    return {
        storeId: process.env.SSLCOMMERZ_STORE_ID || '',
        storePassword: process.env.SSLCOMMERZ_STORE_PASSWORD || '',
        baseUrl,
        backendUrl: (process.env.BACKEND_URL || 'http://localhost:1631').replace(/\/+$/, ''),
        frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '')
    };
}

function isConfigured() {
    const config = getConfig();
    return config.storeId !== '' && config.storePassword !== '';
}

function notSetUpMessage() {
    return 'Online payment is not set up yet. Add SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD to the .env file and restart the backend.';
}

function assertConfigured() {
    if (!isConfigured()) {
        throw new GatewayError(notSetUpMessage());
    }
}

// Sends one request to SSLCommerz and gives back the JSON answer.
async function callGateway(method, path, params) {
    const config = getConfig();
    const options = { method, signal: AbortSignal.timeout(20000) };
    let url = config.baseUrl + path;
    const query = new URLSearchParams(params).toString();

    if (method === 'GET') {
        url += '?' + query;
    } else {
        options.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
        options.body = query;
    }

    let response;
    try {
        response = await fetch(url, options);
    } catch (error) {
        throw new GatewayError('Could not reach SSLCommerz. Check the internet connection and try again.');
    }

    let json;
    try {
        json = JSON.parse(await response.text());
    } catch (error) {
        throw new GatewayError('SSLCommerz sent an answer we could not read. Please try again.');
    }
    return json;
}

// Credentials added to every request.
function credentials() {
    const config = getConfig();
    return { store_id: config.storeId, store_passwd: config.storePassword };
}

// 1. Start a payment. Gives back the page where the patient pays.
async function initSession({ tranId, amount, billNumber, patientName, source }) {
    assertConfigured();
    const config = getConfig();
    const json = await callGateway('POST', '/gwprocess/v4/api.php', Object.assign({}, credentials(), {
        total_amount: Number(amount).toFixed(2),
        currency: 'BDT',
        tran_id: tranId,
        success_url: config.backendUrl + '/api/payments/success',
        fail_url: config.backendUrl + '/api/payments/fail',
        cancel_url: config.backendUrl + '/api/payments/cancel',
        ipn_url: config.backendUrl + '/api/payments/ipn',
        shipping_method: 'NO',
        product_name: 'Lab tests ' + billNumber,
        product_category: 'Healthcare',
        product_profile: 'general',
        cus_name: patientName || 'Patient',
        cus_email: 'patient@example.com',
        cus_add1: 'Dhaka',
        cus_city: 'Dhaka',
        cus_postcode: '1000',
        cus_country: 'Bangladesh',
        cus_phone: '01700000000',
        value_a: billNumber,
        value_b: source || 'Staff'
    }));

    if (json.status !== 'SUCCESS' || !json.GatewayPageURL) {
        throw new GatewayError('SSLCommerz did not start the payment. ' + (json.failedreason || 'Please check the store settings.'));
    }
    return { sessionKey: json.sessionkey || '', gatewayUrl: json.GatewayPageURL };
}

// 2. Ask SSLCommerz "was this payment really made?" (the Order Validation API).
async function validatePayment(valId) {
    assertConfigured();
    return callGateway('GET', '/validator/api/validationserverAPI.php', Object.assign({ val_id: valId, format: 'json' }, credentials()));
}

// 3. Look up a payment by our own transaction id. Gives back a list of matches.
async function queryTransaction(tranId) {
    assertConfigured();
    const json = await callGateway('GET', '/validator/api/merchantTransIDvalidationAPI.php', Object.assign({ tran_id: tranId, format: 'json' }, credentials()));
    if (json.APIConnect && json.APIConnect !== 'DONE') {
        throw new GatewayError('SSLCommerz could not check this payment (' + json.APIConnect + ').');
    }
    return Array.isArray(json.element) ? json.element : [];
}

// 4. Ask for a refund. SSLCommerz says status "success", "failed" or "processing".
async function requestRefund({ bankTranId, refundTransId, amount, remarks }) {
    assertConfigured();
    const json = await callGateway('GET', '/validator/api/merchantTransIDvalidationAPI.php', Object.assign({
        bank_tran_id: bankTranId,
        refund_trans_id: refundTransId,
        refund_amount: Number(amount).toFixed(2),
        refund_remarks: remarks,
        v: '1',
        format: 'json'
    }, credentials()));

    if (json.APIConnect !== 'DONE') {
        return { status: 'failed', refundRefId: '', errorReason: json.errorReason || 'SSLCommerz did not accept the refund request (' + (json.APIConnect || 'no answer') + ').' };
    }
    return {
        status: String(json.status || '').toLowerCase(),
        refundRefId: json.refund_ref_id || '',
        errorReason: json.errorReason || ''
    };
}

// 5. Ask how a refund is going. SSLCommerz says "refunded", "processing" or "cancelled".
async function queryRefund(refundRefId) {
    assertConfigured();
    const json = await callGateway('GET', '/validator/api/merchantTransIDvalidationAPI.php', Object.assign({ refund_ref_id: refundRefId, format: 'json' }, credentials()));
    if (json.APIConnect !== 'DONE') {
        throw new GatewayError('SSLCommerz could not check this refund (' + (json.APIConnect || 'no answer') + ').');
    }
    return { status: String(json.status || '').toLowerCase(), errorReason: json.errorReason || '' };
}

module.exports = {
    name: 'sslcommerz',
    label: 'SSLCommerz',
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
