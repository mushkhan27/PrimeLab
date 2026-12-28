import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { formatMoney, formatDateTime } from './moneyHelpers';
import { API_BASE_URL } from '../api/client';

// ===== Module 3 - the page a patient sees after scanning the QR code (Argha) =====
// This page is PUBLIC: no login. It uses the secret code in the link to find one bill.
// It talks to the same computer the page came from, so it also works on a phone
// that opened http://<pc-ip>:5173 (a fixed "localhost" would point at the phone itself).

const publicApi = axios.create({ baseURL: API_BASE_URL });

function messageOf(error) {
    if (error.response && error.response.data && error.response.data.message) {
        return error.response.data.message;
    }
    return 'Cannot reach the lab server. Please ask the lab staff for help.';
}

export default function PayPage() {
    const { token } = useParams();
    const [bill, setBill] = useState(null);
    const [problem, setProblem] = useState(''); // why the link does not work
    const [problemCode, setProblemCode] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [isStarting, setIsStarting] = useState(false);
    const [startError, setStartError] = useState('');

    useEffect(() => {
        let isCancelled = false;
        async function loadBill() {
            try {
                const response = await publicApi.get('/pay/' + token);
                if (!isCancelled) {
                    setBill(response.data.data);
                }
            } catch (error) {
                if (!isCancelled) {
                    setProblem(messageOf(error));
                    setProblemCode(error.response ? error.response.status : 0);
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false);
                }
            }
        }
        loadBill();
        return () => {
            isCancelled = true;
        };
    }, [token]);

    async function handlePay() {
        setIsStarting(true);
        setStartError('');
        try {
            const response = await publicApi.post('/pay/' + token + '/start');
            window.location.href = response.data.data.gatewayUrl;
        } catch (error) {
            setStartError(messageOf(error));
            setIsStarting(false);
        }
    }

    let heading = 'Pay your lab bill';
    let body = null;

    if (isLoading) {
        body = <p className="pp-text">Loading your bill...</p>;
    } else if (problem) {
        heading = problemCode === 410 ? 'This link has expired' : 'This link does not work';
        body = (
            <>
                <p className="pp-text">{problem}</p>
                <p className="pp-small">Please ask the lab staff to show you a new QR code.</p>
            </>
        );
    } else if (bill) {
        if (bill.status === 'Paid' || bill.status === 'Refunded') {
            heading = 'This bill is already paid';
        } else if (bill.status === 'Cancelled') {
            heading = 'This bill was cancelled';
        } else if (bill.status === 'OnHold') {
            heading = 'Your payment is being checked';
        }

        body = (
            <>
                <div className="pp-summary">
                    <div className="pp-summary-row">
                        <span className="pp-small">Bill</span>
                        <strong>{bill.billNumber}</strong>
                    </div>
                    <div className="pp-summary-row">
                        <span className="pp-small">Patient</span>
                        <strong>{bill.patientName}</strong>
                    </div>
                </div>

                <ul className="pp-items">
                    {bill.items.map((item, index) => (
                        <li key={index} className="pp-item">
                            <span>{item.testType}</span>
                            <span>{formatMoney(item.price)}</span>
                        </li>
                    ))}
                </ul>

                {bill.discountAmount > 0 && (
                    <div className="pp-item pp-discount">
                        <span>Discount ({bill.discountCode})</span>
                        <span>- {formatMoney(bill.discountAmount)}</span>
                    </div>
                )}

                <div className="pp-total">
                    <span>Total to pay</span>
                    <strong>{formatMoney(bill.totalAmount)}</strong>
                </div>

                {bill.status === 'Unpaid' && (
                    <>
                        <button type="button" className="pp-pay-btn" onClick={handlePay} disabled={isStarting || !bill.gatewayConfigured}>
                            {isStarting ? 'Opening payment page...' : 'Pay ' + formatMoney(bill.totalAmount)}
                        </button>
                        {!bill.gatewayConfigured && <p className="pp-error">Online payment is not available right now. Please pay at the lab desk.</p>}
                        {startError && <p className="pp-error">{startError}</p>}
                        <p className="pp-small">You will pay on the secure {bill.gatewayName || 'payment'} page ({bill.gatewayName === 'SSLCommerz' ? 'card, mobile banking or net banking' : 'by card'}). This link works until {formatDateTime(bill.expiresAt)}.</p>
                    </>
                )}
                {bill.status === 'OnHold' && <p className="pp-text">Your payment was received and the lab is checking it. You do not need to pay again.</p>}
                {(bill.status === 'Paid' || bill.status === 'Refunded') && <p className="pp-text">Thank you. Nothing more to pay.</p>}
                {bill.status === 'Cancelled' && <p className="pp-text">Please ask the lab staff for help.</p>}
            </>
        );
    }

    return (
        <div className="pp-page">
            <style>{styles}</style>
            <main className="pp-card">
                <div className="pp-brand">
                    <span className="pp-brand-mark">+</span> PrimeLab
                </div>
                <h1 className="pp-title">{heading}</h1>
                {body}
            </main>
        </div>
    );
}

const styles = `
.pp-page { min-height: 100vh; display: flex; align-items: flex-start; justify-content: center; padding: 28px 16px; background: var(--pl-canvas); font-family: var(--pl-font); color: var(--pl-text); }
.pp-card { width: 100%; max-width: 440px; background: var(--pl-surface); border: 1px solid var(--pl-border); border-radius: 14px; padding: 24px 22px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06); }
.pp-brand { display: flex; align-items: center; gap: 8px; font-weight: 700; color: var(--pl-teal); margin-bottom: 14px; }
.pp-brand-mark { display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 6px; background: var(--pl-teal); color: #ffffff; font-size: 18px; line-height: 1; }
.pp-title { margin: 0 0 16px; font-size: 22px; font-weight: 700; }
.pp-text { margin: 0 0 12px; font-size: 15px; color: var(--pl-muted); }
.pp-small { margin: 10px 0 0; font-size: 12px; color: var(--pl-subtle); }
.pp-error { margin: 10px 0 0; font-size: 13px; color: var(--pl-danger); background: var(--pl-danger-bg); border: 1px solid var(--pl-danger-border); border-radius: 8px; padding: 8px 12px; }
.pp-summary { display: grid; gap: 6px; padding: 12px 14px; background: var(--pl-canvas); border-radius: 10px; margin-bottom: 14px; }
.pp-summary-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 14px; }
.pp-items { list-style: none; margin: 0; padding: 0; }
.pp-item { display: flex; justify-content: space-between; gap: 12px; padding: 9px 2px; border-bottom: 1px solid #f1f5f9; font-size: 14px; }
.pp-discount { color: var(--pl-success); }
.pp-total { display: flex; justify-content: space-between; align-items: baseline; padding: 14px 2px 16px; font-size: 16px; }
.pp-total strong { font-size: 26px; font-variant-numeric: tabular-nums; }
.pp-pay-btn { width: 100%; padding: 14px 16px; border: none; border-radius: 10px; background: var(--pl-teal); color: #ffffff; font-family: inherit; font-size: 16px; font-weight: 700; cursor: pointer; }
.pp-pay-btn:hover:not(:disabled) { background: var(--pl-teal-hover); }
.pp-pay-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.pp-pay-btn:focus-visible { outline: 3px solid rgba(15, 118, 110, 0.35); outline-offset: 2px; }
`;
