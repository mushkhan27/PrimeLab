import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './InventoryModule.css';
import './ReportVerification.css';

function DoctorRecommendationCard({ report }) {
  const rec = report?.recommendation;
  if (!rec || !rec.specialty) return null;

  const level = (report.severity || 'Normal').toLowerCase();
  const titleText =
    level === 'critical'
      ? 'Urgent Alert — Smart Doctor Recommendation'
      : level === 'warning'
        ? 'Follow-Up Advised — Smart Doctor Recommendation'
        : 'Smart Doctor Recommendation';

  return (
    <div className={`qr-rec-card ${level}`}>
      <div className="qr-rec-head">
        <span className="qr-rec-kicker">{titleText}</span>
        <span className={`qr-sev-pill ${level}`}>{report.alertLabel || report.flag}</span>
      </div>
      <div className="qr-rec-specialty">Consult: {rec.specialty}</div>
      <div className="qr-rec-urgency">{rec.urgency}</div>
      {rec.reason && <p className="qr-rec-reason">{rec.reason}</p>}
      {Array.isArray(rec.nextSteps) && rec.nextSteps.length > 0 && (
        <ul className="qr-rec-steps">
          {rec.nextSteps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ul>
      )}
      <div className="qr-rec-disclaimer">
        Automated guidance based on reference thresholds — confirm with a licensed physician.
      </div>
    </div>
  );
}

function extractTokenFromUrl(urlString) {
  if (!urlString) return '';
  try {
    return new URL(urlString).searchParams.get('token') || '';
  } catch {
    return '';
  }
}

export default function ReportVerification() {
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState('issue'); // 'issue' | 'verify'
  const [reports, setReports] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  // Issue New Report Form State
  const [patientName, setPatientName] = useState('');
  const [patientId, setPatientId] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [sampleId, setSampleId] = useState('');
  const [testType, setTestType] = useState('Blood Sugar (Fasting)');
  const [resultValue, setResultValue] = useState('');

  // Module 3: Report Ready + Twilio SMS state
  const [smsPhone, setSmsPhone] = useState('');
  const [linkExpiry, setLinkExpiry] = useState('24h');

  // QR Verifier / Scanner State
  const [lookupId, setLookupId] = useState('');
  const [verifyOutcome, setVerifyOutcome] = useState(null);

  const canMarkReady = ['Technician', 'Manager', 'Owner'].includes(user?.role);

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

  useEffect(() => {
    setSmsPhone(selectedReport?.patientPhone || '');
  }, [selectedReport?._id]);

  async function handleIssueReport(e) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);

    try {
      const res = await api.post('/reports', {
        patientName,
        patientId,
        patientPhone,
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
      setPatientPhone('');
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

  async function handleMarkReportReady() {
    if (!selectedReport) return;
    setSmsBusy(true);
    setBanner(null);

    try {
      const res = await api.post(
        `/reports/${encodeURIComponent(selectedReport.reportId)}/ready`,
        {
          patientPhone: smsPhone,
          expiresIn: linkExpiry,
          frontendOrigin: window.location.origin
        }
      );

      setSelectedReport(res.data.data);
      const isFailure = res.data.smsResult?.status === 'Failed';
      setBanner({
        type: isFailure ? 'error' : 'success',
        text: res.data.message
      });
      await fetchReports(false);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Unable to mark report ready or send SMS.'
      });
    } finally {
      setSmsBusy(false);
    }
  }

  async function handleDownloadByToken(downloadUrl, reportId) {
    const token = extractTokenFromUrl(downloadUrl);
    if (!token) {
      setBanner({ type: 'error', text: 'No secure download token found for this report.' });
      return;
    }

    setBanner(null);
    try {
      const res = await api.get('/reports/download', {
        params: { token },
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', `${reportId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      let msg = 'This download link has expired or is invalid.';
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed.message) msg = parsed.message;
        } catch {
          // keep default message
        }
      }
      setBanner({ type: 'error', text: msg });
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
  const smsInfo = selectedReport?.smsNotification;

  return (
    <div className="pl-page">
      <div className="pl-page-header qr-no-print">
        <div>
          <h1 className="pl-page-title">QR Reports, Specialist Advice &amp; SMS Delivery</h1>
          <p className="pl-page-subtitle">
            Issue SHA-256 signed reports with automatic specialist recommendations and expiring JWT SMS links.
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
              Issued Reports &amp; SMS Delivery ({reports.length})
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

      {/* TAB 1: Issue, Specialist Recommendation, Ready SMS & Print QR */}
      {activeTab === 'issue' && (
        <>
          <div className="qr-grid">
            {/* Left: Issue Report Form */}
            <div className="pl-card pl-card-pad qr-no-print">
              <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>Issue Verified Diagnostic Report</h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
                Generates a SHA-256 seal, QR badge, and automatic specialist recommendation for abnormal values.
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
                    placeholder="e.g., 162"
                    value={resultValue}
                    onChange={(e) => setResultValue(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Patient Phone (for SMS)</label>
                  <input
                    type="tel"
                    placeholder="e.g., 01711000000"
                    value={patientPhone}
                    onChange={(e) => setPatientPhone(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Linked Sample Tube ID</label>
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
                  No report selected. Issue a report on the left or click &quot;Seed Demo Reports&quot;.
                </div>
              ) : (
                <div className="qr-certificate">
                  <div className="qr-cert-top">
                    <div>
                      <div className="qr-cert-lab">+ PrimeLab Diagnostic Center</div>
                      <div className="qr-cert-sub">Official Verified Laboratory Report &bull; Dhaka</div>
                      <div style={{ marginTop: '8px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <span className="pl-pill pl-pill-received">Cryptographically Signed</span>
                        <span
                          className={
                            selectedReport.reportStatus === 'Ready'
                              ? 'pl-pill pl-pill-ok'
                              : 'pl-pill pl-pill-pending'
                          }
                        >
                          {selectedReport.reportStatus === 'Ready' ? 'Report Ready' : 'Pending Release'}
                        </span>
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
                        {selectedReport.patientId}{' '}
                        {selectedReport.sampleId ? `(${selectedReport.sampleId})` : ''}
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
                        {selectedReport.resultValue}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>{selectedReport.unit}</span>
                      </div>
                      <span className={`qr-sev-pill ${(selectedReport.severity || 'Normal').toLowerCase()}`}>
                        {selectedReport.alertLabel || selectedReport.flag}
                      </span>
                    </div>
                  </div>

                  {/* Module 3 Feature 1: Smart Doctor Recommendation */}
                  <DoctorRecommendationCard report={selectedReport} />

                  <div className="qr-hash-box">
                    <strong>SHA-256 SEAL:</strong> {selectedReport.verificationHash}
                  </div>

                  {/* Module 3 Feature 2: Mark Report Ready + Twilio SMS + JWT Download Link */}
                  <div className="qr-ready-panel qr-no-print">
                    <div className="qr-ready-title">Report Ready &amp; Twilio SMS Dispatch</div>
                    <p className="qr-ready-sub">
                      Marks the report ready, mints a time-sensitive JWT link, and sends an SMS via Twilio
                      (uses simulated preview mode if Twilio keys are not set in <code>.env</code>).
                    </p>

                    {canMarkReady ? (
                      <div className="qr-ready-row">
                        <div className="pl-field" style={{ marginBottom: 0 }}>
                          <label>Patient Mobile</label>
                          <input
                            type="tel"
                            placeholder="01711000000 or +8801711000000"
                            value={smsPhone}
                            onChange={(e) => setSmsPhone(e.target.value)}
                          />
                        </div>
                        <div className="pl-field" style={{ marginBottom: 0 }}>
                          <label>JWT Link Expiry</label>
                          <select value={linkExpiry} onChange={(e) => setLinkExpiry(e.target.value)}>
                            <option value="1m">1 min (expiry demo)</option>
                            <option value="1h">1 hour</option>
                            <option value="24h">24 hours</option>
                            <option value="7d">7 days</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          className="pl-btn pl-btn-primary"
                          disabled={smsBusy}
                          onClick={handleMarkReportReady}
                        >
                          {smsBusy
                            ? 'Sending SMS...'
                            : selectedReport.reportStatus === 'Ready'
                              ? 'Resend Ready SMS'
                              : 'Report Ready — Send SMS'}
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        Only lab staff (Technician, Manager, or Owner) can release reports and trigger SMS delivery.
                      </div>
                    )}

                    {smsInfo && smsInfo.status !== 'Not Sent' && (
                      <div className="qr-sms-preview">
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                          <span>
                            <strong>SMS to:</strong> {smsInfo.recipientPhone}
                            {smsInfo.messageSid ? ` (SID: ${smsInfo.messageSid})` : ''}
                          </span>
                          <span
                            className={`qr-sev-pill ${
                              smsInfo.status === 'Sent'
                                ? 'normal'
                                : smsInfo.status === 'Simulated'
                                  ? 'warning'
                                  : 'critical'
                            }`}
                          >
                            {smsInfo.status === 'Simulated' ? 'Simulated Preview' : smsInfo.status}
                          </span>
                        </div>

                        {smsInfo.previewBody && (
                          <div className="qr-sms-bubble">{smsInfo.previewBody}</div>
                        )}

                        {selectedReport.downloadTokenExpiresAt && (
                          <div style={{ color: '#475569', fontSize: '11px' }}>
                            JWT link expires:{' '}
                            <strong>
                              {new Date(selectedReport.downloadTokenExpiresAt).toLocaleString('en-GB')}
                            </strong>
                            {smsInfo.note ? ` • ${smsInfo.note}` : ''}
                          </div>
                        )}

                        {smsInfo.downloadUrl && (
                          <div className="qr-sms-actions">
                            <a
                              href={smsInfo.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pl-btn pl-btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                            >
                              Open Secure Patient Link ↗
                            </a>
                            <button
                              type="button"
                              className="pl-btn pl-btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={() => handleDownloadByToken(smsInfo.downloadUrl, selectedReport.reportId)}
                            >
                              Download PDF via JWT
                            </button>
                          </div>
                        )}
                      </div>
                    )}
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
                    <th>Severity &amp; Specialist</th>
                    <th>Delivery Status</th>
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
                    reports.map((rep) => {
                      const sevLevel = (rep.severity || 'Normal').toLowerCase();
                      const smsStatus = rep.smsNotification?.status || 'Not Sent';

                      return (
                        <tr
                          key={rep._id}
                          className={selectedReport?.reportId === rep.reportId ? 'pl-row-checked' : ''}
                        >
                          <td className="pl-mono">
                            <strong>{rep.reportId}</strong>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>{rep.scanCount} scan(s)</div>
                          </td>
                          <td>
                            <strong>{rep.patientName}</strong>
                            <div style={{ fontSize: '12px', color: '#64748b' }}>
                              {rep.patientId}
                              {rep.patientPhone ? ` • ${rep.patientPhone}` : ''}
                            </div>
                          </td>
                          <td>
                            {rep.testType}: <strong>{rep.resultValue} {rep.unit}</strong>
                          </td>
                          <td>
                            <span className={`qr-sev-pill ${sevLevel}`}>
                              {rep.alertLabel || rep.flag}
                            </span>
                            <div style={{ fontSize: '12px', color: '#334155', marginTop: '3px' }}>
                              {rep.recommendation?.specialty || 'General Physician'}
                            </div>
                          </td>
                          <td>
                            <span
                              className={
                                rep.reportStatus === 'Ready'
                                  ? 'pl-pill pl-pill-ok'
                                  : 'pl-pill pl-pill-pending'
                              }
                            >
                              {rep.reportStatus || 'Pending'}
                            </span>
                            {smsStatus !== 'Not Sent' && (
                              <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px' }}>
                                SMS: {smsStatus}
                              </div>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                type="button"
                                className="pl-btn pl-btn-secondary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                onClick={() => setSelectedReport(rep)}
                              >
                                View
                              </button>
                              <button
                                type="button"
                                className="pl-btn pl-btn-primary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                onClick={() => handleSimulateScan(rep.reportId)}
                              >
                                Verify
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: Interactive QR Scanner & Anti-Forgery Verifier */}
      {activeTab === 'verify' && (
        <div className="pl-card pl-card-pad" style={{ maxWidth: '720px' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '17px' }}>Verify Printed Report Authenticity</h3>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
            Scan a report QR code or enter its Report ID below to verify its cryptographic seal and see specialist guidance.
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
              placeholder="Enter Report ID (e.g., RPT-2026-1345)"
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
              <div className="qr-patient-strip" style={{ borderColor: '#a7f3d0', marginBottom: '14px' }}>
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
                    {verifyOutcome.report.testType}: {verifyOutcome.report.resultValue} {verifyOutcome.report.unit} ({verifyOutcome.report.alertLabel || verifyOutcome.report.flag})
                  </strong>
                </div>
                <div>
                  <span>Authorized Pathologist</span>
                  <strong>{verifyOutcome.report.issuedBy}</strong>
                </div>
              </div>
              <DoctorRecommendationCard report={verifyOutcome.report} />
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