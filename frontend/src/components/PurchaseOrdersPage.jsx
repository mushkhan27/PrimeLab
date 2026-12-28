import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './InventoryModule.css';
import './SupplierDashboard.css';

export default function PurchaseOrdersPage() {
  const { user, loginAsDemo } = useAuth();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activePO, setActivePO] = useState(null); // PO currently open in "Receive stock" mode

  // Editable line-item state for Receive Stock screen
  const [lineItems, setLineItems] = useState([]);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceFileName, setInvoiceFileName] = useState('');
  const [validationErrors, setValidationErrors] = useState([]);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Module 3 Feature 4: PDF, Supplier Email & Expiry Automation state
  const [busyKey, setBusyKey] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [alertEmail, setAlertEmail] = useState('owner@primelab.local');
  const [lastPreview, setLastPreview] = useState(null); // { label, url }
  const [expirySummary, setExpirySummary] = useState({
    loading: true,
    expiringItems: [],
    lowStockItems: []
  });

  const isManager = user?.role === 'Manager' || user?.role === 'Owner';

  async function fetchOrders() {
    try {
      const res = await api.get('/inventory/purchase-orders');
      setOrders(res.data.data || []);
    } catch (err) {
      console.error('Failed to load purchase orders:', err);
      setErrorMsg(err.response?.data?.message || 'Failed to load purchase orders.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchExpirySummary() {
    try {
      const res = await api.get('/inventory/expiry-summary');
      setExpirySummary({
        loading: false,
        expiringItems: res.data.expiringItems || [],
        lowStockItems: res.data.lowStockItems || []
      });
    } catch (err) {
      console.error('Failed to load expiry summary:', err);
      setExpirySummary((prev) => ({ ...prev, loading: false }));
    }
  }

  useEffect(() => {
    fetchOrders();
    fetchExpirySummary();
  }, []);

  function renderStatusPill(status) {
    if (status === 'Pending') return <span className="pl-pill pl-pill-pending">Pending</span>;
    if (status === 'Confirmed') return <span className="pl-pill pl-pill-confirmed">Confirmed</span>;
    if (status === 'Dispatched') return <span className="pl-pill pl-pill-dispatched">Dispatched</span>;
    if (status === 'Declined') return <span className="pl-pill pl-pill-declined">Declined</span>;
    if (status === 'Received') return <span className="pl-pill pl-pill-received">Received</span>;
    return <span className="pl-pill">{status}</span>;
  }

  function openReceiveForm(po) {
    setActivePO(po);
    setSuccessMsg('');
    setErrorMsg('');
    setLastPreview(null);
    setValidationErrors([]);
    setSupplierEmail(po.supplierEmail || 'supplier-demo@medichem.example');

    const copiedItems = [];
    for (let i = 0; i < po.items.length; i++) {
      const item = po.items[i];
      let defaultReceived = item.receivedQuantity;
      if (po.status !== 'Received' && (po.status === 'Dispatched' || item.dispatchedQuantity > 0)) {
        defaultReceived = item.dispatchedQuantity || 0;
      }

      copiedItems.push({
        itemName: item.itemName,
        orderedQuantity: item.orderedQuantity,
        dispatchedQuantity: item.dispatchedQuantity || 0,
        unit: item.unit || 'bottles',
        receivedQuantity: defaultReceived,
        batchNo: item.batchNo || '',
        expiryDate: item.expiryDate || ''
      });
    }

    setLineItems(copiedItems);
    setInvoiceNumber(po.invoiceNumber || po.supplierInvoiceNumber || 'INV-77412');
    setInvoiceFileName(po.invoiceFileName || 'invoice-77412.pdf');
  }

  function handleLineChange(index, field, value) {
    const updated = [];
    for (let i = 0; i < lineItems.length; i++) {
      if (i === index) {
        updated.push({
          ...lineItems[i],
          [field]: value
        });
      } else {
        updated.push(lineItems[i]);
      }
    }
    setLineItems(updated);
  }

  // Client-side validation matching backend rules (0 qty allowed without batch/expiry)
  function collectClientErrors() {
    const errs = [];
    if (!invoiceNumber || !invoiceNumber.trim()) {
      errs.push('Supplier invoice number is required.');
    }

    for (let i = 0; i < lineItems.length; i++) {
      const item = lineItems[i];
      const qty = Number(item.receivedQuantity);

      if (isNaN(qty) || qty < 0) {
        errs.push(`${item.itemName}: Received quantity cannot be negative.`);
      } else if (qty > item.orderedQuantity) {
        errs.push(`Received quantity above ordered (${item.itemName}: ${qty} > ${item.orderedQuantity})`);
      }

      if (qty > 0) {
        if (!item.expiryDate || !item.expiryDate.trim()) {
          errs.push(`Missing expiry date (${item.itemName})`);
        }
        if (!item.batchNo || !item.batchNo.trim()) {
          errs.push(`Missing batch number (${item.itemName})`);
        }
      }
    }
    return errs;
  }

  async function handleConfirmReceipt(e) {
    e.preventDefault();
    setSuccessMsg('');
    setErrorMsg('');
    setLastPreview(null);

    const clientErrors = collectClientErrors();
    if (clientErrors.length > 0) {
      setValidationErrors(clientErrors);
      return;
    }

    setValidationErrors([]);
    setBusy(true);

    try {
      const res = await api.post(`/inventory/purchase-orders/${encodeURIComponent(activePO.poNumber)}/receive`, {
        items: lineItems,
        invoiceNumber,
        invoiceFileName
      });

      setSuccessMsg(res.data.message);
      setActivePO(null);
      setSupplierEmail('');
      await fetchOrders();
      await fetchExpirySummary();
    } catch (err) {
      const serverErrors = err.response?.data?.errors;
      if (serverErrors && serverErrors.length > 0) {
        setValidationErrors(serverErrors);
      } else {
        setValidationErrors([err.response?.data?.message || 'Unable to verify Purchase Order receipt.']);
      }
    } finally {
      setBusy(false);
    }
  }

  // Fetch PDF via Axios so the JWT Authorization header is included
  async function handleDownloadPdf(poNumber) {
    setBusyKey(`pdf-${poNumber}`);
    setErrorMsg('');

    try {
      const res = await api.get(
        `/inventory/purchase-orders/${encodeURIComponent(poNumber)}/pdf`,
        { responseType: 'blob' }
      );
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${poNumber}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('PDF download error:', err);
      setErrorMsg(`Unable to download PDF for ${poNumber}.`);
    } finally {
      setBusyKey('');
    }
  }

  async function handleSendPoEmail(po, useFormEmail) {
    setBusyKey(`email-${po.poNumber}`);
    setSuccessMsg('');
    setErrorMsg('');
    setLastPreview(null);

    try {
      const override = supplierEmail.trim();
      let targetEmail = po.supplierEmail || 'supplier-demo@medichem.example';
      if (useFormEmail && override) {
        targetEmail = override;
      } else if (!useFormEmail && override) {
        targetEmail = override;
      }

      const res = await api.post(
        `/inventory/purchase-orders/${encodeURIComponent(po.poNumber)}/send-email`,
        { recipientEmail: targetEmail }
      );

      setSuccessMsg(res.data.message);
      if (res.data.previewUrl) {
        setLastPreview({ label: `Open ${po.poNumber} Email Preview`, url: res.data.previewUrl });
      }
      if (activePO && activePO.poNumber === po.poNumber && res.data.data) {
        setActivePO(res.data.data);
      }
      await fetchOrders();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || `Unable to email ${po.poNumber}.`);
    } finally {
      setBusyKey('');
    }
  }

  async function handleSendExpiryAlert() {
    setBusyKey('expiry-alert');
    setSuccessMsg('');
    setErrorMsg('');
    setLastPreview(null);

    try {
      const res = await api.post('/inventory/expiry-alerts/send', {
        recipientEmail: alertEmail.trim()
      });

      setSuccessMsg(res.data.message);
      if (res.data.previewUrl) {
        setLastPreview({ label: 'Open Expiry Alert Email Preview', url: res.data.previewUrl });
      }
      setExpirySummary({
        loading: false,
        expiringItems: res.data.expiringItems || [],
        lowStockItems: res.data.lowStockItems || []
      });
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to run expiry & low-stock email scan.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleSwitchToManager() {
    setBusy(true);
    try {
      await loginAsDemo('Manager');
      setValidationErrors([]);
      setErrorMsg('');
    } finally {
      setBusy(false);
    }
  }

  function formatShortDate(dateValue) {
    if (!dateValue) return '';
    return new Date(dateValue).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  // ---------- View A: "Receive stock" Verification Screen ----------
  if (activePO) {
    const downloadingThis = busyKey === `pdf-${activePO.poNumber}`;
    const emailingThis = busyKey === `email-${activePO.poNumber}`;

    return (
      <div className="pl-page">
        <div className="pl-breadcrumb">
          <button type="button" onClick={() => navigate('/inventory')}>Inventory</button>
          {' / '}
          <button type="button" onClick={() => { setActivePO(null); setSupplierEmail(''); }}>Purchase Orders</button>
          {' / '}
          <span>{activePO.poNumber}</span>
          {' / Receive stock'}
        </div>

        <div className="pl-page-header">
          <div>
            <h1 className="pl-page-title">Receive stock</h1>
            <p className="pl-page-subtitle">
              Manager only. Stock is added to inventory only after you confirm receipt.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="pl-btn pl-btn-secondary"
              disabled={Boolean(busyKey)}
              onClick={() => handleDownloadPdf(activePO.poNumber)}
            >
              {downloadingThis ? 'Generating PDF...' : 'Download PDF'}
            </button>
            {isManager && (
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                disabled={busy || Boolean(busyKey)}
                onClick={() => handleSendPoEmail(activePO, true)}
              >
                {emailingThis ? 'Sending Email...' : 'Email Supplier (PDF)'}
              </button>
            )}
          </div>
        </div>

        {/* Closed-Loop Security Lock Banner for Non-Managers */}
        {!isManager && (
          <div className="pl-role-lock-banner">
            <div>
              <strong>Closed-Loop Restock Lock Active ({user?.role}):</strong> Technicians cannot add stock or approve
              Purchase Orders directly.
            </div>
            <button
              type="button"
              className="pl-btn pl-btn-primary"
              disabled={busy}
              onClick={handleSwitchToManager}
            >
              Switch to Manager Role (Demo)
            </button>
          </div>
        )}

        {successMsg && (
          <div className="pl-success-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span>{successMsg}</span>
            {lastPreview && (
              <a
                href={lastPreview.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#0f766e', fontWeight: 600, textDecoration: 'underline' }}
              >
                {lastPreview.label} ↗
              </a>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="pl-validation-banner">
            <strong>Error:</strong> {errorMsg}
          </div>
        )}

        {validationErrors.length > 0 && (
          <div className="pl-validation-banner">
            <strong>
              {validationErrors.length} {validationErrors.length === 1 ? 'Problem' : 'Problems'} to fix:{' '}
            </strong>
            before you can confirm:
            <ul className="pl-validation-list">
              {validationErrors.map((errText, idx) => (
                <li key={idx}>{errText}</li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleConfirmReceipt} className="pl-card pl-card-pad">
          {/* Metadata Header Strip */}
          <div className="pl-po-meta-strip">
            <div className="pl-meta-block">
              <span>Supplier</span>
              <strong>{activePO.supplier}</strong>
            </div>
            <div className="pl-meta-block">
              <span>Ordered on</span>
              <strong>{activePO.orderedOn}</strong>
            </div>
            <div className="pl-meta-block">
              <span>Status</span>
              {renderStatusPill(activePO.status)}
            </div>
            {activePO.expectedDeliveryDate && (
              <div className="pl-meta-block">
                <span>Expected delivery</span>
                <strong>{activePO.expectedDeliveryDate}</strong>
              </div>
            )}
            {activePO.supplierInvoiceNumber && (
              <div className="pl-meta-block">
                <span>Supplier invoice</span>
                <strong className="pl-mono">{activePO.supplierInvoiceNumber}</strong>
              </div>
            )}
            {isManager && (
              <div className="pl-meta-block" style={{ minWidth: '230px' }}>
                <span>Supplier Email (for PDF)</span>
                <input
                  type="email"
                  className="pl-cell-input"
                  value={supplierEmail}
                  onChange={(e) => setSupplierEmail(e.target.value)}
                  placeholder="supplier@medichem.com"
                />
              </div>
            )}
          </div>

          {(activePO.status === 'Dispatched' || activePO.supplierNote) && (
            <div className="pl-sup-note-box">
              {activePO.status === 'Dispatched' && (
                <div>
                  <strong>Pre-filled from supplier dispatch</strong>
                  {activePO.dispatchedAt ? ` (${formatShortDate(activePO.dispatchedAt)})` : ''}:
                  {' '}verify physical quantities, batch numbers, and expiry dates before confirming receipt.
                </div>
              )}
              {activePO.supplierNote && (
                <div style={{ marginTop: activePO.status === 'Dispatched' ? '4px' : 0 }}>
                  <strong>Supplier note:</strong> {activePO.supplierNote}
                </div>
              )}
            </div>
          )}

          {activePO.emailPreviewUrl && (
            <div style={{ marginBottom: '14px', fontSize: '13px', color: '#475569' }}>
              Last emailed to <strong>{activePO.emailedTo}</strong>
              {activePO.emailedAt ? ` on ${formatShortDate(activePO.emailedAt)}` : ''} —{' '}
              <a
                href={activePO.emailPreviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#0f766e', fontWeight: 600, textDecoration: 'underline' }}
              >
                View Sent Email ↗
              </a>
            </div>
          )}

          {/* Line Items Verification Table */}
          <div className="pl-table-wrap">
            <table className="pl-table">
              <thead>
                <tr>
                  <th>Reagent</th>
                  <th>Ordered</th>
                  <th>Dispatched</th>
                  <th>Received</th>
                  <th>Batch no.</th>
                  <th>Expiry date</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((line, index) => {
                  const qtyNum = Number(line.receivedQuantity);
                  const qtyExceeds = !isNaN(qtyNum) && qtyNum > line.orderedQuantity;
                  const needsBatchMeta = !isNaN(qtyNum) && qtyNum > 0;
                  const missingExpiry = needsBatchMeta && (!line.expiryDate || !line.expiryDate.trim());
                  const missingBatch = needsBatchMeta && (!line.batchNo || !line.batchNo.trim());

                  return (
                    <tr key={index}>
                      <td>
                        <div className="pl-reagent-box">{line.itemName}</div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 500 }}>
                        {line.orderedQuantity} {line.unit}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', color: '#3730a3', fontWeight: 600 }}>
                        {activePO.status === 'Dispatched' || line.dispatchedQuantity > 0
                          ? `${line.dispatchedQuantity} ${line.unit}`
                          : '—'}
                      </td>
                      <td>
                        <input
                          type="number"
                          className={qtyExceeds ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                          style={{ maxWidth: '100px' }}
                          disabled={!isManager}
                          value={line.receivedQuantity}
                          onChange={(e) => handleLineChange(index, 'receivedQuantity', e.target.value)}
                        />
                        {qtyExceeds && (
                          <span className="pl-field-error-text">
                            Exceeds ordered quantity ({line.orderedQuantity})
                          </span>
                        )}
                      </td>
                      <td>
                        <input
                          type="text"
                          className={missingBatch ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                          disabled={!isManager}
                          placeholder={needsBatchMeta ? 'GL-88213' : 'Optional (qty 0)'}
                          value={line.batchNo}
                          onChange={(e) => handleLineChange(index, 'batchNo', e.target.value)}
                        />
                        {missingBatch && <span className="pl-field-error-text">Batch no. is required</span>}
                      </td>
                      <td>
                        <input
                          type="text"
                          className={missingExpiry ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                          disabled={!isManager}
                          placeholder={needsBatchMeta ? 'DD Mon YYYY' : 'Optional (qty 0)'}
                          value={line.expiryDate}
                          onChange={(e) => handleLineChange(index, 'expiryDate', e.target.value)}
                        />
                        {missingExpiry && <span className="pl-field-error-text">Expiry date is required</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Supplier Invoice Details */}
          <div className="pl-invoice-grid">
            <div className="pl-field">
              <label>Supplier invoice number</label>
              <input
                type="text"
                disabled={!isManager}
                placeholder="INV-77412"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </div>

            <div className="pl-field">
              <label>Invoice file (PDF or image)</label>
              <input
                type="text"
                disabled={!isManager}
                placeholder="invoice-77412.pdf"
                value={invoiceFileName}
                onChange={(e) => setInvoiceFileName(e.target.value)}
              />
            </div>
          </div>

          {/* Footer Action Buttons */}
          <div className="pl-receive-footer">
            <button
              type="button"
              className="pl-btn pl-btn-secondary"
              onClick={() => { setActivePO(null); setSupplierEmail(''); }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="pl-btn pl-btn-primary"
              disabled={!isManager || busy}
            >
              {busy ? 'Verifying Receipt...' : 'Confirm receipt'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ---------- View B: Purchase Orders Directory & Expiry Automation ----------
  const expiringCount = expirySummary.expiringItems.length;
  const lowStockCount = expirySummary.lowStockItems.length;

  return (
    <div className="pl-page">
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">Purchase Orders &amp; Automation</h1>
          <p className="pl-page-subtitle">
            Closed-loop restock control, supplier dispatch tracking, PDF export, and automated expiry alerts.
          </p>
        </div>

        <button
          type="button"
          className="pl-btn pl-btn-primary"
          onClick={() => navigate('/inventory')}
        >
          + Build New PO from Inventory
        </button>
      </div>

      {successMsg && (
        <div className="pl-success-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span>{successMsg}</span>
          {lastPreview && (
            <a
              href={lastPreview.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: '#0f766e', fontWeight: 600, textDecoration: 'underline' }}
            >
              {lastPreview.label} ↗
            </a>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="pl-validation-banner">
          <strong>Error:</strong> {errorMsg}
        </div>
      )}

      {/* Module 3 Feature 4: Automated Expiry & Low-Stock Alert Scanner */}
      <div className="pl-card pl-card-pad" style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '16px', color: '#0f172a' }}>
              Automated Expiry &amp; Low-Stock Scanner
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
              Scheduled daily at <strong>6:00 AM (Asia/Dhaka)</strong> via Ethereal test inbox. Managers and Owners can trigger a scan manually.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span
              style={{
                padding: '5px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 600,
                backgroundColor: expiringCount > 0 ? '#fef2f2' : '#f0fdf4',
                color: expiringCount > 0 ? '#b91c1c' : '#166534'
              }}
            >
              {expirySummary.loading ? 'Checking...' : `${expiringCount} Expiring / Expired`}
            </span>
            <span
              style={{
                padding: '5px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 600,
                backgroundColor: lowStockCount > 0 ? '#fffbeb' : '#f0fdf4',
                color: lowStockCount > 0 ? '#b45309' : '#166534'
              }}
            >
              {expirySummary.loading ? 'Checking...' : `${lowStockCount} Low Stock`}
            </span>
          </div>
        </div>

        {!expirySummary.loading && (expiringCount > 0 || lowStockCount > 0) && (
          <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '8px', backgroundColor: '#f8fafc', fontSize: '13px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {expirySummary.expiringItems.map((item) => (
              <div key={`exp-${item._id}`}>
                <strong style={{ color: '#b91c1c' }}>{item.alertType}:</strong> {item.itemName} (Batch {item.batchNo}) — {item.expiryDate}
              </div>
            ))}
            {expirySummary.lowStockItems.map((item) => (
              <div key={`low-${item._id}`}>
                <strong style={{ color: '#b45309' }}>Low stock:</strong> {item.itemName} (Batch {item.batchNo}) — {item.quantity} {item.unit || 'units'} left
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '14px', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          {isManager ? (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="pl-field" style={{ minWidth: '230px', marginBottom: 0 }}>
                <label>Alert recipient email</label>
                <input
                  type="email"
                  value={alertEmail}
                  onChange={(e) => setAlertEmail(e.target.value)}
                  placeholder="owner@primelab.local"
                />
              </div>
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                disabled={Boolean(busyKey)}
                onClick={handleSendExpiryAlert}
              >
                {busyKey === 'expiry-alert' ? 'Sending Alert...' : 'Scan & Send Alert Email'}
              </button>
              <button
                type="button"
                className="pl-btn pl-btn-secondary"
                disabled={Boolean(busyKey)}
                onClick={fetchExpirySummary}
              >
                Refresh Scan
              </button>
            </div>
          ) : (
            <div style={{ fontSize: '13px', color: '#64748b' }}>
              Switch to a Manager or Owner role to dispatch alert emails.
            </div>
          )}

          {isManager && (
            <div className="pl-field" style={{ minWidth: '260px', marginBottom: 0 }}>
              <label>Override email (optional)</label>
              <input
                type="email"
                value={supplierEmail}
                onChange={(e) => setSupplierEmail(e.target.value)}
                placeholder="Blank = use PO's supplier email"
              />
            </div>
          )}
        </div>
      </div>

      {/* Purchase Orders Table */}
      <div className="pl-card">
        <div className="pl-table-wrap">
          <table className="pl-table">
            <thead>
              <tr>
                <th>PO Number</th>
                <th>Supplier</th>
                <th>Ordered On</th>
                <th>Line Items</th>
                <th>Status</th>
                <th>PDF &amp; Email</th>
                <th>Audit / Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    Loading purchase orders...
                  </td>
                </tr>
              )}

              {!loading && orders.length === 0 && (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    No Purchase Orders yet. Select low-stock items on the Inventory page to generate one.
                  </td>
                </tr>
              )}

              {!loading &&
                orders.map((po) => {
                  const isDownloading = busyKey === `pdf-${po.poNumber}`;
                  const isEmailing = busyKey === `email-${po.poNumber}`;
                  const itemCount = po.items ? po.items.length : 0;

                  return (
                    <tr key={po._id}>
                      <td className="pl-mono">
                        <strong>{po.poNumber}</strong>
                      </td>
                      <td>
                        <div>{po.supplier}</div>
                        {po.supplierEmail && (
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{po.supplierEmail}</div>
                        )}
                      </td>
                      <td>{po.orderedOn}</td>
                      <td>{itemCount} reagent{itemCount > 1 ? 's' : ''}</td>
                      <td>{renderStatusPill(po.status)}</td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-start' }}>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="pl-btn pl-btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              disabled={Boolean(busyKey)}
                              onClick={() => handleDownloadPdf(po.poNumber)}
                            >
                              {isDownloading ? 'PDF...' : 'Download PDF'}
                            </button>
                            {isManager && (
                              <button
                                type="button"
                                className="pl-btn pl-btn-secondary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                                disabled={Boolean(busyKey)}
                                onClick={() => handleSendPoEmail(po, false)}
                              >
                                {isEmailing ? 'Sending...' : 'Email PDF'}
                              </button>
                            )}
                          </div>
                          {po.emailPreviewUrl && (
                            <a
                              href={po.emailPreviewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: '12px', color: '#0f766e', fontWeight: 600, textDecoration: 'underline' }}
                            >
                              View Sent Email ↗
                            </a>
                          )}
                        </div>
                      </td>
                      <td>
                        {po.status === 'Received' && (
                          <span style={{ fontSize: '12px', color: '#475569' }}>
                            Verified by <strong>{po.verifiedBy || 'Manager'}</strong> ({po.invoiceNumber})
                          </span>
                        )}

                        {po.status === 'Declined' && (
                          <span style={{ fontSize: '12px', color: '#991b1b' }}>
                            <strong>Declined:</strong> {po.declineReason || 'Unavailable'}
                          </span>
                        )}

                        {(po.status === 'Pending' || po.status === 'Confirmed' || po.status === 'Dispatched') && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                            <button
                              type="button"
                              className="pl-btn pl-btn-primary"
                              style={{ padding: '6px 12px', fontSize: '13px' }}
                              onClick={() => openReceiveForm(po)}
                            >
                              {po.status === 'Dispatched' ? 'Verify Dispatched Stock' : 'Receive & Verify Stock'}
                            </button>
                            {po.status === 'Confirmed' && po.expectedDeliveryDate && (
                              <span style={{ fontSize: '11px', color: '#1e40af' }}>
                                ETA: {po.expectedDeliveryDate}
                              </span>
                            )}
                            {po.status === 'Dispatched' && po.supplierInvoiceNumber && (
                              <span style={{ fontSize: '11px', color: '#3730a3' }}>
                                Supplier invoice: {po.supplierInvoiceNumber}
                              </span>
                            )}
                          </div>
                        )}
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