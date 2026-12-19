import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SERVER_URL, formatMoney, formatDateTime, getErrorMessage } from './moneyHelpers';

// ===== Module 3 - Security page (Argha) =====
// Managers and owners only. Four things on one page:
//  1. Payments that need a decision (held because risky, or the amount did not match)
//  2. Alerts the system raised (big discount, many cancels, large refund, fake payment message...)
//  3. The audit log: who did what, in order. Each line carries a fingerprint of the line before it.
//  4. "Verify log": checks the fingerprints, so a changed or removed line is caught.

const PAGE_SIZE = 25;
const ACTION_FILTERS = [
    { value: '', label: 'All actions' },
    { value: 'payment.', label: 'Payments' },
    { value: 'bill.', label: 'Bills' },
    { value: 'refund.', label: 'Refunds' },
    { value: 'discount.', label: 'Discount codes' },
    { value: 'paylink.', label: 'QR pay links' },
    { value: 'alert.', label: 'Alerts' }
];

function SecurityScreen() {
    const [overview, setOverview] = useState(null);
    const [attention, setAttention] = useState([]);
    const [alerts, setAlerts] = useState([]);
    const [alertFilter, setAlertFilter] = useState('Open');
    const [entries, setEntries] = useState([]);
    const [entryTotal, setEntryTotal] = useState(0);
    const [actionFilter, setActionFilter] = useState('');
    const [actorFilter, setActorFilter] = useState('');
    const [verifyResult, setVerifyResult] = useState(null);
    const [notes, setNotes] = useState({}); // alertId -> text
    const [message, setMessage] = useState({ type: '', text: '' });
    const [isBusy, setIsBusy] = useState(false);
    const [reloadCount, setReloadCount] = useState(0);

    function showMessage(type, text) {
        setMessage({ type, text });
    }

    // Loads the top cards, the payments that need attention and the alerts.
    useEffect(() => {
        let isCancelled = false;
        async function load() {
            try {
                const [overviewResponse, attentionResponse, alertsResponse] = await Promise.all([
                    api.get('/dashboard/security'),
                    api.get('/payments/attention'),
                    api.get('/alerts', { params: alertFilter === 'All' ? {} : { status: alertFilter } })
                ]);
                if (!isCancelled) {
                    setOverview(overviewResponse.data.data);
                    setAttention(attentionResponse.data.data.payments);
                    setAlerts(alertsResponse.data.data.alerts);
                }
            } catch (error) {
                if (!isCancelled) {
                    showMessage('error', getErrorMessage(error));
                }
            }
        }
        load();
        return () => {
            isCancelled = true;
        };
    }, [alertFilter, reloadCount]);

    // Loads the audit log (first page). "Load more" adds the next pages.
    useEffect(() => {
        let isCancelled = false;
        async function loadEntries() {
            try {
                const response = await api.get('/audit', { params: { action: actionFilter, actor: actorFilter, limit: PAGE_SIZE, skip: 0 } });
                if (!isCancelled) {
                    setEntries(response.data.data.entries);
                    setEntryTotal(response.data.data.total);
                }
            } catch (error) {
                if (!isCancelled) {
                    showMessage('error', getErrorMessage(error));
                }
            }
        }
        loadEntries();
        return () => {
            isCancelled = true;
        };
    }, [actionFilter, actorFilter, reloadCount]);

    // Live: reload when bills change (new alert, new payment on hold...).
    const reloadNow = useCallback(() => setReloadCount((count) => count + 1), []);
    useEffect(() => {
        const socket = io(SERVER_URL);
        socket.on('billing:paid', reloadNow);
        socket.on('billing:updated', reloadNow);
        return () => {
            socket.disconnect();
        };
    }, [reloadNow]);

    async function run(action) {
        setIsBusy(true);
        try {
            await action();
        } catch (error) {
            showMessage('error', getErrorMessage(error));
        } finally {
            setIsBusy(false);
        }
    }

    function handleLoadMore() {
        run(async () => {
            const response = await api.get('/audit', { params: { action: actionFilter, actor: actorFilter, limit: PAGE_SIZE, skip: entries.length } });
            setEntries((current) => current.concat(response.data.data.entries));
        });
    }

    function handleVerify() {
        run(async () => {
            const response = await api.get('/audit/verify');
            setVerifyResult(response.data.data);
        });
    }

    function handleReview(alert) {
        run(async () => {
            const response = await api.put('/alerts/' + alert._id + '/review', { note: notes[alert._id] || '' });
            showMessage('success', response.data.message);
            reloadNow();
        });
    }

    function handleApprove(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/approve');
            showMessage('success', response.data.message);
            reloadNow();
        });
    }

    function handleReject(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/reject', { reason: 'Rejected from the Security page' });
            showMessage('success', response.data.message);
            reloadNow();
        });
    }

    function handleRefundMismatch(tranId) {
        run(async () => {
            const response = await api.post('/payments/' + tranId + '/refund', { reason: 'Payment did not match the bill' });
            showMessage('success', response.data.message);
            reloadNow();
        });
    }

    return (
        <div className="sc-page">
            <style>{styles}</style>

            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Security</h1>
                    <p className="pl-page-subtitle">Risky payments, alerts, and a record of who did what that cannot be quietly changed.</p>
                </div>
                <div className="pl-header-actions">
                    <button type="button" className="pl-btn pl-btn-secondary" onClick={reloadNow}>Refresh</button>
                    <button type="button" className="pl-btn pl-btn-primary" onClick={handleVerify} disabled={isBusy}>Verify log</button>
                </div>
            </div>

            {message.text && <p className={'sc-message sc-message-' + message.type} role="status">{message.text}</p>}

            {verifyResult && (
                <div className={'sc-verify ' + (verifyResult.ok ? 'sc-verify-ok' : 'sc-verify-bad')} role="status">
                    <strong>{verifyResult.ok ? 'The audit log is intact.' : 'The audit log was changed!'}</strong>
                    <div>
                        {verifyResult.ok
                            ? 'Checked ' + verifyResult.total + ' lines. Every line matches the fingerprint of the line before it.'
                            : 'Line #' + verifyResult.badSeq + ': ' + verifyResult.reason}
                    </div>
                    {verifyResult.headHash && <div className="sc-mono">Latest fingerprint: {verifyResult.headHash}</div>}
                    {verifyResult.ok && <div className="sc-small">Tip: write this fingerprint down or screenshot it. If lines at the very end were deleted later, it will no longer match.</div>}
                </div>
            )}

            {overview && (
                <div className="pl-kpi-grid">
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Open alerts</div>
                        <div className={'pl-kpi-value' + (overview.openAlerts > 0 ? ' pl-text-warning' : '')}>{overview.openAlerts}</div>
                        <div className="pl-kpi-meta">{overview.highAlerts} marked High</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Payments to decide</div>
                        <div className={'pl-kpi-value' + (overview.needAttention > 0 ? ' pl-text-danger' : '')}>{overview.needAttention}</div>
                        <div className="pl-kpi-meta">On hold or not matching</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Audit log lines</div>
                        <div className="pl-kpi-value">{overview.auditTotal}</div>
                        <div className="pl-kpi-meta">Last: {formatDateTime(overview.lastEntryAt)}</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Alert rules</div>
                        <div className="sc-rules">
                            <div>Discount over {overview.rules.highDiscountPercent}%</div>
                            <div>Refund of {formatMoney(overview.rules.largeRefundAmount)} or more</div>
                            <div>{overview.rules.manyCancels}</div>
                        </div>
                    </div>
                </div>
            )}

            {/* ===== Payments that need a decision ===== */}
            <section className="sc-card">
                <h2 className="sc-card-title">Payments that need a decision</h2>
                {attention.length === 0 ? (
                    <p className="sc-muted">Nothing to decide. Held and mismatched payments will show up here.</p>
                ) : (
                    <ul className="sc-list">
                        {attention.map((payment) => (
                            <li key={payment.tranId} className="sc-list-item">
                                <div>
                                    <span className={'sc-chip sc-chip-' + payment.status.toLowerCase()}>{payment.status === 'OnHold' ? 'On hold' : 'Mismatch'}</span>{' '}
                                    <strong>{payment.billNumber}</strong> · {payment.patientName} · {formatMoney(payment.amount)}
                                    <div className="sc-small">
                                        {payment.status === 'OnHold'
                                            ? (payment.provider === 'stripe' ? 'Stripe' : 'SSLCommerz') + ' marked this payment as risky' + (payment.riskTitle ? ' (' + payment.riskTitle + ')' : '') + '. Check the patient, then approve or reject.'
                                            : 'The money did not match the bill, so the bill was not marked paid. Refund the patient.'}
                                    </div>
                                    <div className="sc-mono">{payment.tranId}</div>
                                </div>
                                <div className="sc-actions">
                                    {payment.status === 'OnHold' ? (
                                        <>
                                            <button type="button" className="pl-btn pl-btn-primary" onClick={() => handleApprove(payment.tranId)} disabled={isBusy}>Approve</button>
                                            <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleReject(payment.tranId)} disabled={isBusy}>Reject and refund</button>
                                        </>
                                    ) : (
                                        <button type="button" className="pl-btn pl-btn-primary" onClick={() => handleRefundMismatch(payment.tranId)} disabled={isBusy}>Refund</button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {/* ===== Alerts ===== */}
            <section className="sc-card">
                <div className="sc-card-head">
                    <h2 className="sc-card-title">Alerts</h2>
                    <div className="sc-tabs" role="group" aria-label="Alert filter">
                        {['Open', 'Reviewed', 'All'].map((name) => (
                            <button key={name} type="button" className={'sc-tab' + (alertFilter === name ? ' sc-tab-on' : '')} onClick={() => setAlertFilter(name)}>{name}</button>
                        ))}
                    </div>
                </div>
                {alerts.length === 0 ? (
                    <p className="sc-muted">{alertFilter === 'Open' ? 'No open alerts. Good.' : 'No alerts here.'}</p>
                ) : (
                    <ul className="sc-list">
                        {alerts.map((alert) => (
                            <li key={alert._id} className="sc-list-item">
                                <div>
                                    <span className={'sc-chip sc-sev-' + alert.severity.toLowerCase()}>{alert.severity}</span>{' '}
                                    <strong>{alert.message}</strong>
                                    <div className="sc-small">
                                        {formatDateTime(alert.createdAt)}
                                        {alert.billNumber ? ' · ' + alert.billNumber : ''}
                                        {alert.actorName ? ' · by ' + alert.actorName : ''}
                                    </div>
                                    {alert.status === 'Reviewed' && (
                                        <div className="sc-small">Reviewed by {alert.reviewedByName} on {formatDateTime(alert.reviewedAt)}{alert.reviewNote ? ': ' + alert.reviewNote : ''}</div>
                                    )}
                                </div>
                                {alert.status === 'Open' && (
                                    <div className="sc-actions">
                                        <input
                                            className="sc-input"
                                            type="text"
                                            placeholder="Note (optional)"
                                            aria-label={'Note for alert: ' + alert.message}
                                            value={notes[alert._id] || ''}
                                            onChange={(event) => setNotes({ ...notes, [alert._id]: event.target.value })}
                                        />
                                        <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleReview(alert)} disabled={isBusy}>Mark reviewed</button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {/* ===== Audit log ===== */}
            <section className="sc-card">
                <div className="sc-card-head">
                    <h2 className="sc-card-title">Audit log</h2>
                    <div className="sc-filters">
                        <select className="sc-input" value={actionFilter} onChange={(event) => setActionFilter(event.target.value)} aria-label="Filter by action">
                            {ACTION_FILTERS.map((item) => (
                                <option key={item.value} value={item.value}>{item.label}</option>
                            ))}
                        </select>
                        <input className="sc-input" type="text" placeholder="Search by person" aria-label="Filter by person" value={actorFilter} onChange={(event) => setActorFilter(event.target.value)} />
                    </div>
                </div>
                {entries.length === 0 ? (
                    <p className="sc-muted">No lines match.</p>
                ) : (
                    <>
                        <div className="sc-table-wrap">
                            <table className="sc-table">
                                <thead>
                                    <tr><th>#</th><th>When</th><th>Who</th><th>What happened</th><th>Fingerprint</th></tr>
                                </thead>
                                <tbody>
                                    {entries.map((entry) => (
                                        <tr key={entry.seq}>
                                            <td className="sc-num">{entry.seq}</td>
                                            <td className="sc-nowrap">{formatDateTime(entry.at)}</td>
                                            <td>{entry.actorName || 'System'}<div className="sc-small">{entry.actorRole}</div></td>
                                            <td>
                                                {entry.summary}
                                                <div className="sc-small">{entry.action}</div>
                                            </td>
                                            <td className="sc-mono" title={entry.hash}>{entry.hash.slice(0, 10)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="sc-more">
                            <span className="sc-small">Showing {entries.length} of {entryTotal}</span>
                            {entries.length < entryTotal && (
                                <button type="button" className="pl-btn pl-btn-secondary" onClick={handleLoadMore} disabled={isBusy}>Load more</button>
                            )}
                        </div>
                    </>
                )}
            </section>
        </div>
    );
}

// Only managers and owners may see this page. Everyone else gets a short message.
export default function Security() {
    const { user } = useAuth();
    if (!user || (user.role !== 'Manager' && user.role !== 'Owner')) {
        return (
            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Security</h1>
                    <p className="pl-page-subtitle">Only managers and owners can see this page.</p>
                </div>
            </div>
        );
    }
    return <SecurityScreen />;
}

const styles = `
.sc-page { max-width: 1240px; }
.sc-muted { margin: 0; color: var(--pl-muted); font-size: 14px; }
.sc-small { font-size: 12px; color: var(--pl-subtle); margin-top: 2px; }
.sc-mono { font-family: var(--pl-mono); font-size: 11px; color: var(--pl-subtle); margin-top: 3px; word-break: break-all; }
.sc-table .sc-mono { white-space: nowrap; word-break: normal; }
.sc-message { margin: 0 0 16px; padding: 10px 14px; border-radius: 8px; font-size: 14px; }
.sc-message-error { background: var(--pl-danger-bg); border: 1px solid var(--pl-danger-border); color: var(--pl-danger); }
.sc-message-success { background: var(--pl-success-bg); border: 1px solid #a7f3d0; color: #047857; }
.sc-verify { margin-bottom: 18px; padding: 14px 16px; border-radius: 10px; font-size: 14px; display: grid; gap: 4px; }
.sc-verify-ok { background: var(--pl-success-bg); border: 1px solid #a7f3d0; color: #065f46; }
.sc-verify-bad { background: var(--pl-danger-bg); border: 1px solid var(--pl-danger-border); color: #991b1b; }
.sc-rules { font-size: 13px; color: var(--pl-muted); display: grid; gap: 3px; margin-top: 6px; }

.sc-card { background: var(--pl-surface); border: 1px solid var(--pl-border); border-radius: 12px; padding: 20px 22px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
.sc-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.sc-card-title { margin: 0 0 10px; font-size: 16px; font-weight: 700; }
.sc-card-head .sc-card-title { margin: 0; }
.sc-list { list-style: none; margin: 0; padding: 0; }
.sc-list-item { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; padding: 12px 0; border-top: 1px solid #f1f5f9; font-size: 14px; }
.sc-list-item:first-child { border-top: none; padding-top: 0; }
.sc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.sc-chip { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.sc-chip-onhold, .sc-sev-medium { background: #ffedd5; color: #9a3412; }
.sc-chip-mismatch, .sc-sev-high { background: var(--pl-danger-bg); color: #b91c1c; }
.sc-sev-low { background: #e0f2fe; color: #075985; }

.sc-tabs { display: flex; gap: 6px; }
.sc-tab { padding: 6px 14px; border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; font-family: inherit; font-size: 13px; font-weight: 600; color: #334155; cursor: pointer; }
.sc-tab:hover { background: #f1f5f9; }
.sc-tab-on { background: var(--pl-teal); border-color: var(--pl-teal); color: #ffffff; }
.sc-tab-on:hover { background: var(--pl-teal-hover); }
.sc-tab:focus-visible { outline: 3px solid rgba(15, 118, 110, 0.4); outline-offset: 1px; }

.sc-filters { display: flex; flex-wrap: wrap; gap: 8px; }
.sc-input { padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 13px; color: var(--pl-text); background: #ffffff; }
.sc-input:focus { outline: none; border-color: var(--pl-teal); box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15); }

.sc-table-wrap { overflow-x: auto; width: 0; min-width: 100%; }
.sc-table { width: 100%; min-width: 640px; border-collapse: collapse; font-size: 13px; }
.sc-table th { text-align: left; font-size: 12px; font-weight: 600; color: var(--pl-subtle); padding: 8px 10px; border-bottom: 1px solid var(--pl-border); white-space: nowrap; }
.sc-table td { padding: 10px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
.sc-table tr:last-child td { border-bottom: none; }
.sc-num { font-variant-numeric: tabular-nums; color: var(--pl-subtle); }
.sc-nowrap { white-space: nowrap; }
.sc-more { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; }
.sc-page .pl-kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 900px) { .sc-page .pl-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .sc-page .pl-kpi-grid { grid-template-columns: minmax(0, 1fr); } }
`;
