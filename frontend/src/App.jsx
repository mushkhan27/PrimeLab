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
  if (user) return <Navigate to="/" replace />;
  return children;
}

function RoleRoute({ allowedRoles, children }) {
  const { user } = useAuth();
  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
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
            <Route index element={<DashboardHome />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="purchase-orders" element={<PurchaseOrdersPage />} />
            <Route path="anomalies" element={<AnomalyAlertsPage />} />
            <Route path="reports" element={<ReportVerification />} />
            <Route path="samples" element={<SampleTracker />} />
            <Route path="smart-forms" element={<SmartInputForm />} />
            <Route
              path="test-templates"
              element={
                <RoleRoute allowedRoles={['Manager', 'Owner']}>
                  <TestTemplateManager />
                </RoleRoute>
              }
            />
            <Route path="connect" element={<PrimeLabConnect />} />
            <Route path="home-collection" element={<HomeCollectionPage />} />
            <Route path="commission" element={<DoctorCommissions />} />
            <Route path="billing" element={<Billing />} />
            <Route path="revenue" element={<Revenue />} />
            <Route path="security" element={<Security />} />
            <Route path="graphs" element={<Graphs />} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}