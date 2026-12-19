// An error from a payment gateway (Stripe or SSLCommerz).
// Its message is safe to show to staff: it never contains a secret key or a password.
class GatewayError extends Error {
    constructor(message) {
        super(message);
        this.name = 'GatewayError';
    }
}

module.exports = GatewayError;
