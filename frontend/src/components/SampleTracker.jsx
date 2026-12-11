import { Link } from 'react-router-dom';

import { useEffect, useState } from 'react';
import api from '../api/client';
import { io } from 'socket.io-client';
import './SampleTracker.css';

const BASE_URL = 'http://localhost:1631';
const API = '/samples';

const statuses = ['Collected', 'Processing', 'Completed'];

const testTypes = [
    'Blood Sugar',
    'CBC',
    'Lipid Profile',
    'HbA1c',
    'Dengue',
    'Thyroid Panel'
];

const initialForm = {
    sampleId: '',
    patientId: '',
    patientName: '',
    testType: 'CBC',
    doctorId: ''
};

function SampleTracker() {

    const [samples, setSamples] = useState([]);
    const [doctors, setDoctors] = useState([]);
    const [connected, setConnected] = useState(false);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');

    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(initialForm);

    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    // Load samples and connect Socket.io
    useEffect(() => {

        let active = true;

        const fetchSamples = async () => {
            try {
                const response = await api.get(API);

                if (active) {
                    setSamples(response.data.data);
                }
            } catch {
                if (active) {
                    setError('Unable to load samples.');
                }
            }
        };

        const fetchDoctors = async () => {
            try {
                const response = await api.get(
                    '/doctors'
                );

                if (active) {
                    setDoctors(response.data.data.doctors);
                }
            } catch {
                if (active) {
                    setError('Unable to load doctors.');
                }
            }
        };

        const socket = io(BASE_URL);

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
        fetchDoctors();

        return () => {
            active = false;
            socket.disconnect();
        };

    }, []);

    // Update form values
    const handleChange = (event) => {

        const { name, value } = event.target;

        setForm(previous => ({
            ...previous,
            [name]: value
        }));
    };

    // Create a new sample
    const createSample = async (event) => {

        event.preventDefault();

        setError('');
        setMessage('');

        if (!form.sampleId.trim() ||
            !form.patientId.trim() ||
            !form.patientName.trim() ||
            !form.doctorId) {

            setError('Please complete all required fields.');
            return;
        }

        setBusy(true);

        try {

            const sampleId = form.sampleId.trim();

            const response = await api.post(API, {
                ...form,
                sampleId: sampleId,
                patientId: form.patientId.trim(),
                patientName: form.patientName.trim()
            });

            const newSample = response.data.data;

            setSamples(previous => [
                ...previous.filter(
                    sample => sample.sampleId !== newSample.sampleId
                ),
                newSample
            ]);

            setMessage('Sample registered successfully.');
            setForm(initialForm);
            setShowForm(false);
            setSearch('');
            setStatusFilter('All');

        } catch (error) {

            setError(
                error.response?.data?.message ||
                'Unable to create sample.'
            );

        } finally {
            setBusy(false);
        }
    };

    // Update sample status
    const updateStatus = async (sampleId, status) => {

        setError('');
        setMessage('');
        setBusy(true);

        try {

            const response = await api.put(
                `${API}/${encodeURIComponent(sampleId)}/status`,
                { status }
            );

            const updatedSample = response.data.data;

            setSamples(previous =>
                previous.map(sample =>
                    sample.sampleId === sampleId
                        ? updatedSample
                        : sample
                )
            );

            setMessage(response.data.message);

        } catch (error) {

            const result = error.response?.data;

            if (result?.commissionLogged === false && result.data) {
                setSamples(previous =>
                    previous.map(sample =>
                        sample.sampleId === sampleId
                            ? result.data
                            : sample
                    )
                );
            }

            setError(
                result?.message ||
                'Unable to update sample status.'
            );

        } finally {
            setBusy(false);
        }
    };

    // Search and filter samples
    const filteredSamples = samples.filter(sample => {

        const keyword = search.trim().toLowerCase();

        const matchesSearch = [
            sample.sampleId,
            sample.patientId,
            sample.patientName
        ].some(value =>
            String(value || '').toLowerCase().includes(keyword)
        );

        const matchesStatus =
            statusFilter === 'All' ||
            sample.status === statusFilter;

        return matchesSearch && matchesStatus;
    });

    return (

        <section className="sample-tracker">

            <div className="st-heading">
                <div>
                    <h1>Real-Time Sample Tracker</h1>
                    <p>Monitor laboratory sample progress.</p>
                </div>

                <span className={
                    connected ? 'st-online' : 'st-offline'
                }>
                    {connected
                        ? '● Live Connected'
                        : '● Disconnected'}
                </span>
            </div>

            {error && (
                <p className="st-error">{error}</p>
            )}

            {message && (
                <p className="st-success">{message}</p>
            )}

            {/* Summary cards */}

            <div className="st-summary">

                <div className="st-summary-card">
                    <p>Total Samples</p>
                    <h2>{samples.length}</h2>
                </div>

                {statuses.map(status => (

                    <div className="st-summary-card" key={status}>
                        <p>{status}</p>
                        <h2>
                            {samples.filter(
                                sample => sample.status === status
                            ).length}
                        </h2>
                    </div>

                ))}

            </div>

            {/* Search and filter */}

            <div className="st-toolbar">

                <input
                    type="text"
                    placeholder="Search patient name or ID..."
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                />

                <select
                    value={statusFilter}
                    onChange={event =>
                        setStatusFilter(event.target.value)
                    }
                >
                    <option value="All">All Statuses</option>

                    {statuses.map(status => (
                        <option key={status} value={status}>
                            {status}
                        </option>
                    ))}

                </select>

                <button
                    className="st-primary"
                    onClick={() => setShowForm(!showForm)}
                >
                    {showForm ? 'Close Form' : '+ Add Sample'}
                </button>

            </div>

            {/* Sample registration form */}

            {showForm && (

                <form
                    className="st-form"
                    onSubmit={createSample}
                >

                    <h2>Register New Sample</h2>

                    <div className="st-form-grid">

                        <label>
                            Sample ID
                            <input
                                name="sampleId"
                                placeholder="Example: PL-1003"
                                value={form.sampleId}
                                onChange={handleChange}
                                required
                            />
                        </label>

                        <label>
                            Patient ID
                            <input
                                name="patientId"
                                placeholder="Example: PAT-1003"
                                value={form.patientId}
                                onChange={handleChange}
                                required
                            />
                        </label>

                        <label>
                            Patient Name
                            <input
                                name="patientName"
                                placeholder="Enter patient name"
                                value={form.patientName}
                                onChange={handleChange}
                                required
                            />
                        </label>

                        <label>
                            Test Type
                            <select
                                name="testType"
                                value={form.testType}
                                onChange={handleChange}
                                required
                            >
                                {testTypes.map(test => (
                                    <option key={test} value={test}>
                                        {test}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            Referring Doctor
                            <select
                                name="doctorId"
                                value={form.doctorId}
                                onChange={handleChange}
                                required
                            >
                                <option value="">
        {doctors.length ? 'Select Doctor' : 'No doctors available'}
    </option>

                                {doctors.map(doctor => (
                                    <option
                                        key={doctor._id}
                                        value={doctor._id}
                                    >
                                        {doctor.doctorName}
                                    </option>
                                ))}
                            </select>
                        </label>

                    </div>

                    <button
                        type="submit"
                        className="st-primary"
                        disabled={busy || doctors.length === 0}
                    >
                        {busy ? 'Saving...' : 'Create Sample'}
                    </button>

                </form>

            )}

            {/* Kanban Board */}

            <div className="st-board">

                {statuses.map(status => {

                    const columnSamples = filteredSamples.filter(
                        sample => sample.status === status
                    );

                    return (

                        <div
                            className={`st-column ${status.toLowerCase()}`}
                            key={status}
                        >

                            <h3>
                                {status}
                                <span>{columnSamples.length}</span>
                            </h3>

                            {columnSamples.map(sample => (

                                <div
                                    className="st-sample-card"
                                    key={sample._id}
                                >

                                    <h4>{sample.sampleId}</h4>

                                    <p>{sample.patientName}</p>

                                    <p>Patient ID: {sample.patientId}</p>

                                    <p>Test: {sample.testType}</p>

    <p>
        Doctor: {doctors.find(
            doctor => doctor._id === sample.doctorId
        )?.doctorName || 'Not available'}
    </p>

                                    {status === 'Collected' && (
                                        <button
                                            className="st-processing-btn"
                                            disabled={busy}
                                            onClick={() =>
                                                updateStatus(
                                                    sample.sampleId,
                                                    'Processing'
                                                )
                                            }
                                        >
                                            Start Processing
                                        </button>
                                    )}


                                    {status === 'Processing' && (
                                        <Link
                                            to={`/smart-forms?sampleId=${encodeURIComponent(sample.sampleId)}`}
                                            className="st-primary"
                                            style={{
                                                display: 'block',
                                                textAlign: 'center',
                                                textDecoration: 'none',
                                                marginBottom: '8px',
                                                padding: '10px'
                                            }}
                                        >
                                            Enter Laboratory Results →
                                        </Link>
                                    )}

                                    {status === 'Processing' && (
                                        <button
                                            className="st-complete-btn"
                                            disabled={busy}
                                            onClick={() =>
                                                updateStatus(
                                                    sample.sampleId,
                                                    'Completed'
                                                )
                                            }
                                        >
                                            Mark Completed
                                        </button>
                                    )}

                                    {status === 'Completed' && (
                                        <div className="st-completed-label">
                                            ✓ Completed
                                        </div>
                                    )}

                                </div>

                            ))}

                            {columnSamples.length === 0 && (
                                <p className="st-empty">No samples</p>
                            )}

                        </div>

                    );

                })}

            </div>

        </section>

    );

}

export default SampleTracker;
