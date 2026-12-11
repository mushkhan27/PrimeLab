import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './InventoryModule.css';
import './ReportVerification.css';

export default function ReportVerification() {
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState('issue'); // 'issue' | 'verify'
  const [reports, setReports] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  // Issue New Report Form State
  const [patientName, setPatientName] = useState('');
  const [patientId, setPatientId] = useState('');
  const [sampleId, setSampleId] = useState('');
  const [testType, setTestType] = useState('Blood Sugar (Fasting)');
  const [resultValue, setResultValue] = useState('');

  // QR Verifier / Scanner State
  const [lookupId, setLookupId] = useState('');
  const [verifyOutcome, setVerifyOutcome] = useState(null); // { valid: bool, message: string, report?: object }

  async function fetchReports(selectFirst) {
    try {
      const res = await api.get('/reports');
      const list = res.data.data || [];
      setReports(list);
      if (selectFirst && list.length > 0) {
        setSelectedReport(list[0]);
      }
    } catch (err) {
      console.error('Failed to load reports:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReports(true);
  }, []);

  async function handleIssueReport(e) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);

    try {
      const res = await api.post('/reports', {
        patientName,
        patientId,
        sampleId,
        testType,
        resultValue: Number(resultValue),
        issuedBy: user?.name || 'PrimeLab Pathology Desk'
      });

      const created = res.data.data;
      setBanner({ type: 'success', text: res.data.message });
      setSelectedReport(created);
      setPatientName('');
      setPatientId('');
      setSampleId('');
      setResultValue('');
      await fetchReports(false);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Unable to generate verified report.'
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedDemo() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.post('/reports/seed-demo');
      setBanner({ type: 'success', text: res.data.message });
      await fetchReports(true);
    } catch (err) {
      setBanner({ type: 'error', text: err.response?.data?.message || 'Seed failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function runVerification(idToCheck) {
    const cleanId = (idToCheck || lookupId).trim();
    if (!cleanId) return;

    setBusy(true);
    setVerifyOutcome(null);

    try {
      const res = await api.get(`/reports/verify/${encodeURIComponent(cleanId)}`);
      setVerifyOutcome({
        valid: true,
        message: res.data.message,
        report: res.data.data
      });
      await fetchReports(false);
    } catch (err) {
      setVerifyOutcome({
        valid: false,
        message: err.response?.data?.message || 'Report ID not found or signature invalid.'
      });
    } finally {
      setBusy(false);
    }
  }

  function handleSimulateScan(reportId) {
    setActiveTab('verify');
    setLookupId(reportId);
    runVerification(reportId);
  }

  const verifyUrl = selectedReport
    ? `${window.location.origin}/verify/${selectedReport.reportId}`
    : '';

  return (
    <div className="pl-page">
      <div className="pl-page-header qr-no-print">
        <div>
          <h1 className="pl-page-title">QR Code Report Verification</h1>
          <p className="pl-page-subtitle">
            Issue cryptographically signed medical reports with scannable QR codes to prevent report forgery.
          </p>
        </div>

        <button
          type="button"
          className="pl-btn pl-btn-secondary"
          onClick={handleSeedDemo}
          disabled={busy}
        >
          Seed Demo Reports
        </button>
      </div>

      {banner && (
        <div className={`${banner.type === 'error' ? 'pl-alert pl-alert-danger' : 'pl-success-banner'} qr-no-print`}>
          {banner.text}
        </div>
      )}

      {/* Mode Switcher Tabs */}
      <div className="pl-card qr-no-print" style={{ marginBottom: '20px' }}>
        <div className="pl-tabs-bar">
          <div className="pl-tabs">
            <button
              type="button"
              className={activeTab === 'issue' ? 'pl-tab-btn active' : 'pl-tab-btn'}
              onClick={() => setActiveTab('issue')}
            >
              Issued Reports &amp; QR Generator ({reports.length})
            </button>
            <button
              type="button"
              className={activeTab === 'verify' ? 'pl-tab-btn active' : 'pl-tab-btn'}
              onClick={() => setActiveTab('verify')}
            >
              QR Code Authenticity Checker
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: Issue & Print QR Medical Reports */}
      {activeTab === 'issue' && (
        <>
          <div className="qr-grid">
            {/* Left: Issue Report Form */}
            <div className="pl-card pl-card-pad qr-no-print">
              <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>Issue Verified Diagnostic Report</h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
                Generates a unique Report ID, SHA-256 tamper-evident hash, and scannable QR badge.
              </p>

              <form onSubmit={handleIssueReport} className="qr-form-grid">
                <div className="pl-field">
                  <label>Patient Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Raisha Tasnim"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Patient ID</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., P-1940"
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Medical Test</label>
                  <select value={testType} onChange={(e) => setTestType(e.target.value)}>
                    <option value="Blood Sugar (Fasting)">Blood Sugar (Fasting)</option>
                    <option value="Cholesterol">Cholesterol</option>
                    <option value="Hemoglobin">Hemoglobin</option>
                    <option value="HbA1c">HbA1c</option>
                  </select>
                </div>

                <div className="pl-field">
                  <label>Measured Result Value</label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="e.g., 95"
                    value={resultValue}
                    onChange={(e) => setResultValue(e.target.value)}
                  />
                </div>

                <div className="pl-field qr-span-2">
                  <label>Linked Sample Tube ID (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g., SMP-104"
                    value={sampleId}
                    onChange={(e) => setSampleId(e.target.value)}
                  />
                </div>

                <div className="qr-span-2">
                  <button type="submit" className="pl-btn pl-btn-primary pl-btn-full" disabled={busy}>
                    {busy ? 'Signing Report...' : 'Generate Verified Report & QR Code'}
                  </button>
                </div>
              </form>
            </div>

            {/* Right: Live Printable Certificate Preview */}
            <div>
              {!selectedReport ? (
                <div className="pl-card pl-card-pad" style={{ color: '#64748b', textAlign: 'center' }}>
                  No report selected. Issue a report on the left or click "Seed Demo Reports".
                </div>
              ) : (
                <div className="qr-certificate">
                  <div className="qr-cert-top">
                    <div>
                      <div className="qr-cert-lab">+ PrimeLab Diagnostic Center</div>
                      <div className="qr-cert-sub">Official Verified Laboratory Report &bull; Dhaka</div>
                      <div style={{ marginTop: '8px' }}>
                        <span className="pl-pill pl-pill-received">Cryptographically Signed</span>
                      </div>
                    </div>

                    <div className="qr-code-box">
                      <QRCodeSVG value={verifyUrl} size={96} fgColor="#0f2e32" level="M" />
                      <span className="qr-code-caption">{selectedReport.reportId}</span>
                    </div>
                  </div>

                  <div className="qr-patient-strip">
                    <div>
                      <span>Patient Name</span>
                      <strong>{selectedReport.patientName}</strong>
                    </div>
                    <div>
                      <span>Patient / Sample ID</span>
                      <strong>
                        {selectedReport.patientId} {selectedReport.sampleId ? `(${selectedReport.sampleId})` : ''}
                      </strong>
                    </div>
                    <div>
                      <span>Authorized By</span>
                      <strong>{selectedReport.issuedBy}</strong>
                    </div>
                    <div>
                      <span>Verification Scans</span>
                      <strong>{selectedReport.scanCount} scan(s)</strong>
                    </div>
                  </div>

                  <div className="qr-result-box">
                    <div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>Biomarker / Test</div>
                      <strong style={{ fontSize: '16px' }}>{selectedReport.testType}</strong>
                      <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                        Reference: {selectedReport.referenceRange}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div className="qr-result-val">
                        {selectedReport.resultValue} <span style={{ fontSize: '13px', fontWeight: 500 }}>{selectedReport.unit}</span>
                      </div>
                      <span className={selectedReport.flag === 'Normal' ? 'pl-pill pl-pill-ok' : 'pl-pill pl-pill-expiring'}>
                        {selectedReport.flag}
                      </span>
                    </div>
                  </div>

                  <div className="qr-hash-box">
                    <strong>SHA-256 SEAL:</strong> {selectedReport.verificationHash}
                  </div>

                  <div className="qr-cert-actions qr-no-print">
                    <button
                      type="button"
                      className="pl-btn pl-btn-primary"
                      onClick={() => handleSimulateScan(selectedReport.reportId)}
                    >
                      Simulate QR Scan Verification
                    </button>
                    <button
                      type="button"
                      className="pl-btn pl-btn-secondary"
                      onClick={() => window.print()}
                    >
                      Print Report
                    </button>
                    <a
                      href={`/verify/${selectedReport.reportId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="pl-btn pl-btn-secondary"
                    >
                      Open Public Link
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Issued Reports Registry Table */}
          <div className="pl-card qr-no-print" style={{ marginTop: '24px' }}>
            <div className="pl-table-wrap">
              <table className="pl-table">
                <thead>
                  <tr>
                    <th>Report ID</th>
                    <th>Patient</th>
                    <th>Test &amp; Result</th>
                    <th>Status</th>
                    <th>Scans</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                        Loading verified reports...
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    reports.map((rep) => (
                      <tr
                        key={rep._id}
                        className={selectedReport?.reportId === rep.reportId ? 'pl-row-checked' : ''}
                      >
                        <td className="pl-mono">
                          <strong>{rep.reportId}</strong>
                        </td>
                        <td>
                          <strong>{rep.patientName}</strong>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{rep.patientId}</div>
                        </td>
                        <td>
                          {rep.testType}: <strong>{rep.resultValue} {rep.unit}</strong>
                        </td>
                        <td>
                          <span className={rep.flag === 'Normal' ? 'pl-pill pl-pill-ok' : 'pl-pill pl-pill-expiring'}>
                            {rep.flag}
                          </span>
                        </td>
                        <td className="pl-mono">{rep.scanCount}</td>
                        <td>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              type="button"
                              className="pl-btn pl-btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={() => setSelectedReport(rep)}
                            >
                              View QR
                            </button>
                            <button
                              type="button"
                              className="pl-btn pl-btn-primary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={() => handleSimulateScan(rep.reportId)}
                            >
                              Verify Scan
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: Interactive QR Scanner & Anti-Forgery Verifier */}
      {activeTab === 'verify' && (
        <div className="pl-card pl-card-pad" style={{ maxWidth: '680px' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '17px' }}>Verify Printed Report Authenticity</h3>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
            Scan a report QR code or enter its Report ID below to check its cryptographic signature against PrimeLab records.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runVerification();
            }}
            style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' }}
          >
            <input
              type="text"
              className="pl-search-input"
              style={{ flex: 1, minWidth: '220px', fontFamily: 'JetBrains Mono, monospace' }}
              placeholder="Enter Report ID (e.g., RPT-2026-1940)"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
            />
            <button type="submit" className="pl-btn pl-btn-primary" disabled={busy}>
              {busy ? 'Checking Seal...' : 'Verify Report'}
            </button>
            <button
              type="button"
              className="pl-btn pl-btn-secondary"
              disabled={busy}
              onClick={() => {
                setLookupId('RPT-2026-FAKE99');
                runVerification('RPT-2026-FAKE99');
              }}
            >
              Test Forged ID
            </button>
          </form>

          {verifyOutcome && verifyOutcome.valid && (
            <div className="qr-verify-valid">
              <div className="qr-verify-title">&#10003; {verifyOutcome.message}</div>
              <p style={{ margin: '0 0 14px', fontSize: '13px' }}>
                SHA-256 signature matches PrimeLab central ledger. This printed medical report is genuine.
              </p>
              <div className="qr-patient-strip" style={{ borderColor: '#a7f3d0' }}>
                <div>
                  <span>Report ID</span>
                  <strong>{verifyOutcome.report.reportId}</strong>
                </div>
                <div>
                  <span>Patient</span>
                  <strong>{verifyOutcome.report.patientName} ({verifyOutcome.report.patientId})</strong>
                </div>
                <div>
                  <span>Test Result</span>
                  <strong>
                    {verifyOutcome.report.testType}: {verifyOutcome.report.resultValue} {verifyOutcome.report.unit} ({verifyOutcome.report.flag})
                  </strong>
                </div>
                <div>
                  <span>Authorized Pathologist</span>
                  <strong>{verifyOutcome.report.issuedBy}</strong>
                </div>
              </div>
            </div>
          )}

          {verifyOutcome && !verifyOutcome.valid && (
            <div className="qr-verify-invalid">
              <div className="qr-verify-title">&#9888; Unverified / Forged Report Alert</div>
              <p style={{ margin: 0, fontSize: '13px' }}>{verifyOutcome.message}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}