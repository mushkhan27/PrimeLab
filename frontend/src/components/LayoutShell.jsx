import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function LayoutShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const isSupplier = user?.role === 'Supplier';

  let visibleNavItems = [];

  if (isSupplier) {
    visibleNavItems = [
      { to: '/supplier', label: 'Incoming Orders', exact: true, badge: 'Live' },
      { to: '/supplier/history', label: 'Order History', badge: null },
      { to: '/supplier/profile', label: 'Company Profile', badge: null }
    ];
  } else {
    const navItems = [
      { to: '/', label: 'Dashboard', exact: true, badge: null },
      { to: '/samples', label: 'Samples', badge: 'Live' },
      { to: '/smart-forms', label: 'Smart Forms', badge: 'M2' },
      { to: '/test-templates', label: 'Test Catalog', badge: 'Admin', roles: ['Manager', 'Owner'] },
      { to: '/connect', label: 'PrimeLab Connect', badge: 'M3', roles: ['Patient', 'Technician', 'Manager', 'Owner'] },
      { to: '/home-collection', label: 'Home Collection', badge: 'M3', roles: ['Patient', 'Technician', 'Manager', 'Owner'] },
      { to: '/inventory', label: 'Inventory', badge: 'M1' },
      { to: '/purchase-orders', label: 'Purchase Orders', badge: 'M2' },
      { to: '/reports', label: 'QR Reports', badge: 'M2' },
      { to: '/graphs', label: 'Health Trends', badge: null },
      { to: '/commission', label: 'Commissions', badge: null },
      { to: '/billing', label: 'Billing', badge: 'M2' }
    ];

    // Module 3: only managers and owners see the money pages
    if (user && (user.role === 'Manager' || user.role === 'Owner')) {
      navItems.push({ to: '/revenue', label: 'Revenue', badge: 'M3' });
      navItems.push({ to: '/security', label: 'Security', badge: 'M3' });
    }

    // Module 3: Owner-only audit alerts
    if (user?.role === 'Owner') {
      navItems.push({ to: '/anomalies', label: 'Audit Alerts', badge: 'M3' });
    }

    for (let i = 0; i < navItems.length; i++) {
      const item = navItems[i];
      if (!item.roles || (user?.role && item.roles.includes(user.role))) {
        visibleNavItems.push(item);
      }
    }
  }

  const roleColorMap = {
    Manager: 'pl-role-manager',
    Owner: 'pl-role-owner',
    Technician: 'pl-role-tech',
    Patient: 'pl-role-patient',
    Supplier: 'pl-role-supplier'
  };

  return (
    <div className="pl-shell">
      {/* Left Slate-Teal Sidebar */}
      <aside className="pl-sidebar">
        <div className="pl-sidebar-brand">
          <div className="pl-brand-mark">
            <span className="pl-brand-cross">+</span>
            <span>PrimeLab</span>
          </div>
          <p className="pl-brand-caption">
            {isSupplier ? 'Supplier Portal' : 'Diagnostic Operations'}
          </p>
        </div>

        <nav className="pl-nav">
          <div className="pl-nav-section">
            {isSupplier ? 'FULFILLMENT' : 'OPERATIONS'}
          </div>
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) => (isActive ? 'pl-nav-link active' : 'pl-nav-link')}
            >
              <span>{item.label}</span>
              {item.badge && <span className="pl-nav-tag">{item.badge}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="pl-sidebar-footer">
          <div className="pl-user-card">
            <div className="pl-user-avatar">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="pl-user-meta">
              <div className="pl-user-name">{user?.name || 'Staff Member'}</div>
              <div className="pl-user-email">
                {isSupplier && user?.companyName ? user.companyName : user?.email}
              </div>
            </div>
          </div>

          <button type="button" className="pl-logout-btn" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Workspace Canvas */}
      <div className="pl-workspace">
        <header className="pl-topbar">
          <div className="pl-topbar-left">
            <span className="pl-status-dot"></span>
            <span className="pl-topbar-text">
              {isSupplier
                ? `PrimeLab Supplier Portal${user?.companyName ? ` • ${user.companyName}` : ''}`
                : 'PrimeLab Central Diagnostic Lab • Dhaka'}
            </span>
          </div>

          <div className="pl-topbar-right">
            <span className={`pl-role-badge ${roleColorMap[user?.role] || ''}`}>
              Role: {user?.role || 'Guest'}
            </span>
            {user?.badgeOrPatientId && (
              <span className="pl-id-pill">{user.badgeOrPatientId}</span>
            )}
          </div>
        </header>

        <main className="pl-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}