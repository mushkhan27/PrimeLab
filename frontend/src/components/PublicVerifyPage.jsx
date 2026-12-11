import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../api/client';
import './InventoryModule.css';
import './ReportVerification.css';

export default function PublicVerifyPage() {
  const { reportId } = useParams();
  const [inputCode, setInputCode] = useState(reportId || '');
  const [loading, setLoading] = useState(Boolean(reportId));
  const [outcome, setOutcome] = useState(null);

  async function verifyCode(codeToCheck) {
    const clean = (codeToCheck || inputCode).trim();
    if (!clean) return;
    setLoading(true);
    setOutcome(null);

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

  useEffect(() => {
    if (reportId) {
      verifyCode(reportId);
    }
  }, [reportId]);

  return (
    <div className="qr-public-shell">
      <div className="qr-public-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f2e32' }}>+ PrimeLab Verification Portal</div>
          <Link to="/login" className="pl-btn pl-btn-secondary" style={{ padding: '6px 12px', fontSize: '12px' }}>
            Staff / Patient Login
          </Link>
        </div>

        <p style={{ margin: '0 0 16px', color: '#475569', fontSize: '13px' }}>
          Official third-party verification portal for PrimeLab printed diagnostic reports.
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
            <div className="qr-patient-strip" style={{ borderColor: '#a7f3d0', marginTop: '12px' }}>
              <div>
                <span>Report ID</span>
                <strong>{outcome.report.reportId}</strong>
              </div>
              <div>
                <span>Patient</span>
                <strong>{outcome.report.patientName} ({outcome.report.patientId})</strong>
              </div>
              <div>
                <span>Test Result</span>
                <strong>
                  {outcome.report.testType}: {outcome.report.resultValue} {outcome.report.unit} ({outcome.report.flag})
                </strong>
              </div>
              <div>
                <span>Verified Scans</span>
                <strong>{outcome.report.scanCount}</strong>
              </div>
            </div>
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