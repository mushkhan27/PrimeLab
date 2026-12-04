import { useState } from 'react';
import axios from 'axios';

export default function InventoryDeduction() {
  const [reagent, setReagent] = useState('Glucose reagent');
  const [amount, setAmount] = useState(1);
  const [status, setStatus] = useState('');

  // New function to trigger the seed route in your backend
  const handleSeed = async () => {
    try {
      await axios.post('http://localhost:1631/api/seed-inventory');
      setStatus('Success! Database seeded with initial 100 Glucose and 50 CBC.');
    } catch (error) {
      setStatus(`Seed Error: ${error.message}`);
    }
  };

  const handleDeduct = async (e) => {
    e.preventDefault();
    try {
      const response = await axios.post('http://localhost:1631/api/inventory/deduct', {
        itemName: reagent,
        amountUsed: amount
      });
      setStatus(`Success! Deduction recorded. Response: ${JSON.stringify(response.data)}`);
    } catch (error) {
      setStatus(`Error: ${error.response?.data?.error || error.message}`);
    }
  };

  return (
    <div style={{ padding: '20px', maxWidth: '400px', backgroundColor: '#f0f4f8', borderRadius: '8px', border: '1px solid #d1d5db' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ marginTop: 0, color: '#1f2937' }}>Inventory Auto-Deduction</h3>
        <button 
          onClick={handleSeed} 
          type="button"
          style={{ padding: '6px 12px', backgroundColor: '#10b981', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
        >
          Seed DB
        </button>
      </div>
      
      <form onSubmit={handleDeduct} style={{ display: 'flex', flexDirection: 'column', gap: '15px', marginTop: '15px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', fontWeight: 'bold', fontSize: '14px' }}>
          Select Chemical/Reagent:
          <select 
            value={reagent} 
            onChange={(e) => setReagent(e.target.value)} 
            style={{ padding: '8px', marginTop: '5px', borderRadius: '4px', border: '1px solid #ccc' }}
          >
            <option value="Glucose reagent">Glucose reagent</option>
            <option value="CBC diluent">CBC diluent</option>
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', fontWeight: 'bold', fontSize: '14px' }}>
          Amount Used:
          <input 
            type="number" 
            min="1" 
            value={amount} 
            onChange={(e) => setAmount(Number(e.target.value))} 
            style={{ padding: '8px', marginTop: '5px', borderRadius: '4px', border: '1px solid #ccc' }} 
          />
        </label>

        <button 
          type="submit" 
          style={{ padding: '10px', backgroundColor: '#2563eb', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
        >
          Complete Test & Deduct
        </button>
      </form>

      {status && (
        <div style={{ marginTop: '15px', padding: '10px', backgroundColor: status.includes('Error') ? '#fee2e2' : '#dcfce7', borderRadius: '4px', fontSize: '14px', wordWrap: 'break-word' }}>
          {status}
        </div>
      )}
    </div>
  );
}