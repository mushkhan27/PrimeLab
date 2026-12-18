import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function DashboardHome() {
  const { user } = useAuth();
  const [inventory, setInventory] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadOverview() {
      try {
        const [invRes, poRes] = await Promise.all([
          api.get('/inventory'),
          api.get('/inventory/purchase-orders')
        ]);
        setInventory(invRes.data.data || []);
        setOrders(poRes.data.data || []);
      } catch (err) {
        console.error('Overview load error:', err);
      } finally {
        setLoading(false);
      }
    }
    loadOverview();
  }, []);

  let lowStockCount = 0;
  let expiringCount = 0;
  for (let i = 0; i < inventory.length; i++) {
    if (inventory[i].status === 'Low stock') lowStockCount++;
    if (inventory[i].status === 'Expiring in 30 days' || inventory[i].status === 'Expired') expiringCount++;
  }

  let pendingPoCount = 0;
  for (let i = 0; i < orders.length; i++) {
    if (orders[i].status === 'Pending') pendingPoCount++;
  }

  const canVerifyRestock = user?.role === 'Manager' || user?.role === 'Owner';

  return (
    <div className="pl-page">
      <div className="pl-page-header">
        <div>
          <h1 className="pl-page-title">Operations Command Center</h1>
          <p className="pl-page-subtitle">
            Signed in as <strong>{user?.name}</strong> ({user?.role}).{' '}
            {canVerifyRestock
              ? 'You have full Manager clearance to verify Purchase Orders and update stock.'
              : 'Technician/Standard view active — Purchase Order restock verification requires Manager clearance.'}
          </p>
        </div>
        <div className="pl-header-actions">
          <Link to="/inventory" className="pl-btn pl-btn-secondary">
            Manage Inventory
          </Link>
          <Link to="/purchase-orders" className="pl-btn pl-btn-primary">
            Verify Purchase Orders ({pendingPoCount})
          </Link>
        </div>
      </div>

      {/* Live KPI Cards */}
      <div className="pl-kpi-grid">
        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Tracked Reagents</span>
          <div className="pl-kpi-value">{loading ? '—' : inventory.length}</div>
          <span className="pl-kpi-meta">Active laboratory chemicals</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Low Stock Alerts</span>
          <div className="pl-kpi-value pl-text-danger">{loading ? '—' : lowStockCount}</div>
          <span className="pl-kpi-meta">Below minimum threshold</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Expiring Soon</span>
          <div className="pl-kpi-value pl-text-warning">{loading ? '—' : expiringCount}</div>
          <span className="pl-kpi-meta">Within 30-day window</span>
        </div>

        <div className="pl-kpi-card">
          <span className="pl-kpi-label">Pending POs</span>
          <div className="pl-kpi-value pl-text-teal">{loading ? '—' : pendingPoCount}</div>
          <span className="pl-kpi-meta">Awaiting manager verification</span>
        </div>
      </div>

      {/* Quick Module Directory */}
      <div className="pl-module-grid">
        <Link to="/inventory" className="pl-module-card">
          <div className="pl-module-tag">Member 3 &bull; Module 1</div>
          <h3>Reagent Stock &amp; Auto-Deduction</h3>
          <p>Monitor low-stock reagents, deduct chemical usage per completed test, and draft supplier POs.</p>
        </Link>

        <Link to="/purchase-orders" className="pl-module-card">
          <div className="pl-module-tag">Member 3 &bull; Module 2</div>
          <h3>Closed-Loop Restock Verification</h3>
          <p>Manager-only intake verification checking received vs. ordered quantities, batch numbers, and expiry dates.</p>
        </Link>

        <Link to="/samples" className="pl-module-card">
          <div className="pl-module-tag">Member 2 &bull; Live Kanban</div>
          <h3>Real-Time Sample Tracker</h3>
          <p>Track specimen movement across Collected, Processing, and Completed stages over Socket.io.</p>
        </Link>

        <Link to="/smart-forms" className="pl-module-card">
          <div className="pl-module-tag">Member 2 &bull; Module 2</div>
          <h3>Smart Input Forms</h3>
          <p>Database-driven laboratory result entry templates with validation and version snapshots.</p>
        </Link>

        <Link to="/connect" className="pl-module-card">
          <div className="pl-module-tag">Member 2 &bull; Module 3</div>
          <h3>PrimeLab Connect</h3>
          <p>Real-time two-way patient and laboratory support messaging with unread tracking and quick replies.</p>
        </Link>

        <Link to="/home-collection" className="pl-module-card">
          <div className="pl-module-tag">Member 2 &bull; Module 3</div>
          <h3>Home Blood Collection &amp; Maps</h3>
          <p>Book home phlebotomy visits, plan Google Maps driving routes, and register collected samples.</p>
        </Link>

        {canVerifyRestock && (
          <Link to="/test-templates" className="pl-module-card">
            <div className="pl-module-tag">Member 2 &bull; Admin Catalog</div>
            <h3>Laboratory Test Catalog</h3>
            <p>Create and version database-driven Smart Input Form templates without editing source code.</p>
          </Link>
        )}

        <Link to="/graphs" className="pl-module-card">
          <div className="pl-module-tag">Member 1 &bull; Analytics</div>
          <h3>Patient Health Trend Graphs</h3>
          <p>Visualize longitudinal biomarker trends for Cholesterol, Fasting Blood Sugar, and Hemoglobin.</p>
        </Link>
      </div>
    </div>
  );
}