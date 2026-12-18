// Chooses which payment gateway to use. Module 3 (Argha).
//
// Set PAYMENT_PROVIDER in the .env file:
//   PAYMENT_PROVIDER=stripe        (the default) card payments with Stripe, in test mode
//   PAYMENT_PROVIDER=sslcommerz    SSLCommerz sandbox
//
// New payments use the chosen gateway. An older payment keeps using the gateway it was started with,
// so switching the setting never breaks a payment or refund that is already on a bill.

const GatewayError = require('./gatewayError');
const stripe = require('./stripe');
const sslcommerz = require('./sslcommerz');

const providers = { stripe, sslcommerz };

function activeName() {
    const wanted = String(process.env.PAYMENT_PROVIDER || 'stripe').trim().toLowerCase();
    return providers[wanted] ? wanted : 'stripe';
}

function active() {
    return providers[activeName()];
}

// The gateway a payment was started with. Payments saved before this setting existed were SSLCommerz.
function forPayment(payment) {
    const name = payment && payment.provider;
    return providers[name] || sslcommerz;
}

// "current" always points at the gateway for NEW payments, even if the setting changes while running.
const current = new Proxy({}, {
    get(target, property) {
        return active()[property];
    }
});

module.exports = { GatewayError, active, activeName, forPayment, current };
