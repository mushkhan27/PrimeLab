import { useEffect, useState } from 'react';
import api from '../api/client';
import './InventoryModule.css';

const STATUS_TABS = ['All', 'Open', 'Investigating', 'Resolved', 'Dismissed'];
const STATUS_OPTIONS = ['Open', 'Investigating', 'Resolved', 'Dismissed'];

const EMPTY_SUMMARY = {
  total: 0,
  open: 0,
  investigating: 0,
  resolved: 0,
  dismissed: 0,
  highSeverityOpen: 0
};

export default function AnomalyAlertsPage() {
  const [alerts, setAlerts] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [activeStatus, setActiveStatus] = useState('All');
  const [drafts, setDrafts] = useState({});

  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [banner, setBanner] = useState(null);

  async function fetchAlerts(statusFilter) {
    setLoading(true);
    setAccessDenied(false);

    try {
      const url =
        statusFilter && statusFilter !== 'All'
          ? `/inventory/anomalies?status=${encodeURIComponent(statusFilter)}`
          : '/inventory/anomalies';

      const res = await api.get(url);
      const list = res.data.data || [];

      setAlerts(list);
      setSummary(res.data.summary || EMPTY_SUMMARY);

      const nextDrafts = {};
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        nextDrafts[a._id] = {
          status: a.status,
          ownerNote: a.ownerNote || ''
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      if (err.response?.status === 403) {
        setAccessDenied(true);
        setAlerts([]);
      } else {
        setBanner({
          type: 'error',
          text: err.response?.data?.message || 'Unable to load anomaly alerts.'
        });
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAlerts(activeStatus);
  }, [activeStatus]);

  function updateDraft(alertId, field, value) {
    setDrafts((prev) => ({
      ...prev,
      [alertId]: {
        status: prev[alertId]?.status || 'Open',
        ownerNote: prev[alertId]?.ownerNote || '',
        [field]: value
      }
    }));
  }

  async function handleSaveAlert(alert) {
    const draft = drafts[alert._id] || {
      status: alert.status,
      ownerNote: alert.ownerNote || ''
    };

    setSavingId(alert._id);
    setBanner(null);

    try {
      const res = await api.patch(`/inventory/anomalies/${alert._id}`, {
        status: draft.status,
        ownerNote: draft.ownerNote
      });
      setBanner({
        type: 'success',
        text: res.data.message || 'Alert updated.'
      });
      await fetchAlerts(activeStatus);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Failed to update alert.'
      });
    } finally {
      setSavingId(null);
    }
  }

  function renderSeverityPill(severity) {
    if (severity === 'High') {
      return <span className="pl-pill pl-pill-expiring">High</span>;
    }
    return <span className="pl-pill pl-pill-low">Medium</span>;
  }

  function renderStatusPill(status) {
    if (status === 'Open') return <span className="pl-pill pl-pill-expired">Open</span>;
    if (status === 'Investigating') return <span className="pl-pill pl-pill-pending">Investigating</span>;
    if (status === 'Resolved') return <span className="pl-pill pl-pill-ok">Resolved</span>;
    return <span className="pl-pill pl-pill-received">Dismissed</span>;
  }

  function formatDate(dateText) {
    if (!dateText) return '';
    return new Date(dateText).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  if (accessDenied) {
    return (
      <div className="pl-page">
        <div className="pl-page-header">
          <div>
            <h1 className="pl-page-title">Audit alerts</h1>
            <p className="pl-page-subtitle">Restricted inventory discrepancy log.</p>
          </div>
        </div>

        <div className="pl-role-lock-banner">
          <strong>Owner access required.</strong>
          <span>This silent audit log is hidden from Technician and Manager accounts.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="pl-page">
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">Audit alerts</h1>
          <p className="pl-page-subtitle">
            Owner-only log of stock discrepancies detected silently during restock requests.
          </p>
        </div>

        <div className="pl-header-actions">
          <button
            type="button"
            className="pl-btn pl-btn-secondary"
            onClick={() => fetchAlerts(activeStatus)}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div className={banner.type === 'error' ? 'pl-alert pl-alert-danger' : 'pl-success-banner'}>
          {banner.text}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="pl-kpi-grid">
        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Total alerts</span>
          <div className="pl-kpi-value">{loading ? '—' : summary.total}</div>
          <span className="pl-kpi-meta">All flagged requests</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Open</span>
          <div className="pl-kpi-value pl-text-danger">{loading ? '—' : summary.open}</div>
          <span className="pl-kpi-meta">Awaiting review</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">High severity open</span>
          <div className="pl-kpi-value pl-text-warning">{loading ? '—' : summary.highSeverityOpen}</div>
          <span className="pl-kpi-meta">Priority investigation</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Closed</span>
          <div className="pl-kpi-value">{loading ? '—' : summary.resolved + summary.dismissed}</div>
          <span className="pl-kpi-meta">Resolved or dismissed</span>
        </div>
      </div>

      {/* Alerts Table */}
      <div className="pl-card">
        <div className="pl-tabs-bar">
          <div className="pl-tabs">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className={activeStatus === tab ? 'pl-tab-btn active' : 'pl-tab-btn'}
                onClick={() => setActiveStatus(tab)}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="pl-table-wrap">
          <table className="pl-table">
            <thead>
              <tr>
                <th>Item &amp; PO</th>
                <th>Requested by</th>
                <th>Discrepancy</th>
                <th>Severity</th>
                <th>Status</th>
                <th style={{ minWidth: '240px' }}>Owner review</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    Loading audit alerts...
                  </td>
                </tr>
              )}

              {!loading && alerts.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    No anomaly alerts in this view.
                  </td>
                </tr>
              )}

              {!loading &&
                alerts.map((alert) => {
                  const draft = drafts[alert._id] || {
                    status: alert.status,
                    ownerNote: alert.ownerNote || ''
                  };
                  const isSaving = savingId === alert._id;

                  return (
                    <tr key={alert._id}>
                      <td>
                        <strong>{alert.itemName}</strong>
                        <div className="pl-mono" style={{ fontSize: '12px', marginTop: '3px' }}>
                          {alert.batchNo} {alert.linkedPoNumber ? `• ${alert.linkedPoNumber}` : ''}
                        </div>
                        {alert.isEarlyRestock && (
                          <div style={{ marginTop: '5px' }}>
                            <span className="pl-pill pl-pill-low">Early restock</span>
                          </div>
                        )}
                      </td>

                      <td>
                        <div><strong>{alert.requestedBy}</strong></div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
                          {formatDate(alert.createdAt)}
                        </div>
                      </td>

                      <td style={{ fontSize: '13px', maxWidth: '260px' }}>
                        <div>
                          Expected <strong>{alert.expectedStock}</strong>, reported{' '}
                          <strong>{alert.reportedPhysicalStock}</strong> {alert.unit}
                        </div>
                        <div style={{ color: '#b91c1c', fontWeight: 600, marginTop: '3px' }}>
                          Missing {alert.missingAmount} {alert.unit} ({alert.missingPercent}% of {alert.cycleBaseline}, tol {alert.spillTolerancePercent}%)
                        </div>
                      </td>

                      <td>{renderSeverityPill(alert.severity)}</td>
                      <td>{renderStatusPill(alert.status)}</td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <select
                            className="pl-cell-input"
                            value={draft.status}
                            disabled={isSaving}
                            onChange={(e) => updateDraft(alert._id, 'status', e.target.value)}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>

                          <input
                            type="text"
                            className="pl-cell-input"
                            placeholder="Add review note..."
                            value={draft.ownerNote}
                            disabled={isSaving}
                            onChange={(e) => updateDraft(alert._id, 'ownerNote', e.target.value)}
                          />

                          <button
                            type="button"
                            className="pl-btn pl-btn-primary"
                            disabled={isSaving}
                            onClick={() => handleSaveAlert(alert)}
                          >
                            {isSaving ? 'Saving...' : 'Save update'}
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
    </div>
  );
}