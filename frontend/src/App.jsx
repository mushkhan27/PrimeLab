import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthPage from './components/AuthPage';
import LayoutShell from './components/LayoutShell';
import DashboardHome from './components/DashboardHome';
import InventoryPage from './components/InventoryPage';
import PurchaseOrdersPage from './components/PurchaseOrdersPage';
import ReportVerification from './components/ReportVerification';
import PublicVerifyPage from './components/PublicVerifyPage';
import SampleTracker from './components/SampleTracker';
import DoctorCommissions from './components/DoctorCommissions';
import Billing from './components/Billing';
import Graphs from './components/Graphs';
import SmartInputForm from './components/SmartInputForm';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ padding: '48px', textAlign: 'center', color: '#475569' }}>
        Loading PrimeLab workspace...
function App() {
  return (
    <Router>
      <div style={{ padding: '30px', fontFamily: 'system-ui, sans-serif', maxWidth: '1000px', margin: '0 auto' }}>
        <h1 style={{ borderBottom: '2px solid #eee', paddingBottom: '10px' }}>PrimeLab Module 1 Evaluation</h1>
        
        <nav style={{ marginBottom: '30px', display: 'flex', gap: '20px', fontSize: '16px' }}>
          <Link to="/inventory" style={{ textDecoration: 'none', color: '#2563eb', fontWeight: 'bold' }}>Inventory (Mushroor)</Link>
          <Link to="/commission" style={{ textDecoration: 'none', color: '#6b7280' }}>Commissions (Argha)</Link>
          <Link to="/samples" style={{ textDecoration: 'none', color: '#6b7280' }}>Samples (Moumita)</Link>
          <Link to="/smart-forms" style={{ textDecoration: 'none', color: '#087b73', fontWeight: 'bold' }}>Smart Forms (Moumita)</Link>
          <Link to="/graphs" style={{ textDecoration: 'none', color: '#6b7280' }}>Graphs (Raisha)</Link>
        </nav>

        <Routes>
          <Route path="/inventory" element={<InventoryDeduction />} />
          <Route path="/commission" element={<DoctorCommissions />} />
          <Route path="/samples" element={<SampleTracker />} />
          <Route path="/smart-forms" element={<SmartInputForm />} />
          <Route path="/graphs" element={<Graphs/>} />
        </Routes>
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
            <Route path="reports" element={<ReportVerification />} />
            <Route path="samples" element={<SampleTracker />} />
            <Route path="commission" element={<DoctorCommissions />} />
            <Route path="billing" element={<Billing />} />
            <Route path="graphs" element={<Graphs />} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}