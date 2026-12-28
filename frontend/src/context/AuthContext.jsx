import { createContext, useContext, useState, useEffect } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('primelab_token') || '');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function restoreSession() {
      const savedToken = localStorage.getItem('primelab_token');
      if (!savedToken) {
        setLoading(false);
        return;
      }

      try {
        const res = await api.get('/auth/me');
        if (res.data.success) {
          setUser(res.data.user);
          setToken(savedToken);
        } else {
          logout();
        }
      } catch {
        logout();
      } finally {
        setLoading(false);
      }
    }

    restoreSession();
  }, []);

  function saveAuth(newToken, newUser) {
    localStorage.setItem('primelab_token', newToken);
    setToken(newToken);
    setUser(newUser);
  }

  function updateUser(updatedUser) {
    setUser(updatedUser);
  }

  async function login(email, password) {
    const res = await api.post('/auth/login', { email, password });
    saveAuth(res.data.token, res.data.user);
    return res.data;
  }

  async function register(payload) {
    const res = await api.post('/auth/register', payload);
    saveAuth(res.data.token, res.data.user);
    return res.data;
  }

  // One-click demo login for testing roles & viva presentation
  async function loginAsDemo(role) {
    const emailMap = {
      Manager: 'manager@primelab.com',
      Technician: 'tech@primelab.com',
      Owner: 'owner@primelab.com',
      Patient: 'patient@primelab.com',
      Supplier: 'supplier@medichem.com'
    };

    const email = emailMap[role] || 'manager@primelab.com';

    try {
      const res = await api.post('/auth/login', { email, password: '123456' });
      saveAuth(res.data.token, res.data.user);
      return res.data;
    } catch {
      // Auto-seed demo accounts if they don't exist yet, then retry
      await api.post('/auth/seed-demo');
      const res = await api.post('/auth/login', { email, password: '123456' });
      saveAuth(res.data.token, res.data.user);
      return res.data;
    }
  }

  function logout() {
    localStorage.removeItem('primelab_token');
    setToken('');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, loginAsDemo, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}