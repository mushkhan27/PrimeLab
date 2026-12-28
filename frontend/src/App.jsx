import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthPage from './components/AuthPage';
import LayoutShell from './components/LayoutShell';
import DashboardHome from './components/DashboardHome';
import InventoryPage from './components/InventoryPage';
import PurchaseOrdersPage from './components/PurchaseOrdersPage';
import AnomalyAlertsPage from './components/AnomalyAlertsPage';
import ReportVerification from './components/ReportVerification';
import PublicVerifyPage from './components/PublicVerifyPage';
import SampleTracker from './components/SampleTracker';
import DoctorCommissions from './components/DoctorCommissions';
import Billing from './components/Billing';
import Revenue from './components/Revenue';
import Security from './components/Security';
import PayPage from './components/PayPage';
import PaymentResult from './components/PaymentResult';
import Graphs from './components/Graphs';
import SmartInputForm from './components/SmartInputForm';
import TestTemplateManager from './components/TestTemplateManager';
import PrimeLabConnect from './components/PrimeLabConnect';
import HomeCollectionPage from './components/HomeCollectionPage';
import SupplierDashboard from './components/SupplierDashboard';

const LAB_ROLES = ['Patient', 'Technician', 'Manager', 'Owner'];

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ padding: '48px', textAlign: 'center', color: '#475569' }}>
        Loading PrimeLab workspace...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    return <Navigate to={user.role === 'Supplier' ? '/supplier' : '/'} replace />;
  }
  return children;
}

function RoleRoute({ allowedRoles, children }) {
  const { user } = useAuth();
  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to={user?.role === 'Supplier' ? '/supplier' : '/'} replace />;
  }
  return children;
}

function HomeRoute() {
  const { user } = useAuth();
  if (user?.role === 'Supplier') {
    return <Navigate to="/supplier" replace />;
  }
  return <DashboardHome />;
}

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <AuthPage />
              </PublicOnlyRoute>
            }
          />

          {/* Public QR Code Scan Destination (Works without login) */}
          <Route path="/verify" element={<PublicVerifyPage />} />
          <Route path="/verify/:reportId" element={<PublicVerifyPage />} />

          {/* Public pages for online payment (patients on a phone are not logged in) */}
          <Route path="/pay/:token" element={<PayPage />} />
          <Route path="/payment-result" element={<PaymentResult />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <LayoutShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<HomeRoute />} />

            {/* Dedicated Supplier Portal Routes */}
            <Route
              path="supplier"
              element={
                <RoleRoute allowedRoles={['Supplier']}>
                  <SupplierDashboard mode="incoming" />
                </RoleRoute>
              }
            />
            <Route
              path="supplier/history"
              element={
                <RoleRoute allowedRoles={['Supplier']}>
                  <SupplierDashboard mode="history" />
                </RoleRoute>
              }
            />
            <Route
              path="supplier/profile"
              element={
                <RoleRoute allowedRoles={['Supplier']}>
                  <SupplierDashboard mode="profile" />
                </RoleRoute>
              }
            />

            {/* Lab / Patient Workspace Routes (Blocked for Suppliers) */}
            <Route path="inventory" element={<RoleRoute allowedRoles={LAB_ROLES}><InventoryPage /></RoleRoute>} />
            <Route path="purchase-orders" element={<RoleRoute allowedRoles={LAB_ROLES}><PurchaseOrdersPage /></RoleRoute>} />
            <Route path="anomalies" element={<RoleRoute allowedRoles={LAB_ROLES}><AnomalyAlertsPage /></RoleRoute>} />
            <Route path="reports" element={<RoleRoute allowedRoles={LAB_ROLES}><ReportVerification /></RoleRoute>} />
            <Route path="samples" element={<RoleRoute allowedRoles={LAB_ROLES}><SampleTracker /></RoleRoute>} />
            <Route path="smart-forms" element={<RoleRoute allowedRoles={LAB_ROLES}><SmartInputForm /></RoleRoute>} />
            <Route
              path="test-templates"
              element={
                <RoleRoute allowedRoles={['Manager', 'Owner']}>
                  <TestTemplateManager />
                </RoleRoute>
              }
            />
            <Route path="connect" element={<RoleRoute allowedRoles={LAB_ROLES}><PrimeLabConnect /></RoleRoute>} />
            <Route path="home-collection" element={<RoleRoute allowedRoles={LAB_ROLES}><HomeCollectionPage /></RoleRoute>} />
            <Route path="commission" element={<RoleRoute allowedRoles={LAB_ROLES}><DoctorCommissions /></RoleRoute>} />
            <Route path="billing" element={<RoleRoute allowedRoles={LAB_ROLES}><Billing /></RoleRoute>} />
            <Route path="revenue" element={<RoleRoute allowedRoles={LAB_ROLES}><Revenue /></RoleRoute>} />
            <Route path="security" element={<RoleRoute allowedRoles={LAB_ROLES}><Security /></RoleRoute>} />
            <Route path="graphs" element={<RoleRoute allowedRoles={LAB_ROLES}><Graphs /></RoleRoute>} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}