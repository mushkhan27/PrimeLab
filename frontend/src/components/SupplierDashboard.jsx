import { useEffect, useState } from 'react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './InventoryModule.css';
import './SupplierDashboard.css';

export default function SupplierDashboard({ mode = 'incoming' }) {
  const { user, updateUser } = useAuth();

  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    confirmed: 0,
    dispatched: 0,
    declined: 0,
    received: 0
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Currently opened PO action panel: 'confirm' | 'dispatch' | 'decline' | 'view' | ''
  const [activePO, setActivePO] = useState(null);
  const [actionType, setActionType] = useState('');

  // Confirm / Dispatch / Decline form state
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [supplierNote, setSupplierNote] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [declineReason, setDeclineReason] = useState('');
  const [dispatchItems, setDispatchItems] = useState([]);

  // Profile form state
  const [profileName, setProfileName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');

  // Feedback & busy state
  const [validationErrors, setValidationErrors] = useState([]);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyPdf, setBusyPdf] = useState('');

  function clearFeedback() {
    setValidationErrors([]);
    setSuccessMsg('');
    setErrorMsg('');
  }

  async function fetchOrders() {
    setLoading(true);
    try {
      const res = await api.get('/supplier/orders');
      setOrders(res.data.data || []);
      if (res.data.summary) {
        setSummary(res.data.summary);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to load purchase orders.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchProfile() {
    setLoading(true);
    try {
      const res = await api.get('/supplier/profile');
      const data = res.data.data || {};
      setProfileName(data.name || '');
      setCompanyName(data.companyName || '');
      setContactPhone(data.contactPhone || '');
      setCompanyAddress(data.companyAddress || '');
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to load supplier profile.');
    } finally {
      setLoading(false);
    }
  }

  // Reload appropriate view data and reset open forms whenever sidebar tab changes
  useEffect(() => {
    setActivePO(null);
    setActionType('');
    setStatusFilter('All');
    setSearch('');
    clearFeedback();

    if (mode === 'profile') {
      fetchProfile();
    } else {
      fetchOrders();
    }
  }, [mode]);

  function openConfirmPanel(po) {
    clearFeedback();
    setActivePO(po);
    setActionType('confirm');
    setExpectedDeliveryDate(po.expectedDeliveryDate || '');
    setSupplierNote(po.supplierNote || '');
  }

  function openDispatchPanel(po) {
    clearFeedback();
    setActivePO(po);
    setActionType('dispatch');
    setExpectedDeliveryDate(po.expectedDeliveryDate || '');
    setSupplierInvoiceNumber(po.supplierInvoiceNumber || '');
    setSupplierNote(po.supplierNote || '');

    const copied = [];
    for (let i = 0; i < po.items.length; i++) {
      const item = po.items[i];
      copied.push({
        itemName: item.itemName,
        orderedQuantity: item.orderedQuantity,
        unit: item.unit || 'bottles',
        dispatchedQuantity: item.dispatchedQuantity > 0 ? item.dispatchedQuantity : item.orderedQuantity,
        batchNo: item.batchNo || '',
        expiryDate: item.expiryDate || ''
      });
    }
    setDispatchItems(copied);
  }

  function openDeclinePanel(po) {
    clearFeedback();
    setActivePO(po);
    setActionType('decline');
    setDeclineReason('');
  }

  function openViewPanel(po) {
    clearFeedback();
    setActivePO(po);
    setActionType('view');
  }

  function closePanel() {
    setActivePO(null);
    setActionType('');
    setValidationErrors([]);
  }

  function handleDispatchLineChange(index, field, value) {
    const updated = [];
    for (let i = 0; i < dispatchItems.length; i++) {
      if (i === index) {
        updated.push({
          ...dispatchItems[i],
          [field]: value
        });
      } else {
        updated.push(dispatchItems[i]);
      }
    }
    setDispatchItems(updated);
  }

  async function handleConfirmSubmit(e) {
    e.preventDefault();
    clearFeedback();

    if (!expectedDeliveryDate.trim()) {
      setValidationErrors(['Expected delivery date is required.']);
      return;
    }

    setBusy(true);
    try {
      const res = await api.patch(
        `/supplier/orders/${encodeURIComponent(activePO.poNumber)}/confirm`,
        {
          expectedDeliveryDate: expectedDeliveryDate.trim(),
          supplierNote: supplierNote.trim()
        }
      );
      setSuccessMsg(res.data.message);
      closePanel();
      await fetchOrders();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to confirm order.');
    } finally {
      setBusy(false);
    }
  }

  function collectDispatchErrors() {
    const errs = [];
    let totalUnits = 0;

    for (let i = 0; i < dispatchItems.length; i++) {
      const line = dispatchItems[i];
      const qty = Number(line.dispatchedQuantity);

      if (!Number.isFinite(qty) || qty < 0) {
        errs.push(`${line.itemName}: Dispatched quantity cannot be negative.`);
        continue;
      }

      if (qty > line.orderedQuantity) {
        errs.push(
          `${line.itemName}: Dispatched quantity (${qty}) exceeds ordered quantity (${line.orderedQuantity}).`
        );
        continue;
      }

      if (qty > 0) {
        if (!line.batchNo.trim()) {
          errs.push(`${line.itemName}: Batch number is required when dispatching.`);
        }
        if (!line.expiryDate.trim()) {
          errs.push(`${line.itemName}: Expiry date is required when dispatching.`);
        }
        totalUnits += qty;
      }
    }

    if (totalUnits === 0 && errs.length === 0) {
      errs.push('At least one item must have a dispatched quantity greater than 0. Decline the order instead if out of stock.');
    }

    return errs;
  }

  async function handleDispatchSubmit(e) {
    e.preventDefault();
    clearFeedback();

    const clientErrors = collectDispatchErrors();
    if (clientErrors.length > 0) {
      setValidationErrors(clientErrors);
      return;
    }

    const payloadItems = [];
    for (let i = 0; i < dispatchItems.length; i++) {
      const line = dispatchItems[i];
      payloadItems.push({
        itemName: line.itemName,
        dispatchedQuantity: Number(line.dispatchedQuantity),
        batchNo: line.batchNo.trim(),
        expiryDate: line.expiryDate.trim()
      });
    }

    setBusy(true);
    try {
      const res = await api.patch(
        `/supplier/orders/${encodeURIComponent(activePO.poNumber)}/dispatch`,
        {
          supplierInvoiceNumber: supplierInvoiceNumber.trim(),
          expectedDeliveryDate: expectedDeliveryDate.trim(),
          supplierNote: supplierNote.trim(),
          items: payloadItems
        }
      );
      setSuccessMsg(res.data.message);
      closePanel();
      await fetchOrders();
    } catch (err) {
      const serverErrors = err.response?.data?.errors;
      if (serverErrors && serverErrors.length > 0) {
        setValidationErrors(serverErrors);
      } else {
        setErrorMsg(err.response?.data?.message || 'Unable to dispatch order.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeclineSubmit(e) {
    e.preventDefault();
    clearFeedback();

    if (!declineReason.trim()) {
      setValidationErrors(['Please provide a short reason for declining this order.']);
      return;
    }

    setBusy(true);
    try {
      const res = await api.patch(
        `/supplier/orders/${encodeURIComponent(activePO.poNumber)}/decline`,
        { declineReason: declineReason.trim() }
      );
      setSuccessMsg(res.data.message);
      closePanel();
      await fetchOrders();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to decline order.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdf(poNumber) {
    setBusyPdf(poNumber);
    setErrorMsg('');

    try {
      const res = await api.get(
        `/supplier/orders/${encodeURIComponent(poNumber)}/pdf`,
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
      setErrorMsg(err.response?.data?.message || `Unable to download PDF for ${poNumber}.`);
    } finally {
      setBusyPdf('');
    }
  }

  async function handleProfileSave(e) {
    e.preventDefault();
    clearFeedback();

    if (!profileName.trim() || !companyName.trim()) {
      setValidationErrors(['Representative name and company name are required.']);
      return;
    }

    setBusy(true);
    try {
      const res = await api.put('/supplier/profile', {
        name: profileName.trim(),
        companyName: companyName.trim(),
        contactPhone: contactPhone.trim(),
        companyAddress: companyAddress.trim()
      });

      const saved = res.data.data;
      if (saved && updateUser) {
        updateUser({
          id: saved._id || user?.id,
          name: saved.name,
          email: saved.email,
          role: saved.role,
          badgeOrPatientId: saved.badgeOrPatientId || '',
          companyName: saved.companyName || '',
          contactPhone: saved.contactPhone || '',
          companyAddress: saved.companyAddress || ''
        });
      }
      setSuccessMsg(res.data.message || 'Supplier profile updated.');
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to update profile.');
    } finally {
      setBusy(false);
    }
  }

  function renderStatusPill(status) {
    if (status === 'Pending') return <span className="pl-pill pl-pill-pending">Pending</span>;
    if (status === 'Confirmed') return <span className="pl-pill pl-pill-confirmed">Confirmed</span>;
    if (status === 'Dispatched') return <span className="pl-pill pl-pill-dispatched">Dispatched</span>;
    if (status === 'Declined') return <span className="pl-pill pl-pill-declined">Declined</span>;
    if (status === 'Received') return <span className="pl-pill pl-pill-received">Received</span>;
    return <span className="pl-pill">{status}</span>;
  }

  function formatShortDate(dateValue) {
    if (!dateValue) return '—';
    return new Date(dateValue).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatItemsSummary(items) {
    if (!items || items.length === 0) return 'No items';
    const names = [];
    for (let i = 0; i < items.length; i++) {
      names.push(items[i].itemName);
    }
    if (names.length === 1) return names[0];
    return `${names.length} items (${names[0]}, ...)`;
  }

  // ---------- View 1: Editable Company Profile ----------
  if (mode === 'profile') {
    return (
      <div className="pl-page">
        <div className="pl-page-header">
          <div>
            <h1 className="pl-page-title">Company Profile</h1>
            <p className="pl-page-subtitle">
              Keep your supplier representative details and dispatch contact information up to date.
            </p>
          </div>
        </div>

        {successMsg && <div className="pl-success-banner">{successMsg}</div>}
        {errorMsg && (
          <div className="pl-validation-banner">
            <strong>Error:</strong> {errorMsg}
          </div>
        )}
        {validationErrors.length > 0 && (
          <div className="pl-validation-banner">
            <strong>Fix before saving:</strong>
            <ul className="pl-validation-list">
              {validationErrors.map((errText, idx) => (
                <li key={idx}>{errText}</li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleProfileSave} className="pl-card pl-card-pad">
          {loading ? (
            <div style={{ padding: '24px', color: '#64748b' }}>Loading profile...</div>
          ) : (
            <>
              <div className="pl-profile-grid">
                <div className="pl-field">
                  <label>Representative Name</label>
                  <input
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Company Name</label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Contact Phone</label>
                  <input
                    type="text"
                    placeholder="+88017..."
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Company Address</label>
                  <input
                    type="text"
                    placeholder="Street, area, city"
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                  />
                </div>

                <div className="pl-field">
                  <label>Login Email (Read-Only)</label>
                  <div className="pl-readonly-value">{user?.email || '—'}</div>
                </div>

                <div className="pl-field">
                  <label>Supplier ID (Read-Only)</label>
                  <div className="pl-readonly-value pl-mono">{user?.badgeOrPatientId || 'Registered Supplier'}</div>
                </div>
              </div>

              <div className="pl-receive-footer">
                <button type="submit" className="pl-btn pl-btn-primary" disabled={busy}>
                  {busy ? 'Saving...' : 'Save Profile Changes'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    );
  }

  // ---------- View 2: Order Detail / Confirm / Dispatch / Decline ----------
  if (activePO) {
    return (
      <div className="pl-page">
        <div className="pl-breadcrumb">
          <button type="button" onClick={closePanel}>
            {mode === 'history' ? 'Order History' : 'Incoming Orders'}
          </button>
          {' / '}
          <span>{activePO.poNumber}</span>
        </div>

        <div className="pl-page-header">
          <div>
            <h1 className="pl-page-title">
              {actionType === 'confirm' && `Confirm ${activePO.poNumber}`}
              {actionType === 'dispatch' && `Dispatch Items — ${activePO.poNumber}`}
              {actionType === 'decline' && `Decline ${activePO.poNumber}`}
              {actionType === 'view' && `Order Details — ${activePO.poNumber}`}
            </h1>
            <p className="pl-page-subtitle">
              {actionType === 'confirm' && 'Confirm stock availability and share your expected delivery date.'}
              {actionType === 'dispatch' && 'Enter exact dispatched quantities, batch numbers, and expiry dates for PrimeLab verification.'}
              {actionType === 'decline' && 'Let PrimeLab know why this purchase order cannot be fulfilled.'}
              {actionType === 'view' && 'Full fulfillment breakdown and timestamps for this purchase order.'}
            </p>
          </div>

          <button
            type="button"
            className="pl-btn pl-btn-secondary"
            disabled={busyPdf === activePO.poNumber}
            onClick={() => handleDownloadPdf(activePO.poNumber)}
          >
            {busyPdf === activePO.poNumber ? 'Generating PDF...' : 'Download PO PDF'}
          </button>
        </div>

        {errorMsg && (
          <div className="pl-validation-banner">
            <strong>Error:</strong> {errorMsg}
          </div>
        )}

        {validationErrors.length > 0 && (
          <div className="pl-validation-banner">
            <strong>{validationErrors.length} Problem(s) to fix:</strong>
            <ul className="pl-validation-list">
              {validationErrors.map((errText, idx) => (
                <li key={idx}>{errText}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="pl-card pl-card-pad">
          <div className="pl-po-meta-strip">
            <div className="pl-meta-block">
              <span>PO Number</span>
              <strong className="pl-mono">{activePO.poNumber}</strong>
            </div>
            <div className="pl-meta-block">
              <span>Ordered On</span>
              <strong>{activePO.orderedOn}</strong>
            </div>
            <div className="pl-meta-block">
              <span>Status</span>
              {renderStatusPill(activePO.status)}
            </div>
            {activePO.expectedDeliveryDate && (
              <div className="pl-meta-block">
                <span>Expected Delivery</span>
                <strong>{activePO.expectedDeliveryDate}</strong>
              </div>
            )}
            {activePO.supplierInvoiceNumber && (
              <div className="pl-meta-block">
                <span>Supplier Invoice</span>
                <strong className="pl-mono">{activePO.supplierInvoiceNumber}</strong>
              </div>
            )}
          </div>

          {/* Confirm Form */}
          {actionType === 'confirm' && (
            <form onSubmit={handleConfirmSubmit}>
              <div className="pl-table-wrap" style={{ marginBottom: '20px' }}>
                <table className="pl-table">
                  <thead>
                    <tr>
                      <th>Reagent</th>
                      <th>Ordered Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePO.items.map((item, idx) => (
                      <tr key={idx}>
                        <td><div className="pl-reagent-box">{item.itemName}</div></td>
                        <td style={{ fontWeight: 600 }}>{item.orderedQuantity} {item.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pl-invoice-grid" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none' }}>
                <div className="pl-field">
                  <label>Expected Delivery Date</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., 05 Jan 2027"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  />
                </div>
                <div className="pl-field">
                  <label>Note to Lab Manager (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g., All batches in stock, shipping via courier"
                    value={supplierNote}
                    onChange={(e) => setSupplierNote(e.target.value)}
                  />
                </div>
              </div>

              <div className="pl-receive-footer">
                <button type="button" className="pl-btn pl-btn-secondary" onClick={closePanel}>
                  Cancel
                </button>
                <button type="submit" className="pl-btn pl-btn-primary" disabled={busy}>
                  {busy ? 'Confirming...' : 'Confirm Order'}
                </button>
              </div>
            </form>
          )}

          {/* Dispatch Form */}
          {actionType === 'dispatch' && (
            <form onSubmit={handleDispatchSubmit}>
              <div className="pl-table-wrap">
                <table className="pl-table">
                  <thead>
                    <tr>
                      <th>Reagent</th>
                      <th>Ordered</th>
                      <th>Dispatch Qty</th>
                      <th>Batch No.</th>
                      <th>Expiry Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dispatchItems.map((line, index) => {
                      const qtyNum = Number(line.dispatchedQuantity);
                      const qtyInvalid = !Number.isFinite(qtyNum) || qtyNum < 0 || qtyNum > line.orderedQuantity;
                      const needsMeta = qtyNum > 0;
                      const missingBatch = needsMeta && !line.batchNo.trim();
                      const missingExpiry = needsMeta && !line.expiryDate.trim();

                      return (
                        <tr key={index}>
                          <td><div className="pl-reagent-box">{line.itemName}</div></td>
                          <td style={{ whiteSpace: 'nowrap', fontWeight: 500 }}>
                            {line.orderedQuantity} {line.unit}
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              max={line.orderedQuantity}
                              className={qtyInvalid ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                              style={{ maxWidth: '100px' }}
                              value={line.dispatchedQuantity}
                              onChange={(e) => handleDispatchLineChange(index, 'dispatchedQuantity', e.target.value)}
                            />
                            {qtyInvalid && (
                              <span className="pl-field-error-text">0 to {line.orderedQuantity}</span>
                            )}
                          </td>
                          <td>
                            <input
                              type="text"
                              className={missingBatch ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                              placeholder="e.g., GL-99001"
                              value={line.batchNo}
                              onChange={(e) => handleDispatchLineChange(index, 'batchNo', e.target.value)}
                            />
                            {missingBatch && <span className="pl-field-error-text">Required</span>}
                          </td>
                          <td>
                            <input
                              type="text"
                              className={missingExpiry ? 'pl-cell-input pl-input-error' : 'pl-cell-input'}
                              placeholder="DD Mon YYYY"
                              value={line.expiryDate}
                              onChange={(e) => handleDispatchLineChange(index, 'expiryDate', e.target.value)}
                            />
                            {missingExpiry && <span className="pl-field-error-text">Required</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pl-invoice-grid">
                <div className="pl-field">
                  <label>Supplier Invoice Number</label>
                  <input
                    type="text"
                    placeholder="e.g., SUP-INV-9001"
                    value={supplierInvoiceNumber}
                    onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  />
                </div>
                <div className="pl-field">
                  <label>Expected Delivery Date</label>
                  <input
                    type="text"
                    placeholder="e.g., 05 Jan 2027"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="pl-field" style={{ marginTop: '16px' }}>
                <label>Dispatch / Courier Note (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g., Cold-chain box #14 dispatched via Sundarban"
                  value={supplierNote}
                  onChange={(e) => setSupplierNote(e.target.value)}
                />
              </div>

              <div className="pl-receive-footer">
                <button type="button" className="pl-btn pl-btn-secondary" onClick={closePanel}>
                  Cancel
                </button>
                <button type="submit" className="pl-btn pl-btn-primary" disabled={busy}>
                  {busy ? 'Dispatching...' : 'Dispatch Items to PrimeLab'}
                </button>
              </div>
            </form>
          )}

          {/* Decline Form */}
          {actionType === 'decline' && (
            <form onSubmit={handleDeclineSubmit}>
              <div className="pl-field">
                <label>Reason for Declining Order</label>
                <textarea
                  className="pl-textarea"
                  required
                  placeholder="e.g., Glucose reagent out of stock until mid-January."
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                />
              </div>

              <div className="pl-receive-footer">
                <button type="button" className="pl-btn pl-btn-secondary" onClick={closePanel}>
                  Cancel
                </button>
                <button type="submit" className="pl-btn pl-btn-danger" disabled={busy}>
                  {busy ? 'Declining...' : 'Confirm Decline'}
                </button>
              </div>
            </form>
          )}

          {/* Read-Only Order View */}
          {actionType === 'view' && (
            <>
              {(activePO.supplierNote || activePO.declineReason) && (
                <div className="pl-sup-note-box">
                  {activePO.supplierNote && (
                    <div><strong>Supplier Note:</strong> {activePO.supplierNote}</div>
                  )}
                  {activePO.declineReason && (
                    <div style={{ color: '#991b1b' }}>
                      <strong>Decline Reason:</strong> {activePO.declineReason}
                    </div>
                  )}
                </div>
              )}

              <div className="pl-table-wrap">
                <table className="pl-table">
                  <thead>
                    <tr>
                      <th>Reagent</th>
                      <th>Ordered</th>
                      <th>Dispatched</th>
                      <th>Received by Lab</th>
                      <th>Batch No.</th>
                      <th>Expiry Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePO.items.map((item, idx) => (
                      <tr key={idx}>
                        <td><strong>{item.itemName}</strong></td>
                        <td>{item.orderedQuantity} {item.unit}</td>
                        <td>{item.dispatchedQuantity || 0} {item.unit}</td>
                        <td>{item.receivedQuantity || 0} {item.unit}</td>
                        <td className="pl-mono">{item.batchNo || '—'}</td>
                        <td>{item.expiryDate || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pl-sup-note-box" style={{ marginTop: '18px', marginBottom: 0 }}>
                <div><strong>Confirmed At:</strong> {formatShortDate(activePO.confirmedAt)}</div>
                <div><strong>Dispatched At:</strong> {formatShortDate(activePO.dispatchedAt)}</div>
                {activePO.status === 'Declined' && (
                  <div><strong>Declined At:</strong> {formatShortDate(activePO.declinedAt)}</div>
                )}
                {activePO.status === 'Received' && (
                  <div>
                    <strong>Verified by PrimeLab:</strong> {activePO.verifiedBy || 'Manager'} ({formatShortDate(activePO.verifiedAt)})
                    {activePO.invoiceNumber ? ` — Invoice ${activePO.invoiceNumber}` : ''}
                  </div>
                )}
              </div>

              <div className="pl-receive-footer">
                <button type="button" className="pl-btn pl-btn-secondary" onClick={closePanel}>
                  Back to Orders
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---------- View 3: Orders List (Incoming or History) ----------
  const isHistory = mode === 'history';
  const keyword = search.trim().toLowerCase();
  const visibleOrders = [];

  for (let i = 0; i < orders.length; i++) {
    const po = orders[i];
    let matchesMode = false;

    if (isHistory) {
      matchesMode = po.status === 'Received' || po.status === 'Declined';
    } else {
      matchesMode = po.status === 'Pending' || po.status === 'Confirmed' || po.status === 'Dispatched';
    }

    let matchesStatus = statusFilter === 'All' || po.status === statusFilter;

    let matchesSearch = !keyword || po.poNumber.toLowerCase().includes(keyword);
    if (!matchesSearch && po.items) {
      for (let j = 0; j < po.items.length; j++) {
        if (po.items[j].itemName.toLowerCase().includes(keyword)) {
          matchesSearch = true;
          break;
        }
      }
    }

    if (matchesMode && matchesStatus && matchesSearch) {
      visibleOrders.push(po);
    }
  }

  return (
    <div className="pl-page">
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">
            {isHistory ? 'Order History' : 'Incoming Purchase Orders'}
          </h1>
          <p className="pl-page-subtitle">
            {isHistory
              ? `Completed and declined purchase orders for ${user?.companyName || user?.name}.`
              : `Confirm incoming requests from PrimeLab and dispatch items with batch & expiry details.`}
          </p>
        </div>

        <button
          type="button"
          className="pl-btn pl-btn-secondary"
          disabled={loading}
          onClick={fetchOrders}
        >
          Refresh Orders
        </button>
      </div>

      {successMsg && <div className="pl-success-banner">{successMsg}</div>}
      {errorMsg && (
        <div className="pl-validation-banner">
          <strong>Error:</strong> {errorMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="pl-kpi-grid">
        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Pending Confirmation</span>
          <div className="pl-kpi-value pl-text-warning">{loading ? '—' : summary.pending}</div>
          <span className="pl-kpi-meta">Needs your response</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Ready to Dispatch</span>
          <div className="pl-kpi-value">{loading ? '—' : summary.confirmed}</div>
          <span className="pl-kpi-meta">Confirmed by you</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Dispatched</span>
          <div className="pl-kpi-value">{loading ? '—' : summary.dispatched}</div>
          <span className="pl-kpi-meta">Awaiting lab check-in</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Completed</span>
          <div className="pl-kpi-value">{loading ? '—' : summary.received}</div>
          <span className="pl-kpi-meta">{summary.declined} declined</span>
        </div>
      </div>

      <div className="pl-card">
        <div className="pl-tabs-bar">
          <div className="pl-tabs">
            {!isHistory ? (
              <>
                <button
                  type="button"
                  className={statusFilter === 'All' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('All')}
                >
                  All Active ({summary.pending + summary.confirmed + summary.dispatched})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'Pending' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('Pending')}
                >
                  Pending ({summary.pending})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'Confirmed' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('Confirmed')}
                >
                  Confirmed ({summary.confirmed})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'Dispatched' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('Dispatched')}
                >
                  Dispatched ({summary.dispatched})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={statusFilter === 'All' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('All')}
                >
                  All History ({summary.received + summary.declined})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'Received' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('Received')}
                >
                  Received ({summary.received})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'Declined' ? 'pl-tab-btn active' : 'pl-tab-btn'}
                  onClick={() => setStatusFilter('Declined')}
                >
                  Declined ({summary.declined})
                </button>
              </>
            )}
          </div>

          <input
            type="text"
            className="pl-search-input"
            placeholder="Search PO number or reagent..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="pl-table-wrap">
          <table className="pl-table">
            <thead>
              <tr>
                <th>PO Number</th>
                <th>Ordered On</th>
                <th>Items</th>
                <th>{isHistory ? 'Invoice / Outcome' : 'Expected Delivery'}</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    Loading supplier orders...
                  </td>
                </tr>
              )}

              {!loading && visibleOrders.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    {isHistory
                      ? 'No completed or declined orders yet.'
                      : 'No active orders assigned to your supplier account right now.'}
                  </td>
                </tr>
              )}

              {!loading &&
                visibleOrders.map((po) => (
                  <tr key={po._id}>
                    <td className="pl-mono">
                      <strong>{po.poNumber}</strong>
                    </td>
                    <td>{po.orderedOn}</td>
                    <td>{formatItemsSummary(po.items)}</td>
                    <td>
                      {isHistory ? (
                        po.status === 'Received'
                          ? <span className="pl-mono">{po.invoiceNumber || 'Verified'}</span>
                          : <span style={{ fontSize: '12px', color: '#991b1b' }}>{po.declineReason || 'Declined'}</span>
                      ) : (
                        po.expectedDeliveryDate || '—'
                      )}
                    </td>
                    <td>{renderStatusPill(po.status)}</td>
                    <td>
                      <div className="pl-action-group">
                        <button
                          type="button"
                          className="pl-btn pl-btn-secondary"
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                          disabled={busyPdf === po.poNumber}
                          onClick={() => handleDownloadPdf(po.poNumber)}
                        >
                          {busyPdf === po.poNumber ? 'PDF...' : 'PDF'}
                        </button>

                        {po.status === 'Pending' && (
                          <>
                            <button
                              type="button"
                              className="pl-btn pl-btn-primary"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={() => openConfirmPanel(po)}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              className="pl-btn pl-btn-danger-outline"
                              style={{ padding: '5px 10px', fontSize: '12px' }}
                              onClick={() => openDeclinePanel(po)}
                            >
                              Decline
                            </button>
                          </>
                        )}

                        {po.status === 'Confirmed' && (
                          <button
                            type="button"
                            className="pl-btn pl-btn-primary"
                            style={{ padding: '5px 10px', fontSize: '12px' }}
                            onClick={() => openDispatchPanel(po)}
                          >
                            Dispatch Items
                          </button>
                        )}

                        {(po.status === 'Dispatched' || po.status === 'Received' || po.status === 'Declined') && (
                          <button
                            type="button"
                            className="pl-btn pl-btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '12px' }}
                            onClick={() => openViewPanel(po)}
                          >
                            View Details
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}