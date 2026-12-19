import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import BillPayments from './BillPayments';
import { SERVER_URL } from './moneyHelpers';

// ===== Module 2 - Smart Billing & Discounts (Argha) =====
// What this screen does:
//  1. Shows patients whose tests are not billed yet, and makes a bill for them.
//  2. Lists all bills. Click one to see its tests, add a discount code, pay it or cancel it.
//  3. Shows the discount codes. Managers and owners can add codes and switch them on or off.

const paymentMethods = ['Cash', 'Card', 'Mobile Banking'];

// ----- Small helpers -----

// 1250 -> "৳1,250.00"
function formatMoney(amount) {
    const number = Number(amount) || 0;
    return '৳' + number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(dateText) {
    if (!dateText) {
        return '-';
    }
    return new Date(dateText).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Takes the message our API sent. If the server cannot be reached, says so clearly.
function getErrorMessage(error) {
    if (error.response && error.response.data && error.response.data.message) {
        return error.response.data.message;
    }
    return 'Cannot reach the server. Check that the backend is running on port 1631.';
}

// "10% off" or "৳100 off, bills from ৳1000"
function describeRule(discount) {
    let text = discount.discountType === 'percent' ? discount.discountValue + '% off' : formatMoney(discount.discountValue) + ' off';
    if (discount.minBillAmount > 0) {
        text += ', bills from ' + formatMoney(discount.minBillAmount);
    }
    return text;
}

export default function Billing() {
    const { user } = useAuth();
    const isStaff = Boolean(user) && user.role !== 'Patient';
    const canManage = Boolean(user) && (user.role === 'Manager' || user.role === 'Owner');

    // ----- Step 1: what the screen remembers -----
    const [bills, setBills] = useState([]);
    const [unbilled, setUnbilled] = useState([]);
    const [discounts, setDiscounts] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isBusy, setIsBusy] = useState(false);
    const [reloadCount, setReloadCount] = useState(0);

    const [statusMessage, setStatusMessage] = useState(null); // { type: 'success' | 'error', text }
    const [skippedItems, setSkippedItems] = useState([]);

    const [statusFilter, setStatusFilter] = useState('All');
    const [selectedBillId, setSelectedBillId] = useState('');
    const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);

    // Typed by the user
    const [newBillCode, setNewBillCode] = useState('');
    const [applyCode, setApplyCode] = useState('');
    const [payMethod, setPayMethod] = useState('Cash');

    // "Add a discount code" form
    const [formCode, setFormCode] = useState('');
    const [formType, setFormType] = useState('percent');
    const [formValue, setFormValue] = useState('');
    const [formMinBill, setFormMinBill] = useState('');
    const [formMaxUses, setFormMaxUses] = useState('');
    const [formExpires, setFormExpires] = useState('');

    // ----- Step 2: loading data from the backend -----

    function showMessage(type, text) {
        setStatusMessage({ type, text });
        setSkippedItems([]);
    }

    // Loads bills, patients to bill and discount codes. Runs when the screen opens,
    // and again every time "reloadCount" goes up (see reloadAll below).
    useEffect(() => {
        if (!isStaff) {
            return;
        }
        async function loadEverything() {
            try {
                const [billRes, unbilledRes, discountRes] = await Promise.all([
                    api.get('/bills'),
                    api.get('/bills/unbilled'),
                    api.get('/discounts')
                ]);
                setBills(billRes.data.data.bills);
                setUnbilled(unbilledRes.data.data.patients);
                setDiscounts(discountRes.data.data.discounts);
            } catch (error) {
                setStatusMessage({ type: 'error', text: getErrorMessage(error) });
            } finally {
                setIsLoading(false);
            }
        }
        loadEverything();
    }, [isStaff, reloadCount]);

    function reloadAll() {
        setReloadCount((count) => count + 1);
    }

    // Live: when a bill is paid or changed anywhere (for example a patient paying with the
    // QR code on their phone), load the bills again so this screen shows the new status.
    useEffect(() => {
        if (!isStaff) {
            return undefined;
        }
        const socket = io(SERVER_URL);
        function refresh() {
            setReloadCount((count) => count + 1);
        }
        socket.on('billing:paid', refresh);
        socket.on('billing:updated', refresh);
        return () => {
            socket.disconnect();
        };
    }, [isStaff]);

    // ----- Step 3: what happens when the user clicks something -----

    // Runs an action, turns the buttons off while it works, and shows any error.
    async function runAction(action) {
        setIsBusy(true);
        try {
            await action();
        } catch (error) {
            showMessage('error', getErrorMessage(error));
        } finally {
            setIsBusy(false);
        }
    }

    function handleSelectBill(billId) {
        setSelectedBillId(billId);
        setApplyCode('');
        setIsConfirmingCancel(false);
    }

    function handleCreateBill(patientId) {
        runAction(async () => {
            const body = { patientId };
            if (newBillCode.trim() !== '') {
                body.discountCode = newBillCode.trim();
            }
            const response = await api.post('/bills', body);
            showMessage('success', response.data.message);
            setSkippedItems(response.data.data.skipped);
            setNewBillCode('');
            handleSelectBill(response.data.data.bill._id);
            reloadAll();
        });
    }

    function handleApplyCode(event, billId) {
        event.preventDefault();
        runAction(async () => {
            const response = await api.put('/bills/' + billId + '/discount', { discountCode: applyCode });
            showMessage('success', response.data.message);
            setApplyCode('');
            reloadAll();
        });
    }

    function handleRemoveCode(billId) {
        runAction(async () => {
            const response = await api.delete('/bills/' + billId + '/discount');
            showMessage('success', response.data.message);
            reloadAll();
        });
    }

    function handlePay(billId) {
        runAction(async () => {
            const response = await api.put('/bills/' + billId + '/pay', { paymentMethod: payMethod });
            showMessage('success', response.data.message);
            reloadAll();
        });
    }

    function handleCancel(billId) {
        runAction(async () => {
            const response = await api.put('/bills/' + billId + '/cancel');
            showMessage('success', response.data.message);
            setIsConfirmingCancel(false);
            reloadAll();
        });
    }

    function handleSeedDiscounts() {
        runAction(async () => {
            const response = await api.post('/discounts/seed');
            showMessage('success', response.data.message);
            reloadAll();
        });
    }

    function handleToggleDiscount(discount) {
        runAction(async () => {
            const response = await api.put('/discounts/' + discount._id, { isActive: !discount.isActive });
            showMessage('success', response.data.message);
            reloadAll();
        });
    }

    function handleAddDiscount(event) {
        event.preventDefault();
        runAction(async () => {
            // Only send the optional fields when the user typed something.
            const body = { code: formCode, discountType: formType, discountValue: Number(formValue) };
            if (formMinBill !== '') {
                body.minBillAmount = Number(formMinBill);
            }
            if (formMaxUses !== '') {
                body.maxUses = Number(formMaxUses);
            }
            if (formExpires !== '') {
                body.expiresAt = formExpires;
            }
            const response = await api.post('/discounts', body);
            showMessage('success', response.data.message);
            setFormCode('');
            setFormValue('');
            setFormMinBill('');
            setFormMaxUses('');
            setFormExpires('');
            reloadAll();
        });
    }

    // ----- Step 4: numbers shown on the screen -----
    let toCollect = 0;
    let unpaidCount = 0;
    let collected = 0;
    let paidCount = 0;
    let discountsGiven = 0;
    bills.forEach((bill) => {
        if (bill.status === 'Unpaid') {
            toCollect += bill.totalAmount;
            unpaidCount += 1;
        }
        if (bill.status === 'Paid' || bill.status === 'Refunded') {
            // money that came in, minus any money given back
            collected += bill.totalAmount - (bill.refundedAmount || 0);
        }
        if (bill.status === 'Paid') {
            paidCount += 1;
        }
        if (bill.status !== 'Cancelled') {
            discountsGiven += bill.discountAmount;
        }
    });

    let waitingTotal = 0;
    unbilled.forEach((patient) => {
        waitingTotal += patient.subtotal;
    });

    const shownBills = bills.filter((bill) => statusFilter === 'All' || bill.status === statusFilter);
    const selectedBill = bills.find((bill) => bill._id === selectedBillId) || null;

    // ----- Step 5: what the screen looks like -----
    if (!isStaff) {
        return (
            <div className="bl-page">
                <style>{styles}</style>
                <div className="pl-page-header">
                    <div>
                        <h1 className="pl-page-title">Billing &amp; Discounts</h1>
                        <p className="pl-page-subtitle">Billing is for lab staff. Please sign in with a staff account.</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="bl-page">
            {/* All the styles for this screen. Every class starts with "bl-" so it cannot change other pages. */}
            <style>{styles}</style>

            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Billing &amp; Discounts</h1>
                    <p className="pl-page-subtitle">Bill patients for their tests, apply discount codes and record payments.</p>
                </div>
            </div>

            {/* Green box for success, red box for errors */}
            {statusMessage && (
                <div className={'bl-alert bl-alert-' + statusMessage.type} role={statusMessage.type === 'error' ? 'alert' : 'status'}>
                    <div>
                        <p>{statusMessage.text}</p>
                        {skippedItems.length > 0 && (
                            <ul className="bl-skipped">
                                {skippedItems.map((item) => (
                                    <li key={item.sampleId}>
                                        <strong>{item.sampleId}</strong> was left off the bill. {item.reason}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                    <button type="button" className="bl-alert-close" onClick={() => setStatusMessage(null)} aria-label="Close message">
                        ×
                    </button>
                </div>
            )}

            {/* Four numbers at the top */}
            <div className="pl-kpi-grid">
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">To collect</span>
                    <div className="pl-kpi-value pl-text-warning">{formatMoney(toCollect)}</div>
                    <span className="pl-kpi-meta">{unpaidCount} unpaid {unpaidCount === 1 ? 'bill' : 'bills'}</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Collected</span>
                    <div className="pl-kpi-value pl-text-teal">{formatMoney(collected)}</div>
                    <span className="pl-kpi-meta">{paidCount} paid {paidCount === 1 ? 'bill' : 'bills'}</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Discounts given</span>
                    <div className="pl-kpi-value">{formatMoney(discountsGiven)}</div>
                    <span className="pl-kpi-meta">On bills that are not cancelled</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Waiting to be billed</span>
                    <div className="pl-kpi-value">{unbilled.length}</div>
                    <span className="pl-kpi-meta">{unbilled.length === 1 ? 'patient' : 'patients'}, about {formatMoney(waitingTotal)}</span>
                </div>
            </div>

            {/* Card 1: patients to bill */}
            <section className="bl-card">
                <div className="bl-card-head">
                    <div>
                        <h2 className="bl-card-title">Waiting to be billed</h2>
                        <p className="bl-card-note">Tests that are registered but not on a bill yet.</p>
                    </div>
                    <div className="bl-inline-field">
                        <label htmlFor="blNewBillCode" className="bl-label">Discount code (optional)</label>
                        <input
                            id="blNewBillCode"
                            className="bl-input"
                            type="text"
                            placeholder="PRIME10"
                            value={newBillCode}
                            onChange={(event) => setNewBillCode(event.target.value)}
                        />
                    </div>
                </div>

                {isLoading ? (
                    <p className="bl-empty">Loading...</p>
                ) : unbilled.length === 0 ? (
                    <p className="bl-empty">Every test is already billed. New tests show up here after they are registered in Samples.</p>
                ) : (
                    <div className="bl-table-wrap">
                        <table className="bl-table">
                            <thead>
                                <tr>
                                    <th>Patient</th>
                                    <th>Tests</th>
                                    <th className="bl-right">Bill amount</th>
                                    <th className="bl-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {unbilled.map((patient) => (
                                    <tr key={patient.patientId}>
                                        <td>
                                            <div className="bl-strong">{patient.patientName}</div>
                                            <div className="bl-small">{patient.patientId}</div>
                                        </td>
                                        <td>
                                            {patient.tests.join(', ')}
                                            {patient.unpricedCount > 0 && (
                                                <div className="bl-warning-text">
                                                    {patient.unpricedCount} {patient.unpricedCount === 1 ? 'test has' : 'tests have'} no price and will be left off.
                                                </div>
                                            )}
                                        </td>
                                        <td className="bl-right">{formatMoney(patient.subtotal)}</td>
                                        <td className="bl-right">
                                            <button
                                                type="button"
                                                className="pl-btn pl-btn-primary"
                                                onClick={() => handleCreateBill(patient.patientId)}
                                                disabled={isBusy || patient.testCount === 0}
                                            >
                                                Create bill
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* Card 2: all bills */}
            <section className="bl-card">
                <div className="bl-card-head">
                    <div>
                        <h2 className="bl-card-title">Bills</h2>
                        <p className="bl-card-note">Click a bill to open it.</p>
                    </div>
                    <div className="bl-inline-field">
                        <label htmlFor="blStatusFilter" className="bl-label">Show</label>
                        <select
                            id="blStatusFilter"
                            className="bl-input"
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value)}
                        >
                            <option value="All">All bills</option>
                            <option value="Unpaid">Unpaid</option>
                            <option value="Paid">Paid</option>
                            <option value="OnHold">On hold</option>
                            <option value="Refunded">Refunded</option>
                            <option value="Cancelled">Cancelled</option>
                        </select>
                    </div>
                </div>

                {shownBills.length === 0 ? (
                    <p className="bl-empty">No bills here yet. Create one from the list above.</p>
                ) : (
                    <div className="bl-table-wrap">
                        <table className="bl-table">
                            <thead>
                                <tr>
                                    <th>Bill</th>
                                    <th>Patient</th>
                                    <th className="bl-right">Subtotal</th>
                                    <th className="bl-right">Discount</th>
                                    <th className="bl-right">Total</th>
                                    <th>Status</th>
                                    <th className="bl-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shownBills.map((bill) => (
                                    <tr key={bill._id} className={bill._id === selectedBillId ? 'bl-row-selected' : ''}>
                                        <td>
                                            <div className="bl-strong">{bill.billNumber}</div>
                                            <div className="bl-small">{formatDate(bill.createdAt)}</div>
                                        </td>
                                        <td>
                                            <div className="bl-strong">{bill.patientName}</div>
                                            <div className="bl-small">{bill.patientId}</div>
                                        </td>
                                        <td className="bl-right">{formatMoney(bill.subtotal)}</td>
                                        <td className="bl-right">
                                            {bill.discountAmount > 0 ? '-' + formatMoney(bill.discountAmount) : '-'}
                                            {bill.discountCode && <div className="bl-small">{bill.discountCode}</div>}
                                        </td>
                                        <td className="bl-right bl-strong">{formatMoney(bill.totalAmount)}</td>
                                        <td><StatusBadge status={bill.status} /></td>
                                        <td className="bl-right">
                                            <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleSelectBill(bill._id)}>
                                                Open
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* Card 3: the bill that is open */}
            {selectedBill && (
                <section className="bl-card bl-card-open">
                    <div className="bl-card-head">
                        <div>
                            <h2 className="bl-card-title">{selectedBill.billNumber}</h2>
                            <p className="bl-card-note">
                                {selectedBill.patientName} ({selectedBill.patientId})
                                {selectedBill.createdByName ? ', made by ' + selectedBill.createdByName : ''}
                            </p>
                        </div>
                        <StatusBadge status={selectedBill.status} />
                    </div>

                    <div className="bl-table-wrap">
                        <table className="bl-table">
                            <thead>
                                <tr>
                                    <th>Sample</th>
                                    <th>Test</th>
                                    <th className="bl-right">Price</th>
                                </tr>
                            </thead>
                            <tbody>
                                {selectedBill.items.map((item) => (
                                    <tr key={item.sampleId}>
                                        <td>{item.sampleId}</td>
                                        <td>{item.testType}</td>
                                        <td className="bl-right">{formatMoney(item.price)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <dl className="bl-summary">
                        <div>
                            <dt>Subtotal</dt>
                            <dd>{formatMoney(selectedBill.subtotal)}</dd>
                        </div>
                        <div>
                            <dt>Discount{selectedBill.discountCode ? ' (' + selectedBill.discountCode + ')' : ''}</dt>
                            <dd>{selectedBill.discountAmount > 0 ? '-' + formatMoney(selectedBill.discountAmount) : formatMoney(0)}</dd>
                        </div>
                        <div className="bl-summary-total">
                            <dt>Total to pay</dt>
                            <dd>{formatMoney(selectedBill.totalAmount)}</dd>
                        </div>
                    </dl>

                    {selectedBill.status === 'Unpaid' && (
                        <div className="bl-actions">
                            {/* Add or change the discount code */}
                            <form className="bl-action-box" onSubmit={(event) => handleApplyCode(event, selectedBill._id)}>
                                <label htmlFor="blApplyCode" className="bl-label">
                                    {selectedBill.discountCode ? 'Use a different code' : 'Discount code'}
                                </label>
                                <div className="bl-row">
                                    <input
                                        id="blApplyCode"
                                        className="bl-input"
                                        type="text"
                                        placeholder="PRIME10"
                                        value={applyCode}
                                        onChange={(event) => setApplyCode(event.target.value)}
                                    />
                                    <button type="submit" className="pl-btn pl-btn-secondary" disabled={isBusy || applyCode.trim() === ''}>
                                        Apply
                                    </button>
                                </div>
                                {selectedBill.discountCode && (
                                    <button
                                        type="button"
                                        className="bl-link-button"
                                        onClick={() => handleRemoveCode(selectedBill._id)}
                                        disabled={isBusy}
                                    >
                                        Remove {selectedBill.discountCode}
                                    </button>
                                )}
                            </form>

                            {/* Take the payment */}
                            <div className="bl-action-box">
                                <label htmlFor="blPayMethod" className="bl-label">Payment method</label>
                                <div className="bl-row">
                                    <select
                                        id="blPayMethod"
                                        className="bl-input"
                                        value={payMethod}
                                        onChange={(event) => setPayMethod(event.target.value)}
                                    >
                                        {paymentMethods.map((method) => (
                                            <option key={method} value={method}>{method}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        className="pl-btn pl-btn-primary"
                                        onClick={() => handlePay(selectedBill._id)}
                                        disabled={isBusy}
                                    >
                                        Mark as paid
                                    </button>
                                </div>
                            </div>

                            {/* Cancel (managers and owners only) */}
                            {canManage && (
                                <div className="bl-action-box">
                                    <span className="bl-label">Cancel this bill</span>
                                    {isConfirmingCancel ? (
                                        <div className="bl-row">
                                            <button
                                                type="button"
                                                className="pl-btn bl-btn-danger"
                                                onClick={() => handleCancel(selectedBill._id)}
                                                disabled={isBusy}
                                            >
                                                Yes, cancel it
                                            </button>
                                            <button type="button" className="pl-btn pl-btn-secondary" onClick={() => setIsConfirmingCancel(false)}>
                                                Keep it
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="bl-row">
                                            <button type="button" className="pl-btn pl-btn-secondary" onClick={() => setIsConfirmingCancel(true)}>
                                                Cancel bill
                                            </button>
                                            <span className="bl-small">The tests can be billed again.</span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Module 3: pay online, QR pay link, holds, refunds and the payment timeline */}
                    <BillPayments
                        bill={selectedBill}
                        canManage={canManage}
                        onChanged={(text) => {
                            showMessage('success', text);
                            reloadAll();
                        }}
                        onError={(text) => showMessage('error', text)}
                    />

                    {(selectedBill.status === 'Paid' || selectedBill.status === 'Refunded') && (
                        <p className="bl-note bl-note-paid">
                            Paid on {formatDate(selectedBill.paidAt)} by {selectedBill.paymentMethod || 'Cash'}.
                            {selectedBill.refundedAmount > 0 && ' Refunded so far: ' + formatMoney(selectedBill.refundedAmount) + '.'}
                        </p>
                    )}
                    {selectedBill.status === 'Cancelled' && (
                        <p className="bl-note">This bill was cancelled. Its tests can be billed again.</p>
                    )}
                </section>
            )}

            {/* Card 4: discount codes */}
            <section className="bl-card">
                <div className="bl-card-head">
                    <div>
                        <h2 className="bl-card-title">Discount codes</h2>
                        <p className="bl-card-note">
                            {canManage ? 'Switch codes on or off, or add a new one.' : 'Codes you can give to patients. Managers and owners can change them.'}
                        </p>
                    </div>
                    {canManage && (
                        <button type="button" className="pl-btn pl-btn-secondary" onClick={handleSeedDiscounts} disabled={isBusy}>
                            Load sample codes
                        </button>
                    )}
                </div>

                {discounts.length === 0 ? (
                    <p className="bl-empty">
                        {canManage ? 'No discount codes yet. Add one below, or load three sample codes.' : 'No discount codes yet. Ask a manager to add some.'}
                    </p>
                ) : (
                    <div className="bl-table-wrap">
                        <table className="bl-table">
                            <thead>
                                <tr>
                                    <th>Code</th>
                                    <th>Offer</th>
                                    <th>Used</th>
                                    <th>Expires</th>
                                    <th>Status</th>
                                    {canManage && <th className="bl-right">Action</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {discounts.map((discount) => (
                                    <tr key={discount._id}>
                                        <td className="bl-strong">{discount.code}</td>
                                        <td>{describeRule(discount)}</td>
                                        <td>{discount.timesUsed}{discount.maxUses ? ' of ' + discount.maxUses : ''}</td>
                                        <td>{discount.expiresAt ? formatDate(discount.expiresAt) : 'Never'}</td>
                                        <td>
                                            <span className={'bl-badge ' + (discount.isActive ? 'bl-badge-paid' : 'bl-badge-cancelled')}>
                                                {discount.isActive ? 'On' : 'Off'}
                                            </span>
                                        </td>
                                        {canManage && (
                                            <td className="bl-right">
                                                <button type="button" className="pl-btn pl-btn-secondary" onClick={() => handleToggleDiscount(discount)} disabled={isBusy}>
                                                    {discount.isActive ? 'Switch off' : 'Switch on'}
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {canManage && (
                    <form onSubmit={handleAddDiscount} className="bl-form">
                        <h3 className="bl-form-title">Add a discount code</h3>
                        <div className="bl-form-grid">
                            <div>
                                <label htmlFor="blFormCode" className="bl-label">Code</label>
                                <input id="blFormCode" className="bl-input" type="text" placeholder="EID15" value={formCode} onChange={(event) => setFormCode(event.target.value)} required />
                            </div>
                            <div>
                                <label htmlFor="blFormType" className="bl-label">Type</label>
                                <select id="blFormType" className="bl-input" value={formType} onChange={(event) => setFormType(event.target.value)}>
                                    <option value="percent">Percent off (%)</option>
                                    <option value="fixed">Taka off (৳)</option>
                                </select>
                            </div>
                            <div>
                                <label htmlFor="blFormValue" className="bl-label">{formType === 'percent' ? 'Percent' : 'Amount (৳)'}</label>
                                <input id="blFormValue" className="bl-input" type="number" min="0" max={formType === 'percent' ? '100' : undefined} step="any" placeholder={formType === 'percent' ? '15' : '100'} value={formValue} onChange={(event) => setFormValue(event.target.value)} required />
                            </div>
                            <div>
                                <label htmlFor="blFormMin" className="bl-label">Smallest bill (optional)</label>
                                <input id="blFormMin" className="bl-input" type="number" min="0" step="any" placeholder="0" value={formMinBill} onChange={(event) => setFormMinBill(event.target.value)} />
                            </div>
                            <div>
                                <label htmlFor="blFormMax" className="bl-label">Most uses (optional)</label>
                                <input id="blFormMax" className="bl-input" type="number" min="1" step="1" placeholder="No limit" value={formMaxUses} onChange={(event) => setFormMaxUses(event.target.value)} />
                            </div>
                            <div>
                                <label htmlFor="blFormExpires" className="bl-label">Expires on (optional)</label>
                                <input id="blFormExpires" className="bl-input" type="date" value={formExpires} onChange={(event) => setFormExpires(event.target.value)} />
                            </div>
                        </div>
                        <button type="submit" className="pl-btn pl-btn-primary" disabled={isBusy}>
                            Add code
                        </button>
                    </form>
                )}
            </section>
        </div>
    );
}

// ----- Small pieces used above -----

function StatusBadge({ status }) {
    return <span className={'bl-badge bl-badge-' + status.toLowerCase()}>{status === 'OnHold' ? 'On hold' : status}</span>;
}

// ----- The look of this screen. Colors come from the shared theme in index.css. -----
const styles = `
.bl-page { max-width: 1240px; }
.bl-page .pl-kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.bl-card {
  background: var(--pl-surface);
  border: 1px solid var(--pl-border);
  border-radius: 12px;
  padding: 20px 22px;
  margin-bottom: 20px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.bl-card-open { border-color: var(--pl-teal); }
.bl-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
}
.bl-card-title { margin: 0; font-size: 17px; font-weight: 700; }
.bl-card-note { margin: 3px 0 0; font-size: 13px; color: var(--pl-muted); }

.bl-label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; color: #334155; }
.bl-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-family: inherit;
  font-size: 14px;
  color: var(--pl-text);
  background: #ffffff;
}
.bl-input:focus {
  outline: none;
  border-color: var(--pl-teal);
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15);
}
.bl-inline-field { min-width: 200px; }

.bl-table-wrap { overflow-x: auto; width: 0; min-width: 100%; }
.bl-table { width: 100%; min-width: 560px; border-collapse: collapse; font-size: 14px; }
.bl-table th {
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: var(--pl-subtle);
  padding: 8px 10px;
  border-bottom: 1px solid var(--pl-border);
  white-space: nowrap;
}
.bl-table td { padding: 11px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
.bl-table tr:last-child td { border-bottom: none; }
.bl-right { text-align: right !important; font-variant-numeric: tabular-nums; }
.bl-strong { font-weight: 600; }
.bl-small { font-size: 12px; color: var(--pl-subtle); }
.bl-row-selected td { background: var(--pl-teal-soft); }
.bl-warning-text { font-size: 12px; color: var(--pl-warning); margin-top: 3px; }
.bl-empty { margin: 0; padding: 18px 4px; color: var(--pl-muted); font-size: 14px; }

.bl-badge {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
}
.bl-badge-unpaid { background: var(--pl-warning-bg); color: #92400e; }
.bl-badge-paid { background: var(--pl-success-bg); color: #047857; }
.bl-badge-cancelled { background: #f1f5f9; color: var(--pl-subtle); }
.bl-badge-onhold { background: #ffedd5; color: #9a3412; }
.bl-badge-refunded { background: #e0f2fe; color: #075985; }

.bl-summary { margin: 16px 0 0 auto; max-width: 340px; }
.bl-summary > div { display: flex; justify-content: space-between; padding: 6px 0; font-size: 14px; }
.bl-summary dt { color: var(--pl-muted); }
.bl-summary dd { margin: 0; font-variant-numeric: tabular-nums; }
.bl-summary-total { border-top: 1px solid var(--pl-border); margin-top: 4px; padding-top: 10px !important; }
.bl-summary-total dt { color: var(--pl-text); font-weight: 700; }
.bl-summary-total dd { font-size: 20px; font-weight: 700; color: var(--pl-teal); }

.bl-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 14px;
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px solid var(--pl-border);
}
.bl-action-box { display: flex; flex-direction: column; gap: 6px; }
.bl-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.bl-row .bl-input { flex: 1; min-width: 120px; width: auto; }
.bl-link-button {
  align-self: flex-start;
  background: none;
  border: none;
  padding: 0;
  font-family: inherit;
  font-size: 13px;
  color: var(--pl-danger);
  cursor: pointer;
  text-decoration: underline;
}
.bl-btn-danger { background: var(--pl-danger); color: #ffffff; }
.bl-btn-danger:hover:not(:disabled) { background: #b91c1c; }
.bl-note { margin: 16px 0 0; font-size: 14px; color: var(--pl-muted); }
.bl-note-paid { color: #047857; font-weight: 600; }

.bl-form { margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--pl-border); }
.bl-form-title { margin: 0 0 12px; font-size: 15px; font-weight: 700; }
.bl-form-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}

.bl-alert {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 8px;
  border: 1px solid;
  margin-bottom: 18px;
  font-size: 14px;
}
.bl-alert p { margin: 0; }
.bl-alert-success { background: var(--pl-success-bg); border-color: #a7f3d0; color: #065f46; }
.bl-alert-error { background: var(--pl-danger-bg); border-color: var(--pl-danger-border); color: #991b1b; }
.bl-alert-close { background: none; border: none; font-size: 20px; line-height: 1; cursor: pointer; color: inherit; }
.bl-skipped { margin: 8px 0 0; padding-left: 18px; font-size: 13px; }

@media (max-width: 900px) {
  .bl-page .pl-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bl-form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .bl-page .pl-kpi-grid { grid-template-columns: 1fr; }
  .bl-form-grid { grid-template-columns: 1fr; }
  .bl-card { padding: 16px; }
}
`;
