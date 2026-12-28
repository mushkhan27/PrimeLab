import { useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE_URL } from '../api/client';

// Module 1 - Doctor Commission Calculator (Argha)
//
// This screen shows how much money we owe each referring doctor.
// It talks to these backend routes (see routes/commissionRoutes.js):
//   GET  /api/doctors                     -> list of doctors
//   POST /api/doctors/seed                -> add 3 sample doctors
//   POST /api/doctors                     -> add one doctor
//   PUT  /api/doctors/:doctorId           -> change a doctor's commission rate
//   GET  /api/doctors/:doctorId/ledger    -> one doctor's entries and totals
//   POST /api/commissions/log             -> log one commission by hand
//   POST /api/commissions/sync            -> log commissions for all Completed samples
//   PUT  /api/commissions/:entryId/pay    -> mark one entry as paid

// All requests go to the backend on port 1631.
// (If we add login later, the token can be added to this one object.)
const api = axios.create({
    baseURL: API_BASE_URL
});

// Test names the backend already has a default price for.
const knownTests = ['Blood Sugar', 'CBC', 'Lipid Profile', 'HbA1c', 'Dengue', 'Thyroid Panel'];

// ---------- Small helper functions ----------

// Show money like: ৳1,250.50
function formatMoney(amount) {
    const number = Number(amount) || 0;
    return '৳' + number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Show a date like: 4 Dec 2026
function formatDate(dateText) {
    if (!dateText) {
        return '';
    }
    return new Date(dateText).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Get a readable message out of an error from the backend.
function getErrorMessage(error) {
    if (error.response && error.response.data && error.response.data.message) {
        return error.response.data.message;
    }
    return 'Cannot reach the server. Check that the backend is running on port 1631.';
}

// ---------- The screen ----------

export default function DoctorCommissions() {
    // ----- Step 1: the data this screen remembers (React state) -----
    const [doctors, setDoctors] = useState([]);
    const [isLoadingDoctors, setIsLoadingDoctors] = useState(true);
    const [selectedDoctorId, setSelectedDoctorId] = useState('');
    const [ledger, setLedger] = useState(null);

    // The green or red box at the top: { type: 'success' | 'error', text: '...' }
    const [statusMessage, setStatusMessage] = useState(null);
    const [skippedSamples, setSkippedSamples] = useState([]);
    const [isBusy, setIsBusy] = useState(false);

    // "Add a doctor" form
    const [newDoctorName, setNewDoctorName] = useState('');
    const [newDoctorSpecialty, setNewDoctorSpecialty] = useState('');
    const [newDoctorPercent, setNewDoctorPercent] = useState('10');

    // "Log a commission" form
    const [logDoctorId, setLogDoctorId] = useState('');
    const [logSampleId, setLogSampleId] = useState('');
    const [logPatientId, setLogPatientId] = useState('');
    const [logTestType, setLogTestType] = useState('');
    const [logTestPrice, setLogTestPrice] = useState('');

    // Changing the selected doctor's commission rate
    const [editPercent, setEditPercent] = useState('');

    // ----- Step 2: loading data from the backend -----

    function showMessage(type, text) {
        setStatusMessage({ type, text });
        setSkippedSamples([]);
    }

    async function loadDoctors() {
        try {
            const response = await api.get('/doctors');
            setDoctors(response.data.data.doctors);
        } catch (error) {
            showMessage('error', getErrorMessage(error));
        } finally {
            setIsLoadingDoctors(false);
        }
    }

    async function loadLedger(doctorId) {
        try {
            const response = await api.get('/doctors/' + doctorId + '/ledger');
            setLedger(response.data.data);
            setEditPercent(String(response.data.data.doctor.commissionPercent));
        } catch (error) {
            showMessage('error', getErrorMessage(error));
        }
    }

    // Reload the doctor list, and the open ledger too.
    async function refreshAll(doctorIdToShow) {
        await loadDoctors();
        if (doctorIdToShow) {
            await loadLedger(doctorIdToShow);
        }
    }

    // Load the doctors once, when the screen opens.
    useEffect(() => {
        api.get('/doctors')
            .then((response) => setDoctors(response.data.data.doctors))
            .catch((error) => showMessage('error', getErrorMessage(error)))
            .finally(() => setIsLoadingDoctors(false));
    }, []);

    // ----- Step 3: what happens when the user clicks something -----

    // Runs an action, disables the buttons while it works, and shows any error.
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

    function handleSelectDoctor(doctorId) {
        setSelectedDoctorId(doctorId);
        setLogDoctorId(doctorId);
        loadLedger(doctorId);
    }

    function handleLoadSampleDoctors() {
        runAction(async () => {
            const response = await api.post('/doctors/seed');
            showMessage('success', response.data.message);
            await loadDoctors();
        });
    }

    function handleAddDoctor(event) {
        event.preventDefault();
        runAction(async () => {
            const response = await api.post('/doctors', {
                doctorName: newDoctorName,
                specialty: newDoctorSpecialty,
                commissionPercent: Number(newDoctorPercent)
            });
            showMessage('success', response.data.message);
            setNewDoctorName('');
            setNewDoctorSpecialty('');
            setNewDoctorPercent('10');
            await loadDoctors();
        });
    }

    function handleSaveRate() {
        runAction(async () => {
            const response = await api.put('/doctors/' + selectedDoctorId, {
                commissionPercent: Number(editPercent)
            });
            showMessage('success', response.data.message + ' New entries will use the new rate.');
            await refreshAll(selectedDoctorId);
        });
    }

    function handleSync() {
        runAction(async () => {
            const response = await api.post('/commissions/sync');
            showMessage('success', response.data.message);
            setSkippedSamples(response.data.data.skipped);
            await refreshAll(selectedDoctorId);
        });
    }

    function handleLogCommission(event) {
        event.preventDefault();
        runAction(async () => {
            // Only send the optional fields when the user typed something.
            const body = { sampleId: logSampleId, doctorId: logDoctorId, testType: logTestType };
            if (logPatientId) {
                body.patientId = logPatientId;
            }
            if (logTestPrice) {
                body.testPrice = Number(logTestPrice);
            }

            const response = await api.post('/commissions/log', body);
            showMessage('success', response.data.message);
            setLogSampleId('');
            setLogPatientId('');
            setLogTestType('');
            setLogTestPrice('');

            // Show the ledger of the doctor we just logged for.
            setSelectedDoctorId(logDoctorId);
            await refreshAll(logDoctorId);
        });
    }

    function handlePay(entryId) {
        runAction(async () => {
            const response = await api.put('/commissions/' + entryId + '/pay');
            showMessage('success', response.data.message);
            await refreshAll(selectedDoctorId);
        });
    }

    // ----- Step 4: numbers shown on the screen -----
    let totalOwedAllDoctors = 0;
    doctors.forEach((doctor) => {
        totalOwedAllDoctors += doctor.owedCommission;
    });

    // ----- Step 5: what the screen looks like -----
    return (
        <div className="dc-page">
            {/* All the styles for this screen. Every class starts with "dc-" so it cannot change other pages. */}
            <style>{styles}</style>

            {/* Title and the sync button */}
            <div className="dc-header">
                <div>
                    <h2 className="dc-title">Doctor commissions</h2>
                    <p className="dc-subtitle">Money owed to referring doctors for completed tests.</p>
                </div>
                <button
                    type="button"
                    className="dc-btn dc-btn-primary"
                    onClick={handleSync}
                    disabled={isBusy}
                    title="Adds a commission for every sample that is marked Completed and not logged yet"
                >
                    Sync completed samples
                </button>
            </div>

            {/* Green box for success, red box for errors */}
            {statusMessage && (
                <AlertBox type={statusMessage.type} onClose={() => setStatusMessage(null)}>
                    <p>{statusMessage.text}</p>
                    {skippedSamples.length > 0 && (
                        <div className="dc-skipped">
                            <p className="dc-strong">These samples were skipped:</p>
                            <ul>
                                {skippedSamples.map((item) => (
                                    <li key={item.sampleId}>
                                        <span className="dc-strong">{item.sampleId}</span>: {item.reason}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </AlertBox>
            )}

            {/* Card 1: all doctors */}
            <section className="dc-card">
                <div className="dc-card-header">
                    <h3 className="dc-card-title">Doctors</h3>
                    <p className="dc-muted">
                        Total owed <span className="dc-strong dc-num">{formatMoney(totalOwedAllDoctors)}</span>
                    </p>
                </div>

                {isLoadingDoctors && <p className="dc-empty">Loading doctors...</p>}

                {!isLoadingDoctors && doctors.length === 0 && (
                    <div className="dc-empty">
                        <p>No doctors yet. Add one with the form below, or start with three sample doctors.</p>
                        <button
                            type="button"
                            className="dc-btn dc-btn-secondary dc-mt"
                            onClick={handleLoadSampleDoctors}
                            disabled={isBusy}
                        >
                            Load sample doctors
                        </button>
                    </div>
                )}

                {doctors.length > 0 && (
                    <div className="dc-table-wrap">
                        <table className="dc-table">
                            <thead>
                                <tr>
                                    <th>Doctor</th>
                                    <th className="dc-right">Commission rate</th>
                                    <th className="dc-right">Owed</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {doctors.map((doctor) => (
                                    <tr key={doctor._id} className={doctor._id === selectedDoctorId ? 'dc-row-selected' : ''}>
                                        <td>
                                            <p className="dc-strong">{doctor.doctorName}</p>
                                            {doctor.specialty && <p className="dc-small">{doctor.specialty}</p>}
                                        </td>
                                        <td className="dc-right dc-num">{doctor.commissionPercent}%</td>
                                        <td className="dc-right dc-strong dc-num">{formatMoney(doctor.owedCommission)}</td>
                                        <td className="dc-right">
                                            <button
                                                type="button"
                                                className="dc-btn dc-btn-link"
                                                onClick={() => handleSelectDoctor(doctor._id)}
                                            >
                                                View ledger
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* Card 2: the ledger of the selected doctor */}
            <section className="dc-card">
                {!ledger && (
                    <div className="dc-empty">
                        <h3 className="dc-card-title">Ledger</h3>
                        <p className="dc-mt">Choose a doctor above to see every commission entry.</p>
                    </div>
                )}

                {ledger && (
                    <div>
                        <div className="dc-card-header">
                            <div>
                                <h3 className="dc-card-title">{ledger.doctor.doctorName}</h3>
                                <p className="dc-muted">{ledger.doctor.specialty || 'Referring doctor'}</p>
                            </div>
                            <div className="dc-totals">
                                <div className="dc-right">
                                    <p className="dc-small">Owed</p>
                                    <p className="dc-total dc-owed dc-num">{formatMoney(ledger.totalOwed)}</p>
                                </div>
                                <div className="dc-right">
                                    <p className="dc-small">Paid</p>
                                    <p className="dc-total dc-paid dc-num">{formatMoney(ledger.totalPaid)}</p>
                                </div>
                            </div>
                        </div>

                        {/* Change the commission rate */}
                        <div className="dc-rate-bar">
                            <div className="dc-rate-field">
                                <label htmlFor="dcEditPercent" className="dc-label">
                                    Commission rate (%)
                                </label>
                                <input
                                    id="dcEditPercent"
                                    className="dc-input"
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.5"
                                    value={editPercent}
                                    onChange={(event) => setEditPercent(event.target.value)}
                                />
                            </div>
                            <button
                                type="button"
                                className="dc-btn dc-btn-secondary"
                                onClick={handleSaveRate}
                                disabled={isBusy || editPercent === ''}
                            >
                                Save rate
                            </button>
                            <p className="dc-small">Only new entries use the new rate.</p>
                        </div>

                        {ledger.entries.length === 0 && (
                            <p className="dc-empty">
                                No commission entries yet. They appear here when a sample is marked Completed.
                            </p>
                        )}

                        {ledger.entries.length > 0 && (
                            <div className="dc-table-wrap">
                                <table className="dc-table">
                                    <thead>
                                        <tr>
                                            <th>Sample</th>
                                            <th>Test</th>
                                            <th className="dc-right">Price</th>
                                            <th className="dc-right">Rate</th>
                                            <th className="dc-right">Commission</th>
                                            <th>Status</th>
                                            <th></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {ledger.entries.map((entry) => (
                                            <tr key={entry._id}>
                                                <td>
                                                    <p className="dc-strong">{entry.sampleId}</p>
                                                    {entry.patientId && <p className="dc-small">Patient {entry.patientId}</p>}
                                                </td>
                                                <td>{entry.testType}</td>
                                                <td className="dc-right dc-num">{formatMoney(entry.testPrice)}</td>
                                                <td className="dc-right dc-num">{entry.commissionPercent}%</td>
                                                <td className="dc-right dc-strong dc-num">{formatMoney(entry.commissionAmount)}</td>
                                                <td>
                                                    <StatusBadge status={entry.status} />
                                                </td>
                                                <td className="dc-right">
                                                    {entry.status === 'Owed' && (
                                                        <button
                                                            type="button"
                                                            className="dc-btn dc-btn-secondary"
                                                            onClick={() => handlePay(entry._id)}
                                                            disabled={isBusy}
                                                        >
                                                            Mark as paid
                                                        </button>
                                                    )}
                                                    {entry.status === 'Paid' && (
                                                        <span className="dc-small">Paid {formatDate(entry.paidAt)}</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* Two forms side by side */}
            <div className="dc-forms">
                {/* Card 3: add a doctor */}
                <section className="dc-card dc-card-form">
                    <h3 className="dc-card-title">Add a doctor</h3>
                    <form onSubmit={handleAddDoctor} className="dc-form">
                        <div>
                            <label htmlFor="dcNewDoctorName" className="dc-label">Name</label>
                            <input
                                id="dcNewDoctorName"
                                className="dc-input"
                                type="text"
                                required
                                value={newDoctorName}
                                onChange={(event) => setNewDoctorName(event.target.value)}
                                placeholder="Dr. Rahman"
                            />
                        </div>
                        <div>
                            <label htmlFor="dcNewDoctorSpecialty" className="dc-label">Specialty</label>
                            <input
                                id="dcNewDoctorSpecialty"
                                className="dc-input"
                                type="text"
                                value={newDoctorSpecialty}
                                onChange={(event) => setNewDoctorSpecialty(event.target.value)}
                                placeholder="Medicine"
                            />
                        </div>
                        <div>
                            <label htmlFor="dcNewDoctorPercent" className="dc-label">Commission rate (%)</label>
                            <input
                                id="dcNewDoctorPercent"
                                className="dc-input"
                                type="number"
                                required
                                min="0"
                                max="100"
                                step="0.5"
                                value={newDoctorPercent}
                                onChange={(event) => setNewDoctorPercent(event.target.value)}
                            />
                        </div>
                        <button type="submit" className="dc-btn dc-btn-primary dc-full" disabled={isBusy}>
                            Add doctor
                        </button>
                    </form>
                </section>

                {/* Card 4: log a commission by hand */}
                <section className="dc-card dc-card-form">
                    <h3 className="dc-card-title">Log a commission</h3>
                    <p className="dc-muted dc-mt">
                        This happens by itself when a sample is marked Completed. Use this form to add one by hand.
                    </p>
                    <form onSubmit={handleLogCommission} className="dc-form">
                        <div>
                            <label htmlFor="dcLogDoctorId" className="dc-label">Doctor</label>
                            <select
                                id="dcLogDoctorId"
                                className="dc-input"
                                required
                                value={logDoctorId}
                                onChange={(event) => setLogDoctorId(event.target.value)}
                            >
                                <option value="">Choose a doctor</option>
                                {doctors.map((doctor) => (
                                    <option key={doctor._id} value={doctor._id}>
                                        {doctor.doctorName}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="dc-two-cols">
                            <div>
                                <label htmlFor="dcLogSampleId" className="dc-label">Sample ID</label>
                                <input
                                    id="dcLogSampleId"
                                    className="dc-input"
                                    type="text"
                                    required
                                    value={logSampleId}
                                    onChange={(event) => setLogSampleId(event.target.value)}
                                    placeholder="S-1001"
                                />
                            </div>
                            <div>
                                <label htmlFor="dcLogPatientId" className="dc-label">Patient ID</label>
                                <input
                                    id="dcLogPatientId"
                                    className="dc-input"
                                    type="text"
                                    value={logPatientId}
                                    onChange={(event) => setLogPatientId(event.target.value)}
                                    placeholder="P-1"
                                />
                            </div>
                        </div>
                        <div>
                            <label htmlFor="dcLogTestType" className="dc-label">Test</label>
                            <input
                                id="dcLogTestType"
                                className="dc-input"
                                type="text"
                                required
                                list="dcKnownTests"
                                value={logTestType}
                                onChange={(event) => setLogTestType(event.target.value)}
                                placeholder="CBC"
                            />
                            <datalist id="dcKnownTests">
                                {knownTests.map((testName) => (
                                    <option key={testName} value={testName} />
                                ))}
                            </datalist>
                        </div>
                        <div>
                            <label htmlFor="dcLogTestPrice" className="dc-label">Price (optional)</label>
                            <input
                                id="dcLogTestPrice"
                                className="dc-input"
                                type="number"
                                min="0"
                                step="any"
                                value={logTestPrice}
                                onChange={(event) => setLogTestPrice(event.target.value)}
                                placeholder="Leave empty to use the default price"
                            />
                        </div>
                        <button type="submit" className="dc-btn dc-btn-primary dc-full" disabled={isBusy}>
                            Log commission
                        </button>
                    </form>
                </section>
            </div>
        </div>
    );
}

// ---------- Two small pieces used above ----------

// The green (success) or red (error) message box.
function AlertBox({ type, onClose, children }) {
    const isError = type === 'error';

    return (
        <div
            role={isError ? 'alert' : 'status'}
            className={'dc-alert ' + (isError ? 'dc-alert-error' : 'dc-alert-success')}
        >
            <div>{children}</div>
            <button type="button" className="dc-alert-close" onClick={onClose} aria-label="Close message">
                &times;
            </button>
        </div>
    );
}

// A small coloured label: "Owed" (amber) or "Paid" (green).
function StatusBadge({ status }) {
    return <span className={'dc-badge ' + (status === 'Paid' ? 'dc-badge-paid' : 'dc-badge-owed')}>{status}</span>;
}

// ---------- The styles (plain CSS, only used by this screen) ----------

const styles = `
.dc-page {
    text-align: left;
    background: #f8fafc;
    color: #1e293b;
    color-scheme: light;
    font: 14px/1.5 system-ui, 'Segoe UI', Roboto, sans-serif;
    letter-spacing: normal;
    padding: 20px;
    border-radius: 12px;
}
.dc-page *, .dc-page *::before, .dc-page *::after { box-sizing: border-box; }
.dc-page p { margin: 0; }
.dc-page h2, .dc-page h3 { margin: 0; font-family: inherit; letter-spacing: normal; line-height: 1.3; }

.dc-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
.dc-page .dc-title { font-size: 24px; font-weight: 600; color: #0f172a; }
.dc-subtitle { margin-top: 4px; color: #475569; }

.dc-strong { font-weight: 600; color: #0f172a; }
.dc-muted { color: #475569; }
.dc-small { font-size: 12px; color: #64748b; }
.dc-num { font-variant-numeric: tabular-nums; }
.dc-right { text-align: right; }
.dc-mt { margin-top: 8px; }
.dc-full { width: 100%; }

/* Cards: white, thin border, soft shadow, rounded corners */
.dc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06); margin-bottom: 24px; overflow: hidden; }
.dc-card-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 20px; border-bottom: 1px solid #e2e8f0; }
.dc-page .dc-card-title { font-size: 16px; font-weight: 600; color: #0f172a; }
.dc-card-form { padding: 20px; margin-bottom: 0; }
.dc-empty { padding: 28px 20px; color: #475569; }

/* Tables */
/* width 0 + min-width 100%: a wide table scrolls inside its card instead of stretching the whole page */
.dc-table-wrap { overflow-x: auto; width: 0; min-width: 100%; }
.dc-table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }
.dc-table th { padding: 10px 20px; font-weight: 500; color: #64748b; border-bottom: 1px solid #e2e8f0; }
.dc-table td { padding: 12px 20px; border-bottom: 1px solid #f1f5f9; color: #334155; }
.dc-table tbody tr:last-child td { border-bottom: 0; }
.dc-table .dc-right { text-align: right; }
.dc-row-selected td { background: #eff6ff; }

/* Ledger header numbers and rate bar */
.dc-totals { display: flex; gap: 28px; }
.dc-total { font-size: 18px; font-weight: 600; }
.dc-owed { color: #b45309; }
.dc-paid { color: #047857; }
.dc-rate-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; padding: 12px 20px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
.dc-rate-field { width: 140px; }
.dc-rate-bar .dc-small { padding-bottom: 8px; }

/* Forms */
.dc-forms { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
.dc-form { display: grid; gap: 12px; margin-top: 16px; }
.dc-two-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.dc-label { display: block; margin-bottom: 4px; font-size: 13px; font-weight: 500; color: #334155; }
.dc-input { display: block; width: 100%; padding: 8px 12px; font: inherit; color: #0f172a; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; }
.dc-input::placeholder { color: #94a3b8; }
.dc-input:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.35); }

/* Buttons */
.dc-btn { font: inherit; font-weight: 500; padding: 8px 14px; border-radius: 8px; border: 1px solid transparent; cursor: pointer; }
.dc-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.45); }
.dc-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dc-btn-primary { background: #2563eb; color: #fff; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.15); }
.dc-btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.dc-btn-secondary { background: #fff; color: #334155; border-color: #cbd5e1; }
.dc-btn-secondary:hover:not(:disabled) { background: #f1f5f9; }
.dc-btn-link { background: transparent; color: #1d4ed8; padding: 6px 10px; }
.dc-btn-link:hover:not(:disabled) { background: #dbeafe; }

/* Green and red message boxes */
.dc-alert { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 12px 16px; margin-bottom: 20px; border: 1px solid; border-radius: 8px; }
.dc-alert-success { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
.dc-alert-error { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
.dc-alert-close { background: transparent; border: 0; color: inherit; font-size: 20px; line-height: 1; padding: 0 4px; opacity: 0.6; cursor: pointer; border-radius: 4px; }
.dc-alert-close:hover { opacity: 1; }
.dc-alert-close:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.45); }
.dc-skipped { margin-top: 8px; color: #92400e; }
.dc-skipped ul { margin: 4px 0 0; padding-left: 20px; }
.dc-alert .dc-strong { color: inherit; }
.dc-skipped .dc-strong { color: #92400e; }

/* Status badges */
.dc-badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; }
.dc-badge-owed { background: #fef3c7; color: #92400e; }
.dc-badge-paid { background: #d1fae5; color: #065f46; }

@media (max-width: 760px) {
    .dc-forms { grid-template-columns: minmax(0, 1fr); }
    .dc-page { padding: 12px; }
}
`;
