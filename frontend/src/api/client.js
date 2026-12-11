import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:1631/api',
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