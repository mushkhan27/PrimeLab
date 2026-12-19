import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../api/client';
import { formatMoney, formatDateTime, getErrorMessage } from './moneyHelpers';

// ===== Module 3 - what you can do with a bill's money (Argha) =====
// This block sits inside the open bill on the Billing screen. It lets staff:
//  - pay online by card (Stripe, or SSLCommerz), or show a QR code the patient scans with their phone
//  - see the payment timeline and ask the gateway about a payment that got stuck
//  - (managers) approve or reject a payment that was put on hold, and refund money
//
// Props:
//   bill          the open bill
//   canManage     true for Manager and Owner
//   onChanged     called with a message when something changed, so the screen reloads
//   onError       called with a message when something went wrong

const LINK_TIMES = [
    { minutes: 15, label: '15 minutes' },
    { minutes: 60, label: '1 hour' },
    { minutes: 1440, label: '24 hours' }
];

export default function BillPayments({ bill, canManage, onChanged, onError }) {
    const [payments, setPayments] = useState([]);
    const [gatewayConfigured, setGatewayConfigured] = useState(true);
    const [gatewayName, setGatewayName] = useState('the payment gateway'); // "Stripe" or "SSLCommerz"
    const [gatewayHelp, setGatewayHelp] = useState('');
    const [reloadCount, setReloadCount] = useState(0);
    const [isBusy, setIsBusy] = useState(false);

    const [linkMinutes, setLinkMinutes] = useState(60);
    const [link, setLink] = useState(null); // { url, expiresAt }
    const [copied, setCopied] = useState(false);

    const [refundAmount, setRefundAmount] = useState('');
    const [refundReason, setRefundReason] = useState('');
    const [isConfirmingReject, setIsConfirmingReject] = useState(false);

    // Loads the payments of this bill. Runs again when the bill changes or reloadCount goes up.
    useEffect(() => {
        let isCancelled = false;
        async function loadPayments() {
            try {
                const response = await api.get('/payments/bill/' + bill._id);
                if (!isCancelled) {
                    setPayments(response.data.data.payments);
                    setGatewayConfigured(response.data.data.gatewayConfigured);
                    setGatewayName(response.data.data.gatewayName || 'the payment gateway');
                    setGatewayHelp(response.data.data.gatewayHelp || '');
                }
            } catch {
                // The timeline is extra information. If it cannot load, the bill still works.
            }
        }
        loadPayments();
        return () => {
            isCancelled = true;
        };
    }, [bill._id, bill.status, bill.refundedAmount, reloadCount]);

    async function run(action) {
        setIsBusy(true);
        try {
            await action();
        } catch (error) {
            onError(getErrorMessage(error));
        } finally {
            setIsBusy(false);
        }
    }

    function refreshHere() {
        setReloadCount((count) => count + 1);
    }

    // ----- Pay online (staff) -----
    function handlePayOnline() {
        run(async () => {
            const response = await api.post('/payments/init', { billId: bill._id });
            window.location.href = response.data.data.gatewayUrl; // go to the gateway's payment page
        });
    }

    // ----- QR pay link -----
    function handleMakeLink() {
        run(async () => {
            const response = await api.post('/payments/paylink', { billId: bill._id, minutes: linkMinutes });
            setLink(response.data.data);
            setCopied(false);
        });
    }

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(link.url);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    }

    // ----- Check with the gateway -----
    function handleCheck(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/check');
            refreshHere();
            onChanged(response.data.message);
        });
    }

    // ----- Managers -----
    function handleApprove(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/approve');
            onChanged(response.data.message);
        });
    }

    function handleReject(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/reject', { reason: refundReason || undefined });
            setIsConfirmingReject(false);
            onChanged(response.data.message);
        });
    }

    function handleRefund(event) {
        event.preventDefault();
        run(async () => {
            const body = { reason: refundReason };
            if (refundAmount.trim() !== '') {
                body.amount = Number(refundAmount);
            }
            const response = await api.post('/bills/' + bill._id + '/refund', body);
            setRefundAmount('');
            setRefundReason('');
            onChanged(response.data.message);
        });
    }

    function handleCheckRefund(refundId) {
        run(async () => {
            const response = await api.post('/bills/' + bill._id + '/refunds/' + refundId + '/check');
            onChanged(response.data.message);
        });
    }

    const heldPayment = payments.find((payment) => payment.status === 'OnHold');
    // Each payment remembers which gateway it was started with (older ones were SSLCommerz).
    const nameOf = (payment) => (payment && payment.provider === 'stripe' ? 'Stripe' : 'SSLCommerz');
    const paidPayment = payments.find((payment) => ['Paid', 'Refunded'].includes(payment.status));
    const refundGatewayName = paidPayment ? nameOf(paidPayment) : gatewayName;
    const refundedSoFar = bill.refundedAmount || 0;
    const refundLeft = Math.max(0, bill.totalAmount - refundedSoFar);
    const refunds = bill.refunds || [];

    return (
        <div className="bp-wrap">
            <style>{styles}</style>

            {/* Unpaid: pay online or show a QR code */}
            {bill.status === 'Unpaid' && (
                <div className="bp-box">
                    <h3 className="bp-title">Pay online with {gatewayName}</h3>
                    {!gatewayConfigured && (
                        <p className="bp-warning">
                            {gatewayHelp || 'Online payment is not set up yet. Check the payment settings in the .env file and restart the backend.'}
                        </p>
                    )}
                    <div className="bp-row">
                        <button type="button" className="pl-btn pl-btn-primary" onClick={handlePayOnline} disabled={isBusy || !gatewayConfigured}>
                            Pay online
                        </button>
                        <span className="bp-small">Opens the {gatewayName} payment page on this screen.</span>
                    </div>

                    <div className="bp-divider" />

                    <div className="bp-row">
                        <div>
                            <label htmlFor="bpLinkTime" className="bp-label">QR pay link works for</label>
                            <select id="bpLinkTime" className="bp-input" value={linkMinutes} onChange={(event) => setLinkMinutes(Number(event.target.value))}>
                                {LINK_TIMES.map((item) => (
                                    <option key={item.minutes} value={item.minutes}>{item.label}</option>
                                ))}
                            </select>
                        </div>
                        <button type="button" className="pl-btn pl-btn-secondary bp-align-end" onClick={handleMakeLink} disabled={isBusy || !gatewayConfigured}>
                            Show QR code
                        </button>
                    </div>

                    {link && (
                        <div className="bp-qr">
                            <div className="bp-qr-code" aria-label="QR code to pay this bill">
                                <QRCodeSVG value={link.url} size={168} level="M" />
                            </div>
                            <div className="bp-qr-side">
                                <p className="bp-qr-title">The patient scans this with their phone camera and pays on their own phone.</p>
                                <div className="bp-row">
                                    <input className="bp-input bp-link-input" type="text" readOnly value={link.url} aria-label="Pay link" />
                                    <button type="button" className="pl-btn pl-btn-secondary" onClick={handleCopy}>
                                        {copied ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                                <p className="bp-small">Works until {formatDateTime(link.expiresAt)}. This page updates by itself when the patient has paid.</p>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* On hold: a manager decides */}
            {bill.status === 'OnHold' && (
                <div className="bp-box bp-box-hold">
                    <h3 className="bp-title">Payment on hold</h3>
                    <p className="bp-text">
                        The patient paid online, but {nameOf(heldPayment)} marked the payment as risky. The lab should check the patient before the bill is accepted as paid.
                    </p>
                    {canManage && heldPayment ? (
                        <div className="bp-row">
                            <button type="button" className="pl-btn pl-btn-primary" onClick={() => handleApprove(heldPayment.tranId)} disabled={isBusy}>
                                Approve payment
                            </button>
                            {isConfirmingReject ? (
                                <>
                                    <button type="button" className="pl-btn bp-btn-danger" onClick={() => handleReject(heldPayment.tranId)} disabled={isBusy}>
                                        Yes, reject and refund
                                    </button>
                                    <button type="button" className="pl-btn pl-btn-secondary" onClick={() => setIsConfirmingReject(false)}>
                                        Keep it on hold
                                    </button>
                                </>
                            ) : (
                                <button type="button" className="pl-btn pl-btn-secondary" onClick={() => setIsConfirmingReject(true)} disabled={isBusy}>
                                    Reject and refund
                                </button>
                            )}
                        </div>
                    ) : (
                        <p className="bp-small">A manager or owner must approve or reject this payment.</p>
                    )}
                </div>
            )}

            {/* Paid: refund form (managers) */}
            {bill.status === 'Paid' && canManage && refundLeft > 0 && (
                <form className="bp-box" onSubmit={handleRefund}>
                    <h3 className="bp-title">Refund</h3>
                    <p className="bp-small">
                        Up to {formatMoney(refundLeft)} can be refunded. Online payments go back through {refundGatewayName}. Cash, card and mobile payments are written down here.
                    </p>
                    <div className="bp-row">
                        <div>
                            <label htmlFor="bpRefundAmount" className="bp-label">Amount (empty = all)</label>
                            <input
                                id="bpRefundAmount"
                                className="bp-input"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder={String(refundLeft)}
                                value={refundAmount}
                                onChange={(event) => setRefundAmount(event.target.value)}
                            />
                        </div>
                        <div className="bp-grow">
                            <label htmlFor="bpRefundReason" className="bp-label">Reason</label>
                            <input
                                id="bpRefundReason"
                                className="bp-input"
                                type="text"
                                placeholder="Why is the money going back?"
                                value={refundReason}
                                onChange={(event) => setRefundReason(event.target.value)}
                            />
                        </div>
                        <button type="submit" className="pl-btn pl-btn-secondary bp-align-end" disabled={isBusy || refundReason.trim().length < 3}>
                            Refund
                        </button>
                    </div>
                </form>
            )}

            {/* Refund history */}
            {refunds.length > 0 && (
                <div className="bp-box">
                    <h3 className="bp-title">Refunds ({formatMoney(refundedSoFar)} of {formatMoney(bill.totalAmount)})</h3>
                    <ul className="bp-list">
                        {refunds.map((refund) => (
                            <li key={refund.refundId} className="bp-list-item">
                                <div>
                                    <strong>{formatMoney(refund.amount)}</strong> <span className={'bp-chip bp-chip-' + refund.status.toLowerCase()}>{refund.status}</span>{' '}
                                    <span className="bp-small">{refund.mode === 'Gateway' ? 'through ' + refundGatewayName : 'written by hand'}, by {refund.requestedByName || 'staff'}, {formatDateTime(refund.requestedAt)}</span>
                                    <div className="bp-small">{refund.reason}{refund.errorReason ? ' (' + refund.errorReason + ')' : ''}</div>
                                </div>
                                {canManage && refund.status === 'Processing' && refund.mode === 'Gateway' && (
                                    <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleCheckRefund(refund.refundId)} disabled={isBusy}>
                                        Check status
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {/* Payment timeline */}
            {payments.length > 0 && (
                <div className="bp-box">
                    <h3 className="bp-title">Online payment timeline</h3>
                    {payments.map((payment) => (
                        <div key={payment.tranId} className="bp-payment">
                            <div className="bp-payment-head">
                                <div>
                                    <span className={'bp-chip bp-chip-' + payment.status.toLowerCase()}>{payment.status}</span>{' '}
                                    <strong>{formatMoney(payment.amount)}</strong>{' '}
                                    <span className="bp-small">
                                        {payment.source === 'PayLink' ? 'QR link' : 'staff'}{payment.cardType ? ', ' + payment.cardType : ''}
                                    </span>
                                    <div className="bp-mono">{payment.tranId}</div>
                                </div>
                                {['Initiated', 'Failed', 'Cancelled', 'Expired'].includes(payment.status) && (
                                    <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleCheck(payment.tranId)} disabled={isBusy}>
                                        Check with {nameOf(payment)}
                                    </button>
                                )}
                            </div>
                            <ol className="bp-steps">
                                {payment.timeline.map((step, index) => (
                                    <li key={index} className="bp-step">
                                        <span className="bp-step-dot" />
                                        <div>
                                            <strong>{step.step}</strong> <span className="bp-small">{formatDateTime(step.at)}</span>
                                            {step.note && <div className="bp-small">{step.note}</div>}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

const styles = `
.bp-wrap { margin-top: 18px; display: grid; gap: 14px; }
.bp-box { border: 1px solid var(--pl-border); border-radius: 10px; padding: 16px 18px; background: #ffffff; }
.bp-box-hold { border-color: #fcd34d; background: var(--pl-warning-bg); }
.bp-title { margin: 0 0 8px; font-size: 15px; font-weight: 700; }
.bp-text { margin: 0 0 12px; font-size: 14px; color: var(--pl-muted); }
.bp-small { font-size: 12px; color: var(--pl-subtle); }
.bp-warning { margin: 0 0 10px; font-size: 13px; color: #92400e; background: var(--pl-warning-bg); border: 1px solid #fcd34d; border-radius: 8px; padding: 8px 12px; }
.bp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.bp-grow { flex: 1 1 220px; }
.bp-align-end { align-self: flex-end; }
.bp-divider { height: 1px; background: var(--pl-border); margin: 14px 0; }
.bp-label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; color: #334155; }
.bp-input {
  width: 100%; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px;
  font-family: inherit; font-size: 14px; color: var(--pl-text); background: #ffffff;
}
.bp-input:focus { outline: none; border-color: var(--pl-teal); box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15); }
.bp-link-input { min-width: 240px; font-family: var(--pl-mono); font-size: 12px; }
.bp-btn-danger { background: var(--pl-danger); color: #ffffff; border: 1px solid var(--pl-danger); }
.bp-btn-danger:hover { background: #b91c1c; }

.bp-qr { display: flex; flex-wrap: wrap; gap: 18px; margin-top: 14px; padding: 14px; border: 1px dashed #99d6d0; border-radius: 10px; background: var(--pl-teal-soft); }
.bp-qr-code { background: #ffffff; padding: 10px; border-radius: 8px; line-height: 0; }
.bp-qr-side { flex: 1 1 260px; display: grid; gap: 8px; align-content: start; }
.bp-qr-title { margin: 0; font-size: 14px; font-weight: 600; }

.bp-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.bp-list-item { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 14px; }

.bp-chip { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #f1f5f9; color: var(--pl-subtle); }
.bp-chip-paid, .bp-chip-refunded { background: var(--pl-success-bg); color: #047857; }
.bp-chip-initiated, .bp-chip-processing { background: #e0f2fe; color: #075985; }
.bp-chip-onhold, .bp-chip-mismatch { background: #ffedd5; color: #9a3412; }
.bp-chip-failed, .bp-chip-rejected { background: var(--pl-danger-bg); color: #b91c1c; }

.bp-payment { padding: 12px 0; border-top: 1px solid #f1f5f9; }
.bp-payment:first-of-type { border-top: none; padding-top: 4px; }
.bp-payment-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 14px; }
.bp-mono { font-family: var(--pl-mono); font-size: 11px; color: var(--pl-subtle); margin-top: 2px; }
.bp-steps { list-style: none; margin: 10px 0 0; padding: 0 0 0 4px; display: grid; gap: 8px; }
.bp-step { display: flex; gap: 10px; font-size: 13px; align-items: flex-start; }
.bp-step-dot { width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; background: var(--pl-teal); flex: none; }
`;
