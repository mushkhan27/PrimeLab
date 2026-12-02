
import { useEffect, useState } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import './App.css';

const API = 'http://localhost:1631/api/samples';

const statuses = ['Collected', 'Processing', 'Completed'];

function App() {
    const [samples, setSamples] = useState([]);
    const [connected, setConnected] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;

        const fetchSamples = async () => {
            try {
                const response = await axios.get(API);

                if (active) {
                    // Display only our fictional demo records
                    setSamples(response.data.data.filter(
                        sample => sample.sampleId?.startsWith('MOUMITA-TEST-')
                    ));
                    setError('');
                }
            } catch {
                if (active) {
                    setError('Unable to load samples.');
                }
            }
        };

        const socket = io('http://localhost:1631');

        socket.on('connect', () => {
            setConnected(true);
            fetchSamples();
        });

        socket.on('disconnect', () => {
            setConnected(false);
        });

        socket.on('sampleCreated', fetchSamples);
        socket.on('sampleUpdated', fetchSamples);

        fetchSamples();

        return () => {
            active = false;
            socket.disconnect();
        };
    }, []);

    const updateStatus = async (sampleId, status) => {
        try {
            await axios.put(`${API}/${sampleId}/status`, {
                status
            });
            setError('');
        } catch {
            setError('Unable to update sample status.');
        }
    };

    return (
        <div className="app">

            <nav className="navbar">
                <h2>PrimeLab</h2>
                <span>Technician Dashboard</span>
            </nav>

            <main className="dashboard">

                <div className="heading">
                    <div>
                        <h1>Real-Time Sample Tracker</h1>
                        <p>Monitor laboratory sample progress.</p>
                    </div>

                    <span className={
                        connected ? 'live online' : 'live offline'
                    }>
                        {connected ? '● Live Connected' : '● Disconnected'}
                    </span>
                </div>

                {error && <p className="error">{error}</p>}

                <div className="summary">
                    <div className="summary-card">
                        <p>Total Samples</p>
                        <h2>{samples.length}</h2>
                    </div>

                    {statuses.map(status => (
                        <div className="summary-card" key={status}>
                            <p>{status}</p>
                            <h2>
                                {samples.filter(
                                    sample => sample.status === status
                                ).length}
                            </h2>
                        </div>
                    ))}
                </div>

                <div className="board">

                    {statuses.map(status => (
                        <div
                            className={`column ${status.toLowerCase()}`}
                            key={status}
                        >
                            <h3>
                                {status}
                                <span>
                                    {samples.filter(
                                        sample => sample.status === status
                                    ).length}
                                </span>
                            </h3>

                            {samples.filter(
                                sample => sample.status === status
                            ).map(sample => (
                                <div
                                    className="sample-card"
                                    key={sample._id}
                                >
                                    <h4>{sample.sampleId}</h4>

                                    <p>{sample.patientName}</p>
                                    <p>Test: {sample.testType}</p>

                                    {status === 'Collected' && (
                                        <button onClick={() =>
                                            updateStatus(
                                                sample.sampleId,
                                                'Processing'
                                            )
                                        }>
                                            Start Processing
                                        </button>
                                    )}

                                    {status === 'Processing' && (
                                        <button onClick={() =>
                                            updateStatus(
                                                sample.sampleId,
                                                'Completed'
                                            )
                                        }>
                                            Mark Completed
                                        </button>
                                    )}

                                    {status === 'Completed' && (
                                        <div className="completed-label">
                                            ✓ Completed
                                        </div>
                                    )}
                                </div>
                            ))}

                            {!samples.some(
                                sample => sample.status === status
                            ) && (
                                <p className="empty">No samples</p>
                            )}
                        </div>
                    ))}
                </div>
            </main>
        </div>
    );
}

export default App;
