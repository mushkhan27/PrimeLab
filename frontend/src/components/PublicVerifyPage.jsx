import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import api from '../api/client';
import './InventoryModule.css';
import './ReportVerification.css';

export default function PublicVerifyPage() {
  const { reportId } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [inputCode, setInputCode] = useState(reportId || '');
  const [loading, setLoading] = useState(Boolean(reportId));
  const [outcome, setOutcome] = useState(null);
  const [tokenState, setTokenState] = useState(null); // { valid, expired, reportId, expiresAt, message }
  const [downloadErr, setDownloadErr] = useState('');
  const [downloading, setDownloading] = useState(false);

  async function verifyCode(codeToCheck) {
    const clean = (codeToCheck || inputCode).trim();
    if (!clean) return;
    setLoading(true);
    setOutcome(null);
    setDownloadErr('');

    try {
      const res = await api.get(`/reports/verify/${encodeURIComponent(clean)}`);
      setOutcome({ valid: true, message: res.data.message, report: res.data.data });
    } catch (err) {
      setOutcome({
        valid: false,
        message: err.response?.data?.message || 'Invalid or forged Report ID.'
      });
    } finally {
      setLoading(false);
    }
  }

  async function checkToken(rawToken) {
    if (!rawToken) return;
    try {
      const res = await api.get('/reports/verify-token', { params: { token: rawToken } });
      setTokenState(res.data);
    } catch (err) {
      setTokenState({
        valid: false,
        expired: Boolean(err.response?.data?.expired),
        message: err.response?.data?.message || 'Invalid or expired secure download link.'
      });
    }
  }

  async function handleDownloadPdf() {
    if (!token || !outcome?.report) return;
    setDownloading(true);
    setDownloadErr('');

    try {
      const res = await api.get('/reports/download', {
        params: { token },
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', `${outcome.report.reportId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      let msg = 'Unable to download PDF — link may have expired.';
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed.message) msg = parsed.message;
        } catch {
          // keep default
        }
      }
      setDownloadErr(msg);
      setTokenState({ valid: false, expired: true, message: msg });
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    if (reportId) {
      verifyCode(reportId);
    }
    if (token) {
      checkToken(token);
    }
  }, [reportId, token]);

  const report = outcome?.report;
  const rec = report?.recommendation;
  const recLevel = (report?.severity || 'Normal').toLowerCase();
  const tokenMatchesReport =
    token && tokenState?.valid && report && tokenState.reportId === report.reportId;

  return (
    <div className="qr-public-shell">
      <div className="qr-public-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f2e32' }}>+ PrimeLab Verification Portal</div>
          <Link to="/login" className="pl-btn pl-btn-secondary" style={{ padding: '6px 12px', fontSize: '12px' }}>
            Staff / Patient Login
          </Link>
        </div>

        <p style={{ margin: '0 0 16px', color: '#475569', fontSize: '13px' }}>
          Official third-party verification portal and secure SMS report download page for PrimeLab diagnostic reports.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyCode();
          }}
          style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}
        >
          <input
            type="text"
            className="pl-search-input"
            style={{ flex: 1, fontFamily: 'JetBrains Mono, monospace' }}
            placeholder="RPT-2026-1940"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
          />
          <button type="submit" className="pl-btn pl-btn-primary" disabled={loading}>
            {loading ? 'Verifying...' : 'Verify'}
          </button>
        </form>

        {outcome && outcome.valid && (
          <div className="qr-verify-valid">
            <div className="qr-verify-title">&#10003; {outcome.message}</div>
            <div className="qr-patient-strip" style={{ borderColor: '#a7f3d0', marginTop: '12px', marginBottom: '14px' }}>
              <div>
                <span>Report ID</span>
                <strong>{report.reportId}</strong>
              </div>
              <div>
                <span>Patient</span>
                <strong>{report.patientName} ({report.patientId})</strong>
              </div>
              <div>
                <span>Test Result</span>
                <strong>
                  {report.testType}: {report.resultValue} {report.unit} ({report.alertLabel || report.flag})
                </strong>
              </div>
              <div>
                <span>Verified Scans</span>
                <strong>{report.scanCount}</strong>
              </div>
            </div>

            {rec && rec.specialty && (
              <div className={`qr-rec-card ${recLevel}`} style={{ marginBottom: 0 }}>
                <div className="qr-rec-head">
                  <span className="qr-rec-kicker">Smart Doctor Recommendation</span>
                  <span className={`qr-sev-pill ${recLevel}`}>{report.alertLabel || report.flag}</span>
                </div>
                <div className="qr-rec-specialty">Consult: {rec.specialty}</div>
                <div className="qr-rec-urgency">{rec.urgency}</div>
                {rec.reason && <p className="qr-rec-reason">{rec.reason}</p>}
              </div>
            )}
          </div>
        )}

        {token && tokenState && (
          <div className={`qr-token-box ${tokenMatchesReport ? 'valid' : 'expired'}`}>
            <div>
              <strong>
                {tokenMatchesReport ? 'Secure JWT Download Link Active' : 'Download Link Unavailable'}
              </strong>
              <div style={{ fontSize: '12px', marginTop: '2px' }}>
                {tokenMatchesReport
                  ? `Expires ${new Date(tokenState.expiresAt).toLocaleString('en-GB')}`
                  : tokenState.message}
              </div>
            </div>
            {tokenMatchesReport && (
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                disabled={downloading}
                onClick={handleDownloadPdf}
              >
                {downloading ? 'Preparing PDF...' : 'Download Official PDF'}
              </button>
            )}
          </div>
        )}

        {downloadErr && (
          <div className="pl-alert pl-alert-danger" style={{ marginTop: '12px' }}>
            {downloadErr}
          </div>
        )}

        {outcome && !outcome.valid && (
          <div className="qr-verify-invalid">
            <div className="qr-verify-title">&#9888; Verification Failed</div>
            <p style={{ margin: 0, fontSize: '13px' }}>{outcome.message}</p>
          </div>
        )}
      </div>
    </div>
  );
}