import { useState, useEffect } from 'react';
import axios from 'axios';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';

export default function Graphs() {
  const [selectedTest, setSelectedTest] = useState('Cholesterol');
  const [chartData, setChartData] = useState([]);
  const [newValue, setNewValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetchGraphData(selectedTest);
  }, [selectedTest]);

  const fetchGraphData = async (testType) => {
    try {
      const response = await axios.get(`http://localhost:1631/api/graphs/${testType}`);
      setChartData(response.data.data);
    } catch (error) {
      console.error("Error fetching graph data:", error);
    }
  };

  const handleTestChange = (e) => {
    setSelectedTest(e.target.value);
  };

  const handleAddNewResult = async (e) => {
    e.preventDefault();
    if (!newValue) return;
    setIsLoading(true);

    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    
    try {
      await axios.post('http://localhost:1631/api/graphs', {
        testType: selectedTest,
        value: Number(newValue),
        date: today
      });
      fetchGraphData(selectedTest);
      setNewValue('');
    } catch (error) {
      console.error("Error saving data:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSeedDB = async () => {
    try {
      await axios.post('http://localhost:1631/api/graphs/seed/demo');
      fetchGraphData(selectedTest);
      alert("Database Seeded!");
    } catch (error) {
      console.error("Error seeding:", error);
    }
  };

  const getReferenceRange = (test) => {
    if (test === 'Cholesterol') return 'Target: Under 200 mg/dL';
    if (test === 'Blood Sugar (Fasting)') return 'Target: 70 - 100 mg/dL';
    if (test === 'Hemoglobin') return 'Target: 13.2 - 16.6 grams/dL';
    return '';
  };

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <h2 style={styles.title}>Patient Analytics & Trends</h2>
        <p style={styles.subtitle}>Track patient vitals and test results over time.</p>
        <button onClick={handleSeedDB} style={{...styles.button, backgroundColor: '#10b981', marginTop: '10px'}}>
          Seed DB for Viva
        </button>
      </div>

      <div style={styles.card}>
        <div style={styles.controls}>
          <div>
            <label style={styles.label}>Select Medical Test:</label>
            <select style={styles.select} value={selectedTest} onChange={handleTestChange}>
              <option value="Cholesterol">Cholesterol Levels</option>
              <option value="Blood Sugar (Fasting)">Fasting Blood Sugar</option>
              <option value="Hemoglobin">Hemoglobin (Hb)</option>
            </select>
          </div>

          <form onSubmit={handleAddNewResult} style={styles.form}>
            <div>
              <label style={styles.label}>Log New Result:</label>
              <div style={styles.inputGroup}>
                <input
                  type="number"
                  step="any"
                  style={styles.input}
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="Enter value..."
                  required
                />
                <button type="submit" style={styles.button} disabled={isLoading}>
                  {isLoading ? 'Adding...' : 'Add to Chart'}
                </button>
              </div>
            </div>
          </form>
        </div>

        <div style={styles.chartHeader}>
          <h3 style={styles.chartTitle}>{selectedTest} Trend</h3>
          <span style={styles.badge}>{getReferenceRange(selectedTest)}</span>
        </div>

        <div style={styles.chartContainer}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" stroke="#64748b" tick={{ fill: '#64748b' }} />
              <YAxis stroke="#64748b" tick={{ fill: '#64748b' }} />
              <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }} />
              <Legend verticalAlign="top" height={36}/>
              <Line type="monotone" name={selectedTest} dataKey="value" stroke="#2563eb" strokeWidth={3} activeDot={{ r: 8 }} animationDuration={500} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: { padding: '20px', fontFamily: 'system-ui, sans-serif', color: '#1e293b' },
  header: { marginBottom: '24px' },
  title: { fontSize: '24px', margin: '0 0 4px 0', color: '#0f172a' },
  subtitle: { margin: 0, color: '#475569' },
  card: { background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' },
  controls: { display: 'flex', flexWrap: 'wrap', gap: '24px', justifyContent: 'space-between', marginBottom: '32px', paddingBottom: '24px', borderBottom: '1px solid #e2e8f0' },
  label: { display: 'block', fontSize: '13px', fontWeight: '600', marginBottom: '8px', color: '#334155' },
  select: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', width: '250px', fontSize: '14px', outline: 'none' },
  form: { display: 'flex', alignItems: 'flex-end' },
  inputGroup: { display: 'flex', gap: '8px' },
  input: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', width: '140px', fontSize: '14px', outline: 'none' },
  button: { padding: '8px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '500' },
  chartHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' },
  chartTitle: { margin: 0, fontSize: '18px' },
  badge: { background: '#f1f5f9', color: '#475569', padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: '500' },
  chartContainer: { width: '100%', height: '400px' }
};