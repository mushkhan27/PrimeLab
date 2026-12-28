import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const ROLES = [
  { id: 'Manager', label: 'Lab Manager', desc: 'Full inventory & PO receipt approval' },
  { id: 'Technician', label: 'Lab Technician', desc: 'Sample tracking & reagent usage' },
  { id: 'Owner', label: 'Center Owner', desc: 'Revenue, commissions & audit alerts' },
  { id: 'Patient', label: 'Patient Portal', desc: 'Sample status & health trend graphs' },
  { id: 'Supplier', label: 'Supplier Portal', desc: 'Confirm, dispatch & track purchase orders' }
];

export default function AuthPage() {
  const { login, register, loginAsDemo } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('Manager');
  const [badgeOrPatientId, setBadgeOrPatientId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function goToWorkspace(loggedInUser) {
    if (loggedInUser && loggedInUser.role === 'Supplier') {
      navigate('/supplier');
    } else {
      navigate('/');
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);

    try {
      let data;
      if (mode === 'login') {
        data = await login(email, password);
      } else {
        const payload = { name, email, password, role, badgeOrPatientId };
        if (role === 'Supplier') {
          payload.companyName = companyName;
          payload.contactPhone = contactPhone;
          payload.companyAddress = companyAddress;
        }
        data = await register(payload);
      }
      goToWorkspace(data.user);
    } catch (err) {
      setError(err.response?.data?.message || 'Authentication failed. Check that backend is running on port 1631.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickDemo(selectedRole) {
    setError('');
    setBusy(true);
    try {
      const data = await loginAsDemo(selectedRole);
      goToWorkspace(data.user);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to sign in with demo account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pl-auth-wrapper">
      {/* Left Clinical Brand Panel */}
      <div className="pl-auth-brand">
        <div className="pl-auth-brand-top">
          <div className="pl-brand-mark">
            <span className="pl-brand-cross">+</span>
            <span>PrimeLab</span>
          </div>
          <span className="pl-env-pill">Diagnostic Operations v2.0</span>
        </div>

        <div className="pl-auth-hero">
          <h1>Precision diagnostics, closed-loop inventory security.</h1>
          <p>
            Track sample lifecycles in real time, automate chemical reagent deductions, and verify supplier purchase
            orders with role-enforced audit controls.
          </p>

          <div className="pl-auth-highlights">
            <div className="pl-highlight-item">
              <strong>Role-Enforced Restocks</strong>
              <span>Only verified Lab Managers can approve incoming Purchase Orders.</span>
            </div>
            <div className="pl-highlight-item">
              <strong>Live Reagent Telemetry</strong>
              <span>Automated chemical deduction tied directly to completed lab tests.</span>
            </div>
          </div>
        </div>

        <div className="pl-auth-footer-note">
          PrimeLab Clinical Platform &bull; Group 09 (CSE471)
        </div>
      </div>

      {/* Right Interactive Auth Form Panel */}
      <div className="pl-auth-main">
        <div className="pl-auth-card">
          <div className="pl-auth-tabs">
            <button
              type="button"
              className={mode === 'login' ? 'pl-auth-tab active' : 'pl-auth-tab'}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'pl-auth-tab active' : 'pl-auth-tab'}
              onClick={() => { setMode('register'); setError(''); }}
            >
              Create Account
            </button>
          </div>

          <div className="pl-auth-heading">
            <h2>{mode === 'login' ? 'Welcome back' : 'Register account'}</h2>
            <p>
              {mode === 'login'
                ? 'Sign in with your PrimeLab credentials or use a quick role preset below.'
                : 'Choose your operational role to configure workspace permissions.'}
            </p>
          </div>

          {error && <div className="pl-alert pl-alert-danger">{error}</div>}

          <form onSubmit={handleSubmit} className="pl-auth-form">
            {mode === 'register' && (
              <>
                <div className="pl-field">
                  <label>{role === 'Supplier' ? 'Representative Full Name' : 'Full Name'}</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Mushroor Khan"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="pl-field-row">
                  <div className="pl-field">
                    <label>Operational Role</label>
                    <select value={role} onChange={(e) => setRole(e.target.value)}>
                      {ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="pl-field">
                    <label>{role === 'Supplier' ? 'Supplier ID' : 'Staff / Patient ID'}</label>
                    <input
                      type="text"
                      placeholder={role === 'Supplier' ? 'e.g., SUP-003' : 'e.g., MGR-1631'}
                      value={badgeOrPatientId}
                      onChange={(e) => setBadgeOrPatientId(e.target.value)}
                    />
                  </div>
                </div>

                {role === 'Supplier' && (
                  <>
                    <div className="pl-field">
                      <label>Company Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., MediChem Supplies Ltd"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                      />
                    </div>

                    <div className="pl-field-row">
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
                          placeholder="Dhaka, Bangladesh"
                          value={companyAddress}
                          onChange={(e) => setCompanyAddress(e.target.value)}
                        />
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            <div className="pl-field">
              <label>Email Address</label>
              <input
                type="email"
                required
                placeholder="manager@primelab.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="pl-field">
              <label>Password</label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" className="pl-btn pl-btn-primary pl-btn-full" disabled={busy}>
              {busy ? 'Authenticating...' : mode === 'login' ? 'Sign In to Workspace' : 'Create Account'}
            </button>
          </form>

          {/* 1-Click Demo Role Access for Testing & Viva */}
          <div className="pl-demo-box">
            <div className="pl-demo-title">Quick Demo Access (1-Click Role Login)</div>
            <div className="pl-demo-grid">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="pl-demo-chip"
                  style={r.id === 'Supplier' ? { gridColumn: '1 / -1' } : undefined}
                  disabled={busy}
                  onClick={() => handleQuickDemo(r.id)}
                  title={r.desc}
                >
                  <span className="pl-demo-role">{r.id}</span>
                  <span className="pl-demo-sub">{r.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}