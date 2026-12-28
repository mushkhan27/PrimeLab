import axios from 'axios';

// Read deployed backend URL from Vercel env var (VITE_API_URL),
// or fall back to localhost during local development.
const rawEnvUrl = import.meta.env.VITE_API_URL || '';
let normalizedBase = rawEnvUrl.trim().replace(/\/+$/, '');

if (!normalizedBase) {
  normalizedBase = 'http://localhost:1631';
}

// Prevent accidental double "/api/api" if VITE_API_URL ends with "/api"
if (normalizedBase.endsWith('/api')) {
  normalizedBase = normalizedBase.slice(0, -4);
}

export const SERVER_URL = normalizedBase;
export const API_BASE_URL = `${SERVER_URL}/api`;

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Automatically attach JWT token from localStorage before each request
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('primelab_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

export default api;