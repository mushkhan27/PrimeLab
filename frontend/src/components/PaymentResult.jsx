import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// ===== Module 3 - where the payment gateway sends the person after paying (Argha) =====
// URL looks like /payment-result?status=paid&bill=BILL-123&tran=PL...
// This page is PUBLIC. A patient on a phone is not logged in, so it must not need a login.
// The status in the URL is only a message to show. The real payment state lives on the server.

const MESSAGES = {
    paid: {
        title: 'Payment received',
        text: 'Thank you. The payment was confirmed by the payment gateway and the bill is marked as paid.',
        tone: 'good'
    },
    hold: {
        title: 'Payment is being checked',
        text: 'Your money was received, but the payment needs a quick check by the lab. Please do not pay again. The lab will contact you if anything is needed.',
        tone: 'warn'
    },
    failed: {
        title: 'Payment did not go through',
        text: 'No money was taken for this bill. You can try again, or pay at the lab desk.',
        tone: 'bad'
    },
    cancelled: {
        title: 'Payment cancelled',
        text: 'You cancelled the payment. The bill is still unpaid, and you can try again whenever you are ready.',
        tone: 'warn'
    },
    mismatch: {
        title: 'We need to check this payment',
        text: 'The payment did not match the bill, so it was not accepted. Please show this page to the lab staff. If money was taken, it will be refunded.',
        tone: 'bad'
    }
};

const FALLBACK = {
    title: 'We could not find this payment',
    text: 'Please ask the lab staff to check your bill.',
    tone: 'warn'
};

export default function PaymentResult() {
    const [params] = useSearchParams();
    const { user } = useAuth();

    const status = params.get('status') || '';
    const bill = params.get('bill') || '';
    const tran = params.get('tran') || '';
    const message = MESSAGES[status] || FALLBACK;

    return (
        <div className="pr-page">
            <style>{styles}</style>
            <main className="pr-card">
                <div className={'pr-icon pr-icon-' + message.tone} aria-hidden="true">
                    {message.tone === 'good' ? '✓' : message.tone === 'bad' ? '!' : '…'}
                </div>
                <h1 className="pr-title">{message.title}</h1>
                <p className="pr-text">{message.text}</p>

                {(bill || tran) && (
                    <div className="pr-ref">
                        {bill && (
                            <div className="pr-ref-row">
                                <span>Bill</span>
                                <strong>{bill}</strong>
                            </div>
                        )}
                        {tran && (
                            <div className="pr-ref-row">
                                <span>Payment reference</span>
                                <strong className="pr-mono">{tran}</strong>
                            </div>
                        )}
                    </div>
                )}

                {/* Staff who are logged in can go back to the bills. Patients on a phone just close the page. */}
                {user && (
                    <Link to="/billing" className="pr-link">
                        Back to billing
                    </Link>
                )}
            </main>
        </div>
    );
}

const styles = `
.pr-page { min-height: 100vh; display: flex; align-items: flex-start; justify-content: center; padding: 40px 16px; background: var(--pl-canvas); font-family: var(--pl-font); color: var(--pl-text); }
.pr-card { width: 100%; max-width: 440px; background: var(--pl-surface); border: 1px solid var(--pl-border); border-radius: 14px; padding: 28px 24px; text-align: center; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06); }
.pr-icon { width: 56px; height: 56px; margin: 0 auto 14px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 700; }
.pr-icon-good { background: var(--pl-success-bg); color: var(--pl-success); }
.pr-icon-warn { background: var(--pl-warning-bg); color: var(--pl-warning); }
.pr-icon-bad { background: var(--pl-danger-bg); color: var(--pl-danger); }
.pr-title { margin: 0 0 10px; font-size: 22px; font-weight: 700; }
.pr-text { margin: 0 0 18px; font-size: 15px; color: var(--pl-muted); }
.pr-ref { text-align: left; background: var(--pl-canvas); border-radius: 10px; padding: 12px 14px; display: grid; gap: 6px; margin-bottom: 18px; }
.pr-ref-row { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
.pr-mono { font-family: var(--pl-mono); font-size: 12px; word-break: break-all; }
.pr-link { display: inline-block; padding: 10px 18px; border-radius: 8px; background: var(--pl-teal); color: #ffffff; font-weight: 600; text-decoration: none; }
.pr-link:hover { background: var(--pl-teal-hover); }
`;
