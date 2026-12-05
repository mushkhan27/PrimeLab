import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import InventoryDeduction from './components/InventoryDeduction';
import SampleTracker from './components/SampleTracker';
import DoctorCommissions from './components/DoctorCommissions';
import Graphs from './components/Graphs';

function App() {
  return (
    <Router>
      <div style={{ padding: '30px', fontFamily: 'system-ui, sans-serif', maxWidth: '1000px', margin: '0 auto' }}>
        <h1 style={{ borderBottom: '2px solid #eee', paddingBottom: '10px' }}>PrimeLab Module 1 Evaluation</h1>
        
        <nav style={{ marginBottom: '30px', display: 'flex', gap: '20px', fontSize: '16px' }}>
          <Link to="/inventory" style={{ textDecoration: 'none', color: '#2563eb', fontWeight: 'bold' }}>Inventory (Mushroor)</Link>
          <Link to="/commission" style={{ textDecoration: 'none', color: '#6b7280' }}>Commissions (Argha)</Link>
          <Link to="/samples" style={{ textDecoration: 'none', color: '#6b7280' }}>Samples (Moumita)</Link>
          <Link to="/graphs" style={{ textDecoration: 'none', color: '#6b7280' }}>Graphs (Raisha)</Link>
        </nav>

        <Routes>
          <Route path="/inventory" element={<InventoryDeduction />} />
          <Route path="/commission" element={<DoctorCommissions />} />
          <Route path="/samples" element={<SampleTracker />} />
          <Route path="/graphs" element={<Graphs/>} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;