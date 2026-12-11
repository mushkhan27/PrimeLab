import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './InventoryModule.css';

export default function PurchaseOrdersPage() {
  const { user, loginAsDemo } = useAuth();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activePO, setActivePO] = useState(null); // The PO currently open in "Receive stock" mode

  // Editable line-item state for Receive Stock screen
  const [lineItems, setLineItems] = useState([]);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceFileName, setInvoiceFileName] = useState('');
  const [validationErrors, setValidationErrors] = useState([]);
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const isManager = user?.role === 'Manager' || user?.role === 'Owner';

  async function fetchOrders(autoOpenFirstPending) {
    try {
      const res = await api.get('/inventory/purchase-orders');
      const list = res.data.data || [];
      setOrders(list);

      if (autoOpenFirstPending) {
        for (let i = 0; i < list.length; i++) {
          if (list[i].status === 'Pending') {
            openReceiveForm(list[i]);
            break;
          }
        }
      }
    } catch (err) {
      console.error('Failed to load purchase orders:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchOrders(true);
  }, []);

  function openReceiveForm(po) {
    setActivePO(po);
    setSuccessMsg('');
    setValidationErrors([]);

    const copiedItems = [];
    for (let i = 0; i < po.items.length; i++) {
      copiedItems.push({
        itemName: po.items[i].itemName,
        orderedQuantity: po.items[i].orderedQuantity,
        unit: po.items[i].unit || 'bottles',
        receivedQuantity: po.items[i].receivedQuantity,
        batchNo: po.items[i].batchNo || '',
        expiryDate: po.items[i].expiryDate || ''
      });
    }

    setLineItems(copiedItems);
    setInvoiceNumber(po.invoiceNumber || 'INV-77412');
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

  // Client-side validation matching Figma rules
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

      if (!item.expiryDate || !item.expiryDate.trim()) {
        errs.push(`Missing expiry date (${item.itemName})`);
      }

      if (!item.batchNo || !item.batchNo.trim()) {
        errs.push(`Missing batch number (${item.itemName})`);
      }
    }
    return errs;
  }

  async function handleConfirmReceipt(e) {
    e.preventDefault();
    setSuccessMsg('');

    const clientErrors = collectClientErrors();
    if (clientErrors.length > 0) {
      setValidationErrors(clientErrors);
      return;
    }

    setValidationErrors([]);
    setBusy(true);

    try {
      const res = await api.post(`/inventory/purchase-orders/${activePO.poNumber}/receive`, {
        items: lineItems,
        invoiceNumber,
        invoiceFileName
      });

      setSuccessMsg(res.data.message);
      setActivePO(null);
      await fetchOrders(false);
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

  async function handleSwitchToManager() {
    setBusy(true);
    try {
      await loginAsDemo('Manager');
      setValidationErrors([]);
    } finally {
      setBusy(false);
    }
  }

  // ---------- View A: Figma "Receive stock" Verification Screen ----------
  if (activePO) {
    return (
      <div className="pl-page">
        <div className="pl-breadcrumb">
          <button type="button" onClick={() => navigate('/inventory')}>Inventory</button>
          {' / '}
          <button type="button" onClick={() => setActivePO(null)}>Purchase Orders</button>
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

        {/* Figma Red Validation Banner */}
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
              <span className="pl-pill pl-pill-pending">{activePO.status}</span>
            </div>
          </div>

          {/* Line Items Verification Table */}
          <div className="pl-table-wrap">
            <table className="pl-table">
              <thead>
                <tr>
                  <th>Reagent</th>
                  <th>Ordered</th>
                  <th>Received</th>
                  <th>Batch no.</th>
                  <th>Expiry date</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((line, index) => {
                  const qtyNum = Number(line.receivedQuantity);
                  const qtyExceeds = !isNaN(qtyNum) && qtyNum > line.orderedQuantity;
                  const missingExpiry = !line.expiryDate || !line.expiryDate.trim();
                  const missingBatch = !line.batchNo || !line.batchNo.trim();

                  return (
                    <tr key={index}>
                      <td>
                        <div className="pl-reagent-box">{line.itemName}</div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 500 }}>
                        {line.orderedQuantity} {line.unit}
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
                          placeholder="GL-88213"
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
                          placeholder="DD Mon YYYY"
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
              onClick={() => setActivePO(null)}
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

  // ---------- View B: Purchase Orders Directory ----------
  return (
    <div className="pl-page">
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">Purchase Orders &amp; Intake Verification</h1>
          <p className="pl-page-subtitle">
            Closed-loop restock control: stock increments only after a Lab Manager confirms physical receipt.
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

      {successMsg && <div className="pl-success-banner">{successMsg}</div>}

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
                <th>Audit / Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    Loading purchase orders...
                  </td>
                </tr>
              )}

              {!loading && orders.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    No Purchase Orders yet. Select low-stock items on the Inventory page to generate one.
                  </td>
                </tr>
              )}

              {!loading &&
                orders.map((po) => (
                  <tr key={po._id}>
                    <td className="pl-mono">
                      <strong>{po.poNumber}</strong>
                    </td>
                    <td>{po.supplier}</td>
                    <td>{po.orderedOn}</td>
                    <td>{po.items.length} reagent{po.items.length > 1 ? 's' : ''}</td>
                    <td>
                      {po.status === 'Pending' ? (
                        <span className="pl-pill pl-pill-pending">Pending</span>
                      ) : (
                        <span className="pl-pill pl-pill-received">Received</span>
                      )}
                    </td>
                    <td>
                      {po.status === 'Pending' ? (
                        <button
                          type="button"
                          className="pl-btn pl-btn-primary"
                          style={{ padding: '6px 12px', fontSize: '13px' }}
                          onClick={() => openReceiveForm(po)}
                        >
                          Receive &amp; Verify Stock
                        </button>
                      ) : (
                        <span style={{ fontSize: '12px', color: '#475569' }}>
                          Verified by <strong>{po.verifiedBy || 'Manager'}</strong> ({po.invoiceNumber})
                        </span>
                      )}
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