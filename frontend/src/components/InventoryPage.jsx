import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import './InventoryModule.css';

export default function InventoryPage() {
  const navigate = useNavigate();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('low'); // 'all' | 'low' | 'expiring'
  const [search, setSearch] = useState('');
  const [selectedNames, setSelectedNames] = useState([]);

  // Usage-Based Auto-Deduction (Module 1) state
  const [deductItem, setDeductItem] = useState('');
  const [deductAmount, setDeductAmount] = useState(2);

  // Restock Request form state (feeds silent check on the backend)
  const [restockItem, setRestockItem] = useState('');
  const [restockPhysical, setRestockPhysical] = useState('');
  const [restockQty, setRestockQty] = useState('10');

  // Feedback & busy state
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error', text: string }
  const [busy, setBusy] = useState(false);

  async function fetchInventory(autoSelectAlerts) {
    try {
      const res = await api.get('/inventory');
      const list = res.data.data || [];
      setItems(list);

      if (list.length > 0 && !deductItem) {
        setDeductItem(list[0].itemName);
      }

      if (list.length > 0 && !restockItem) {
        setRestockItem(list[0].itemName);
      }

      if (autoSelectAlerts) {
        const preselected = [];
        for (let i = 0; i < list.length; i++) {
          if (list[i].status !== 'OK') {
            preselected.push(list[i].itemName);
          }
        }
        setSelectedNames(preselected);
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Unable to load inventory from server.'
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchInventory(true);
  }, []);

  // Compute KPI counts with explicit loops
  let totalItems = items.length;
  let lowStockCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;

  for (let i = 0; i < items.length; i++) {
    if (items[i].status === 'Low stock') {
      lowStockCount++;
    } else if (items[i].status === 'Expiring in 30 days') {
      expiringCount++;
    } else if (items[i].status === 'Expired') {
      expiredCount++;
    }
  }

  // Filter rows based on active tab & search box
  const visibleItems = [];
  const keyword = search.trim().toLowerCase();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let matchesTab = true;

    if (activeTab === 'low') {
      matchesTab = item.status === 'Low stock' || item.status === 'Expiring in 30 days';
    } else if (activeTab === 'expiring') {
      matchesTab = item.status === 'Expiring in 30 days' || item.status === 'Expired';
    }

    const matchesSearch =
      !keyword ||
      item.itemName.toLowerCase().includes(keyword) ||
      item.batchNo.toLowerCase().includes(keyword);

    if (matchesTab && matchesSearch) {
      visibleItems.push(item);
    }
  }

  function isSelected(itemName) {
    for (let i = 0; i < selectedNames.length; i++) {
      if (selectedNames[i] === itemName) return true;
    }
    return false;
  }

  function toggleSelect(itemName) {
    const next = [];
    let found = false;
    for (let i = 0; i < selectedNames.length; i++) {
      if (selectedNames[i] === itemName) {
        found = true;
      } else {
        next.push(selectedNames[i]);
      }
    }
    if (!found) {
      next.push(itemName);
    }
    setSelectedNames(next);
  }

  // Module 1: Usage-Based Auto-Deduction
  async function handleDeductSubmit(e) {
    e.preventDefault();
    if (!deductItem) return;
    setBusy(true);
    setBanner(null);

    try {
      const res = await api.post('/inventory/deduct', {
        itemName: deductItem,
        amountUsed: Number(deductAmount)
      });
      setBanner({
        type: 'success',
        text: `${res.data.message}: Deducted ${deductAmount} from ${deductItem} (Remaining: ${res.data.updatedItem.quantity} ${res.data.updatedItem.unit}).`
      });
      await fetchInventory(false);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Failed to deduct stock.'
      });
    } finally {
      setBusy(false);
    }
  }

  // Module 3: Standard Restock Request (backend handles silent audit check)
  async function handleRestockSubmit(e) {
    e.preventDefault();
    if (!restockItem) return;

    if (restockPhysical === '') {
      setBanner({ type: 'error', text: 'Enter the physical stock remaining on the shelf.' });
      return;
    }

    setBusy(true);
    setBanner(null);

    try {
      const res = await api.post('/inventory/restock-requests', {
        itemName: restockItem,
        physicalRemaining: Number(restockPhysical),
        requestedQuantity: Number(restockQty)
      });
      setBanner({
        type: 'success',
        text: res.data.message
      });
      setRestockPhysical('');
      setRestockQty('10');
      await fetchInventory(false);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Unable to submit restock request.'
      });
    } finally {
      setBusy(false);
    }
  }

  // Generate Purchase Order from selected items (Feeds Module 2)
  async function handleGeneratePO() {
    if (selectedNames.length === 0) return;
    setBusy(true);
    setBanner(null);

    const poItems = [];
    for (let i = 0; i < items.length; i++) {
      if (isSelected(items[i].itemName)) {
        const deficit = Math.max(items[i].minThreshold * 2 - items[i].quantity, 10);
        poItems.push({
          itemName: items[i].itemName,
          orderedQuantity: deficit,
          unit: items[i].unit,
          batchNo: items[i].batchNo,
          expiryDate: items[i].expiryDate
        });
      }
    }

    try {
      const res = await api.post('/inventory/purchase-orders', {
        supplier: 'MediChem Supplies Ltd',
        items: poItems
      });
      setBanner({
        type: 'success',
        text: res.data.message
      });
      setSelectedNames([]);
      // Navigate straight to Purchase Orders so the user/manager can verify it
      navigate('/purchase-orders');
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Unable to generate Purchase Order.'
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedDemo() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.post('/inventory/seed-demo');
      setBanner({ type: 'success', text: res.data.message });
      await fetchInventory(true);
    } catch (err) {
      setBanner({ type: 'error', text: err.response?.data?.message || 'Seed failed.' });
    } finally {
      setBusy(false);
    }
  }

  function renderStatusPill(status) {
    if (status === 'Low stock') return <span className="pl-pill pl-pill-low">Low stock</span>;
    if (status === 'Expiring in 30 days') return <span className="pl-pill pl-pill-expiring">Expires in 30 days</span>;
    if (status === 'Expired') return <span className="pl-pill pl-pill-expired">Expired</span>;
    return <span className="pl-pill pl-pill-ok">OK</span>;
  }

  return (
    <div className="pl-page">
      {/* Page Header (Matches Figma) */}
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">Expiry and low-stock alerts</h1>
          <p className="pl-page-subtitle">
            Checked daily at 6:00 AM. Select items to build a supplier purchase order.
          </p>
        </div>

        <div className="pl-header-actions">
          <button
            type="button"
            className="pl-btn pl-btn-secondary"
            onClick={handleSeedDemo}
            disabled={busy}
          >
            Reset Demo Stock
          </button>
          <button
            type="button"
            className="pl-btn pl-btn-primary"
            disabled={busy || selectedNames.length === 0}
            onClick={handleGeneratePO}
          >
            Generate purchase order ({selectedNames.length})
          </button>
        </div>
      </div>

      {banner && (
        <div className={banner.type === 'error' ? 'pl-alert pl-alert-danger' : 'pl-success-banner'}>
          {banner.text}
        </div>
      )}

      {/* 4 Figma KPI Cards */}
      <div className="pl-kpi-grid">
        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Total items</span>
          <div className="pl-kpi-value">{loading ? '—' : totalItems}</div>
          <span className="pl-kpi-meta">Tracked reagents</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Low stock</span>
          <div className="pl-kpi-value pl-text-danger">{loading ? '—' : lowStockCount}</div>
          <span className="pl-kpi-meta">Below minimum level</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Expiring in 30 days</span>
          <div className="pl-kpi-value pl-text-warning">{loading ? '—' : expiringCount}</div>
          <span className="pl-kpi-meta">Requires priority rotation</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Expired</span>
          <div className="pl-kpi-value">{loading ? '—' : expiredCount}</div>
          <span className="pl-kpi-meta">Quarantined batches</span>
        </div>
      </div>

      {/* Main Inventory Table Card */}
      <div className="pl-card">
        <div className="pl-tabs-bar">
          <div className="pl-tabs">
            <button
              type="button"
              className={activeTab === 'low' ? 'pl-tab-btn active' : 'pl-tab-btn'}
              onClick={() => setActiveTab('low')}
            >
              Low stock &amp; alerts ({lowStockCount + expiringCount})
            </button>
            <button
              type="button"
              className={activeTab === 'expiring' ? 'pl-tab-btn active' : 'pl-tab-btn'}
              onClick={() => setActiveTab('expiring')}
            >
              Expiring soon ({expiringCount + expiredCount})
            </button>
            <button
              type="button"
              className={activeTab === 'all' ? 'pl-tab-btn active' : 'pl-tab-btn'}
              onClick={() => setActiveTab('all')}
            >
              All reagents ({totalItems})
            </button>
          </div>

          <input
            type="text"
            className="pl-search-input"
            placeholder="Filter reagent or batch..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="pl-table-wrap">
          <table className="pl-table">
            <thead>
              <tr>
                <th style={{ width: '44px' }}></th>
                <th>Item</th>
                <th>Batch</th>
                <th>On hand / minimum</th>
                <th>Expires</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    Loading reagent inventory...
                  </td>
                </tr>
              )}

              {!loading && visibleItems.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                    No reagents match this filter. Switch to "All reagents" or click "Reset Demo Stock".
                  </td>
                </tr>
              )}

              {!loading &&
                visibleItems.map((item) => {
                  const checked = isSelected(item.itemName);
                  const ratio = Math.min(100, Math.round((item.quantity / Math.max(item.minThreshold, 1)) * 100));
                  let fillClass = 'pl-meter-ok';
                  if (item.quantity <= item.minThreshold * 0.5) {
                    fillClass = 'pl-meter-low';
                  } else if (item.quantity <= item.minThreshold) {
                    fillClass = 'pl-meter-warn';
                  }

                  return (
                    <tr key={item._id} className={checked ? 'pl-row-checked' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          className="pl-checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.itemName)}
                        />
                      </td>
                      <td>
                        <strong>{item.itemName}</strong>
                      </td>
                      <td className="pl-mono">{item.batchNo}</td>
                      <td className="pl-stock-cell">
                        <div className="pl-stock-text">
                          {item.quantity} / {item.minThreshold} {item.unit}
                        </div>
                        <div className="pl-meter-track">
                          <div className={`pl-meter-fill ${fillClass}`} style={{ width: `${ratio}%` }}></div>
                        </div>
                      </td>
                      <td>{item.expiryDate}</td>
                      <td>{renderStatusPill(item.status)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* PO Review Footer Bar (Matches Figma) */}
      {selectedNames.length > 0 && (
        <div className="pl-po-review-bar">
          <div className="pl-po-review-info">
            <strong>PO Review: </strong>
            <span>
              MediChem Supplies Ltd, {selectedNames.length} item{selectedNames.length > 1 ? 's' : ''}, PO-2026-DRAFT
            </span>
          </div>

          <div className="pl-header-actions">
            <button
              type="button"
              className="pl-btn pl-btn-secondary"
              onClick={() => window.print()}
            >
              Download PDF
            </button>
            <button
              type="button"
              className="pl-btn pl-btn-primary"
              disabled={busy}
              onClick={handleGeneratePO}
            >
              Send &amp; Queue for Verification
            </button>
          </div>
        </div>
      )}

      {/* Module 1: Usage-Based Auto-Deduction Card */}
      <div className="pl-deduct-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px' }}>Usage-Based Auto-Deduction (Module 1)</h3>
            <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#64748b' }}>
              Simulate test completion to automatically subtract chemical milliliters/bottles from stock.
            </p>
          </div>
        </div>

        <form onSubmit={handleDeductSubmit} className="pl-deduct-form">
          <div className="pl-field">
            <label>Reagent / Chemical</label>
            <select value={deductItem} onChange={(e) => setDeductItem(e.target.value)}>
              {items.map((item) => (
                <option key={item._id} value={item.itemName}>
                  {item.itemName} (Available: {item.quantity} {item.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="pl-field">
            <label>Quantity Consumed</label>
            <input
              type="number"
              min="1"
              required
              value={deductAmount}
              onChange={(e) => setDeductAmount(Number(e.target.value))}
            />
          </div>

          <button type="submit" className="pl-btn pl-btn-primary" disabled={busy || items.length === 0}>
            Complete Test &amp; Deduct
          </button>
        </form>
      </div>

      {/* Standard Restock Request Card */}
      <div className="pl-deduct-panel pl-restock-panel">
        <div>
          <h3 style={{ margin: 0, fontSize: '16px' }}>Request Restock</h3>
          <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#64748b' }}>
            Enter the physical count left on the shelf to queue a new purchase order for manager review.
          </p>
        </div>

        <form onSubmit={handleRestockSubmit} className="pl-restock-form">
          <div className="pl-field">
            <label>Reagent / Chemical</label>
            <select value={restockItem} onChange={(e) => setRestockItem(e.target.value)}>
              {items.map((item) => (
                <option key={item._id} value={item.itemName}>
                  {item.itemName} ({item.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="pl-field">
            <label>Physical Stock Remaining</label>
            <input
              type="number"
              min="0"
              required
              placeholder="e.g. 10"
              value={restockPhysical}
              onChange={(e) => setRestockPhysical(e.target.value)}
            />
          </div>

          <div className="pl-field">
            <label>Quantity to Order</label>
            <input
              type="number"
              min="1"
              required
              value={restockQty}
              onChange={(e) => setRestockQty(e.target.value)}
            />
          </div>

          <button type="submit" className="pl-btn pl-btn-primary" disabled={busy || items.length === 0}>
            Submit Restock Request
          </button>
        </form>
      </div>
    </div>
  );
}