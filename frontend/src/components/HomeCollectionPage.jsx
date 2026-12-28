import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import api, { SERVER_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import HomeCollectionMap from './HomeCollectionMap';
import './HomeCollection.css';

//const BASE_URL = 'http://localhost:1631';

const DEFAULT_TIME_SLOTS = [
    '07:00 AM - 09:00 AM',
    '09:00 AM - 11:00 AM',
    '11:00 AM - 01:00 PM',
    '03:00 PM - 05:00 PM',
    '05:00 PM - 07:00 PM'
];

export default function HomeCollectionPage() {
    const { user, token } = useAuth();
    const navigate = useNavigate();
    const isStaff = ['Technician', 'Manager', 'Owner'].includes(user?.role);

    const [bookings, setBookings] = useState([]);
    const [templates, setTemplates] = useState([]);
    const [doctors, setDoctors] = useState([]);
    const [collectors, setCollectors] = useState([]);
    const [config, setConfig] = useState({
        timeSlots: DEFAULT_TIME_SLOTS,
        serverRoutingConfigured: false,
        labOrigin: { address: 'PrimeLab Central Diagnostic Lab, Dhaka', lat: 23.7808875, lng: 90.407142 }
    });

    const [activeTab, setActiveTab] = useState(isStaff ? 'manage' : 'book');
    const [selectedBookingId, setSelectedBookingId] = useState('');

    // Search & filter (Staff)
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');

    // New booking form state
    const [bookingForm, setBookingForm] = useState({
        patientId: user?.badgeOrPatientId || '',
        patientName: user?.name || '',
        contactPhone: '',
        formattedAddress: '',
        area: '',
        landmark: '',
        lat: '',
        lng: '',
        placeId: '',
        preferredDate: new Date().toISOString().slice(0, 10),
        preferredTimeSlot: DEFAULT_TIME_SLOTS[0],
        doctorId: '',
        collectionInstructions: '',
        selectedTests: []
    });

    // Staff action state for the selected booking
    const [assignCollectorId, setAssignCollectorId] = useState('');
    const [assignDoctorId, setAssignDoctorId] = useState('');
    const [declineReason, setDeclineReason] = useState('');

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const fetchBookings = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (isStaff && search.trim()) params.set('q', search.trim());
            if (isStaff && statusFilter !== 'All') params.set('status', statusFilter);

            const res = await api.get(`/home-collection/bookings?${params.toString()}`);
            const list = res.data.data || [];
            setBookings(list);
            setSelectedBookingId((prev) =>
                prev && list.some((b) => b._id === prev) ? prev : list[0]?._id || ''
            );
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to load home collection bookings.');
        } finally {
            setLoading(false);
        }
    }, [isStaff, search, statusFilter]);

    useEffect(() => {
        let active = true;
        async function loadInitial() {
            try {
                const calls = [
                    api.get('/home-collection/config'),
                    api.get('/smart-forms/templates?activeOnly=true'),
                    api.get('/doctors').catch(() => ({ data: { data: { doctors: [] } } }))
                ];
                if (isStaff) {
                    calls.push(
                        api.get('/home-collection/collectors').catch(() => ({ data: { data: [] } }))
                    );
                }
                const [cfgRes, tplRes, docRes, colRes] = await Promise.all(calls);
                if (!active) return;

                if (cfgRes.data.data) setConfig(cfgRes.data.data);
                setTemplates(tplRes.data.data || []);
                setDoctors(docRes.data.data?.doctors || []);
                if (colRes?.data?.data) setCollectors(colRes.data.data);
            } catch {
                // Handled gracefully
            }
            if (active) {
                await fetchBookings();
            }
        }
        loadInitial();

        const socket = io(SERVER_URL, {
            auth: { token: token || localStorage.getItem('primelab_token') || '' }
        });
        socket.on('homeCollectionUpdated', () => {
            fetchBookings();
        });

        return () => {
            active = false;
            socket.disconnect();
        };
    }, [isStaff, token, fetchBookings]);

    const selectedBooking = useMemo(
        () => bookings.find((b) => b._id === selectedBookingId) || null,
        [bookings, selectedBookingId]
    );

    function handleSelectBooking(booking) {
        setSelectedBookingId(booking._id);
        setAssignCollectorId(booking.assignedCollectorId || '');
        setAssignDoctorId(booking.doctorId || '');
        setDeclineReason('');
    }

    const handleMapPick = useCallback((picked) => {
        setBookingForm((prev) => ({
            ...prev,
            formattedAddress: picked.formattedAddress || prev.formattedAddress,
            lat: picked.lat ?? prev.lat,
            lng: picked.lng ?? prev.lng,
            placeId: picked.placeId || prev.placeId
        }));
    }, []);

    function toggleTestSelection(testName) {
        setBookingForm((prev) => {
            const exists = prev.selectedTests.includes(testName);
            return {
                ...prev,
                selectedTests: exists
                    ? prev.selectedTests.filter((t) => t !== testName)
                    : [...prev.selectedTests, testName]
            };
        });
    }

    async function handleSubmitBooking(e) {
        e.preventDefault();
        setError('');
        setMessage('');

        if (bookingForm.selectedTests.length === 0) {
            setError('Please select at least one laboratory test.');
            return;
        }

        setBusy(true);
        try {
            const payload = {
                ...bookingForm,
                lat: bookingForm.lat === '' ? null : Number(bookingForm.lat),
                lng: bookingForm.lng === '' ? null : Number(bookingForm.lng),
                doctorId: bookingForm.doctorId || undefined
            };
            const res = await api.post('/home-collection/bookings', payload);
            setMessage(res.data.message);
            setBookingForm((prev) => ({
                ...prev,
                contactPhone: '',
                formattedAddress: '',
                area: '',
                landmark: '',
                lat: '',
                lng: '',
                placeId: '',
                collectionInstructions: '',
                selectedTests: []
            }));
            await fetchBookings();
            setActiveTab('manage');
            if (res.data.data?._id) {
                setSelectedBookingId(res.data.data._id);
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to submit booking.');
        } finally {
            setBusy(false);
        }
    }

    async function runBookingAction(fn, successFallback) {
        setError('');
        setMessage('');
        setBusy(true);
        try {
            const res = await fn();
            setMessage(res.data.message || successFallback);
            await fetchBookings();
        } catch (err) {
            setError(err.response?.data?.message || 'Action failed.');
        } finally {
            setBusy(false);
        }
    }

    async function handleOpenEnquiry(bookingId) {
        setError('');
        setBusy(true);
        try {
            await api.post(`/home-collection/bookings/${bookingId}/enquiry`);
            navigate('/connect');
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to open PrimeLab Connect enquiry.');
        } finally {
            setBusy(false);
        }
    }

    const kpis = useMemo(() => {
        const requested = bookings.filter((b) => b.status === 'Requested').length;
        const active = bookings.filter((b) =>
            ['Confirmed', 'Assigned', 'On the Way', 'Arrived'].includes(b.status)
        ).length;
        const collected = bookings.filter((b) => b.status === 'Collected').length;
        return { total: bookings.length, requested, active, collected };
    }, [bookings]);

    return (
        <div className="pl-page hc-page">
            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Home Blood Collection &amp; Dispatch</h1>
                    <p className="pl-page-subtitle">
                        {isStaff
                            ? 'Confirm patient requests, assign phlebotomists, plan driving routes, and register collected samples.'
                            : 'Schedule a laboratory phlebotomist visit to your home and track appointment progress.'}
                    </p>
                </div>
                <div className="pl-header-actions">
                    <button
                        type="button"
                        className={
                            activeTab === 'manage'
                                ? 'pl-btn pl-btn-primary'
                                : 'pl-btn pl-btn-secondary'
                        }
                        onClick={() => setActiveTab('manage')}
                    >
                        {isStaff
                            ? `Bookings Queue (${bookings.length})`
                            : `My Bookings (${bookings.length})`}
                    </button>
                    <button
                        type="button"
                        className={
                            activeTab === 'book'
                                ? 'pl-btn pl-btn-primary'
                                : 'pl-btn pl-btn-secondary'
                        }
                        onClick={() => setActiveTab('book')}
                    >
                        + Request Home Collection
                    </button>
                </div>
            </div>

            {error && <div className="pl-alert pl-alert-danger">{error}</div>}
            {message && <div className="hc-success-banner">{message}</div>}

            <div className="pl-kpi-grid">
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Total Bookings</span>
                    <div className="pl-kpi-value">{kpis.total}</div>
                    <span className="pl-kpi-meta">Home collection records</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Pending Confirmation</span>
                    <div className="pl-kpi-value pl-text-warning">{kpis.requested}</div>
                    <span className="pl-kpi-meta">Awaiting staff review</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Scheduled / In Transit</span>
                    <div className="pl-kpi-value pl-text-teal">{kpis.active}</div>
                    <span className="pl-kpi-meta">Confirmed through Arrived</span>
                </div>
                <div className="pl-kpi-card">
                    <span className="pl-kpi-label">Collected</span>
                    <div className="pl-kpi-value">{kpis.collected}</div>
                    <span className="pl-kpi-meta">Registered in Sample Tracker</span>
                </div>
            </div>

            {activeTab === 'book' && (
                <form className="pl-card hc-book-form" onSubmit={handleSubmitBooking}>
                    <h2>Request Home Blood Collection</h2>
                    <p className="hc-form-sub">
                        Bookings start in <strong>Requested</strong> status until confirmed and
                        assigned by PrimeLab staff.
                    </p>

                    <div className="hc-form-grid">
                        {isStaff && (
                            <>
                                <label>
                                    Patient ID *
                                    <input
                                        required
                                        placeholder="e.g. P-1940"
                                        value={bookingForm.patientId}
                                        onChange={(e) =>
                                            setBookingForm((p) => ({
                                                ...p,
                                                patientId: e.target.value
                                            }))
                                        }
                                    />
                                </label>
                                <label>
                                    Patient Name *
                                    <input
                                        required
                                        placeholder="e.g. Ayesha Rahman"
                                        value={bookingForm.patientName}
                                        onChange={(e) =>
                                            setBookingForm((p) => ({
                                                ...p,
                                                patientName: e.target.value
                                            }))
                                        }
                                    />
                                </label>
                            </>
                        )}

                        <label>
                            Contact Phone *
                            <input
                                required
                                type="tel"
                                placeholder="e.g. +8801711000000"
                                value={bookingForm.contactPhone}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, contactPhone: e.target.value }))
                                }
                            />
                        </label>

                        <label>
                            Referring Doctor (Optional)
                            <select
                                value={bookingForm.doctorId}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, doctorId: e.target.value }))
                                }
                            >
                                <option value="">Select Referring Doctor (or assign later)</option>
                                {doctors.map((doc) => (
                                    <option key={doc._id} value={doc._id}>
                                        {doc.doctorName} ({doc.specialty || 'General'})
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            Preferred Date *
                            <input
                                required
                                type="date"
                                value={bookingForm.preferredDate}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, preferredDate: e.target.value }))
                                }
                            />
                        </label>

                        <label>
                            Preferred Time Slot *
                            <select
                                value={bookingForm.preferredTimeSlot}
                                onChange={(e) =>
                                    setBookingForm((p) => ({
                                        ...p,
                                        preferredTimeSlot: e.target.value
                                    }))
                                }
                            >
                                {config.timeSlots.map((slot) => (
                                    <option key={slot} value={slot}>
                                        {slot}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="hc-span-2">
                            Street Address *
                            <input
                                required
                                placeholder="House, road, block, apartment, and city..."
                                value={bookingForm.formattedAddress}
                                onChange={(e) =>
                                    setBookingForm((p) => ({
                                        ...p,
                                        formattedAddress: e.target.value
                                    }))
                                }
                            />
                        </label>

                        <label>
                            Area / Neighborhood
                            <input
                                placeholder="e.g. Dhanmondi / Banani"
                                value={bookingForm.area}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, area: e.target.value }))
                                }
                            />
                        </label>

                        <label>
                            Landmark
                            <input
                                placeholder="e.g. Near LabAid Gate 2"
                                value={bookingForm.landmark}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, landmark: e.target.value }))
                                }
                            />
                        </label>

                        <label>
                            Latitude (Optional)
                            <input
                                type="number"
                                step="any"
                                placeholder="e.g. 23.7465"
                                value={bookingForm.lat}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, lat: e.target.value }))
                                }
                            />
                        </label>

                        <label>
                            Longitude (Optional)
                            <input
                                type="number"
                                step="any"
                                placeholder="e.g. 90.3760"
                                value={bookingForm.lng}
                                onChange={(e) =>
                                    setBookingForm((p) => ({ ...p, lng: e.target.value }))
                                }
                            />
                        </label>

                        <div className="hc-span-2">
                            <span className="hc-field-title">
                                Select Laboratory Tests * ({bookingForm.selectedTests.length}{' '}
                                selected)
                            </span>
                            {templates.length === 0 ? (
                                <p className="hc-empty-note">
                                    No active test templates found in MongoDB.
                                </p>
                            ) : (
                                <div className="hc-tests-grid">
                                    {templates.map((tpl) => {
                                        const name = tpl.testName || tpl.testType;
                                        const checked = bookingForm.selectedTests.includes(name);
                                        return (
                                            <button
                                                key={tpl.testCode}
                                                type="button"
                                                className={
                                                    checked ? 'hc-test-chip active' : 'hc-test-chip'
                                                }
                                                onClick={() => toggleTestSelection(name)}
                                            >
                                                <span>{name}</span>
                                                <small>{tpl.sampleType}</small>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="hc-span-2">
                            <span className="hc-field-title">Location Pin / Map Selection</span>
                            <HomeCollectionMap
                                editable
                                address={bookingForm.formattedAddress}
                                lat={bookingForm.lat === '' ? null : Number(bookingForm.lat)}
                                lng={bookingForm.lng === '' ? null : Number(bookingForm.lng)}
                                labOrigin={config.labOrigin}
                                onLocationSelect={handleMapPick}
                            />
                        </div>

                        <label className="hc-span-2">
                            Collection Instructions (Optional)
                            <textarea
                                rows="2"
                                maxLength={500}
                                placeholder="Gate code, floor number, fasting status, or special notes..."
                                value={bookingForm.collectionInstructions}
                                onChange={(e) =>
                                    setBookingForm((p) => ({
                                        ...p,
                                        collectionInstructions: e.target.value
                                    }))
                                }
                            />
                        </label>
                    </div>

                    <div className="hc-form-actions">
                        <button
                            type="submit"
                            className="pl-btn pl-btn-primary"
                            disabled={busy || templates.length === 0}
                        >
                            {busy ? 'Submitting...' : 'Submit Home Collection Request'}
                        </button>
                    </div>
                </form>
            )}

            {activeTab === 'manage' && (
                <div className="hc-split">
                    {/* Left: Bookings List */}
                    <div className="pl-card hc-list-panel">
                        {isStaff && (
                            <div className="hc-list-filters">
                                <input
                                    type="text"
                                    placeholder="Search code, patient, or address..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                >
                                    <option value="All">All Statuses</option>
                                    <option value="Requested">Requested</option>
                                    <option value="Confirmed">Confirmed</option>
                                    <option value="Assigned">Assigned</option>
                                    <option value="On the Way">On the Way</option>
                                    <option value="Arrived">Arrived</option>
                                    <option value="Collected">Collected</option>
                                    <option value="Cancelled">Cancelled</option>
                                    <option value="Declined">Declined</option>
                                </select>
                            </div>
                        )}

                        <div className="hc-booking-rows">
                            {loading ? (
                                <p className="hc-empty">Loading bookings...</p>
                            ) : bookings.length === 0 ? (
                                <p className="hc-empty">No home collection bookings found.</p>
                            ) : (
                                bookings.map((b) => (
                                    <button
                                        key={b._id}
                                        type="button"
                                        className={
                                            b._id === selectedBookingId
                                                ? 'hc-booking-row active'
                                                : 'hc-booking-row'
                                        }
                                        onClick={() => handleSelectBooking(b)}
                                    >
                                        <div className="hc-row-top">
                                            <span className="hc-code">{b.bookingCode}</span>
                                            <span
                                                className={`hc-status ${b.status
                                                    .toLowerCase()
                                                    .replace(/\s+/g, '-')}`}
                                            >
                                                {b.status}
                                            </span>
                                        </div>
                                        <div className="hc-row-name">
                                            {b.patientName} ({b.patientId})
                                        </div>
                                        <div className="hc-row-meta">
                                            {b.preferredDate} · {b.preferredTimeSlot}
                                        </div>
                                        <div className="hc-row-tests">
                                            {b.selectedTests.join(', ')}
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Right: Booking Detail, Dispatch, Maps & Sample Registration */}
                    <div className="pl-card hc-detail-panel">
                        {!selectedBooking ? (
                            <div className="hc-empty">
                                Select a home collection appointment to inspect details.
                            </div>
                        ) : (
                            <>
                                <div className="hc-detail-head">
                                    <div>
                                        <div className="hc-detail-badges">
                                            <span className="hc-code">
                                                {selectedBooking.bookingCode}
                                            </span>
                                            <span
                                                className={`hc-status ${selectedBooking.status
                                                    .toLowerCase()
                                                    .replace(/\s+/g, '-')}`}
                                            >
                                                {selectedBooking.status}
                                            </span>
                                        </div>
                                        <h2>
                                            {selectedBooking.patientName} (
                                            {selectedBooking.patientId})
                                        </h2>
                                        <p>
                                            {selectedBooking.preferredDate} ·{' '}
                                            {selectedBooking.preferredTimeSlot} · Phone:{' '}
                                            {selectedBooking.contactPhone}
                                        </p>
                                    </div>

                                    <div className="hc-detail-top-actions">
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-secondary"
                                            disabled={busy}
                                            onClick={() => handleOpenEnquiry(selectedBooking._id)}
                                        >
                                            Message in PrimeLab Connect
                                        </button>
                                        {['Requested', 'Confirmed', 'Assigned'].includes(
                                            selectedBooking.status
                                        ) && (
                                            <button
                                                type="button"
                                                className="hc-btn-danger"
                                                disabled={busy}
                                                onClick={() =>
                                                    runBookingAction(
                                                        () =>
                                                            api.put(
                                                                `/home-collection/bookings/${selectedBooking._id}/status`,
                                                                {
                                                                    status: 'Cancelled',
                                                                    reason: 'Cancelled by user'
                                                                }
                                                            ),
                                                        'Booking cancelled.'
                                                    )
                                                }
                                            >
                                                Cancel Booking
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="hc-info-boxes">
                                    <div className="hc-info-box">
                                        <span>Collection Address</span>
                                        <strong>
                                            {selectedBooking.address?.formattedAddress}
                                        </strong>
                                        {(selectedBooking.address?.area ||
                                            selectedBooking.address?.landmark) && (
                                            <small>
                                                {[
                                                    selectedBooking.address?.area,
                                                    selectedBooking.address?.landmark
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </small>
                                        )}
                                    </div>
                                    <div className="hc-info-box">
                                        <span>Requested Tests</span>
                                        <strong>{selectedBooking.selectedTests.join(', ')}</strong>
                                        {selectedBooking.collectionInstructions && (
                                            <small>
                                                Notes: {selectedBooking.collectionInstructions}
                                            </small>
                                        )}
                                    </div>
                                    <div className="hc-info-box">
                                        <span>Assigned Worker &amp; Doctor</span>
                                        <strong>
                                            {selectedBooking.assignedCollectorName ||
                                                'Unassigned'}
                                        </strong>
                                        <small>
                                            Doctor:{' '}
                                            {doctors.find(
                                                (d) => d._id === selectedBooking.doctorId
                                            )?.doctorName || 'Not assigned'}
                                        </small>
                                    </div>
                                </div>

                                {/* Staff Dispatch & Status Workflow */}
                                {isStaff &&
                                    !['Collected', 'Cancelled', 'Declined'].includes(
                                        selectedBooking.status
                                    ) && (
                                        <div className="hc-staff-controls">
                                            <h3>Staff Dispatch &amp; Collection Workflow</h3>

                                            <div className="hc-assign-row">
                                                <select
                                                    value={assignDoctorId}
                                                    onChange={(e) =>
                                                        setAssignDoctorId(e.target.value)
                                                    }
                                                >
                                                    <option value="">
                                                        Referring Doctor (Required before
                                                        Collected)
                                                    </option>
                                                    {doctors.map((doc) => (
                                                        <option key={doc._id} value={doc._id}>
                                                            {doc.doctorName}
                                                        </option>
                                                    ))}
                                                </select>

                                                <select
                                                    value={assignCollectorId}
                                                    onChange={(e) =>
                                                        setAssignCollectorId(e.target.value)
                                                    }
                                                >
                                                    <option value="">
                                                        Select Collection Worker
                                                    </option>
                                                    {collectors.map((c) => (
                                                        <option key={c._id} value={c._id}>
                                                            {c.name} ({c.role})
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div className="hc-workflow-btns">
                                                {selectedBooking.status === 'Requested' && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="pl-btn pl-btn-primary"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                runBookingAction(
                                                                    () =>
                                                                        api.put(
                                                                            `/home-collection/bookings/${selectedBooking._id}/confirm`,
                                                                            {
                                                                                doctorId:
                                                                                    assignDoctorId ||
                                                                                    undefined
                                                                            }
                                                                        ),
                                                                    'Booking confirmed.'
                                                                )
                                                            }
                                                        >
                                                            Confirm Appointment
                                                        </button>
                                                        <input
                                                            type="text"
                                                            className="hc-decline-input"
                                                            placeholder="Reason if declining..."
                                                            value={declineReason}
                                                            onChange={(e) =>
                                                                setDeclineReason(e.target.value)
                                                            }
                                                        />
                                                        <button
                                                            type="button"
                                                            className="hc-btn-danger"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                runBookingAction(
                                                                    () =>
                                                                        api.put(
                                                                            `/home-collection/bookings/${selectedBooking._id}/decline`,
                                                                            { reason: declineReason }
                                                                        ),
                                                                    'Booking declined.'
                                                                )
                                                            }
                                                        >
                                                            Decline
                                                        </button>
                                                    </>
                                                )}

                                                {(selectedBooking.status === 'Confirmed' ||
                                                    selectedBooking.status === 'Assigned') && (
                                                    <button
                                                        type="button"
                                                        className="pl-btn pl-btn-primary"
                                                        disabled={busy || !assignCollectorId}
                                                        onClick={() =>
                                                            runBookingAction(
                                                                () =>
                                                                    api.put(
                                                                        `/home-collection/bookings/${selectedBooking._id}/assign`,
                                                                        {
                                                                            collectorId:
                                                                                assignCollectorId,
                                                                            doctorId:
                                                                                assignDoctorId ||
                                                                                undefined
                                                                        }
                                                                    ),
                                                                'Collector assigned.'
                                                            )
                                                        }
                                                    >
                                                        {selectedBooking.status === 'Assigned'
                                                            ? 'Reassign Worker'
                                                            : 'Assign Worker'}
                                                    </button>
                                                )}

                                                {selectedBooking.status === 'Assigned' && (
                                                    <button
                                                        type="button"
                                                        className="pl-btn pl-btn-secondary"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            runBookingAction(
                                                                () =>
                                                                    api.put(
                                                                        `/home-collection/bookings/${selectedBooking._id}/status`,
                                                                        { status: 'On the Way' }
                                                                    ),
                                                                'Marked On the Way.'
                                                            )
                                                        }
                                                    >
                                                        Mark On the Way
                                                    </button>
                                                )}

                                                {selectedBooking.status === 'On the Way' && (
                                                    <button
                                                        type="button"
                                                        className="pl-btn pl-btn-secondary"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            runBookingAction(
                                                                () =>
                                                                    api.put(
                                                                        `/home-collection/bookings/${selectedBooking._id}/status`,
                                                                        { status: 'Arrived' }
                                                                    ),
                                                                'Marked Arrived.'
                                                            )
                                                        }
                                                    >
                                                        Mark Arrived
                                                    </button>
                                                )}

                                                {selectedBooking.status === 'Arrived' && (
                                                    <button
                                                        type="button"
                                                        className="pl-btn pl-btn-primary"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            runBookingAction(
                                                                () =>
                                                                    api.put(
                                                                        `/home-collection/bookings/${selectedBooking._id}/status`,
                                                                        {
                                                                            status: 'Collected',
                                                                            doctorId:
                                                                                assignDoctorId ||
                                                                                undefined
                                                                        }
                                                                    ),
                                                                'Collected & samples registered.'
                                                            )
                                                        }
                                                    >
                                                        Complete Collection &amp; Register Samples
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                {/* Registered Samples Section */}
                                {selectedBooking.linkedSamples?.length > 0 && (
                                    <div className="hc-samples-box">
                                        <h3>Registered Laboratory Samples</h3>
                                        <div className="hc-sample-chips">
                                            {selectedBooking.linkedSamples.map((s) => (
                                                <div className="hc-sample-chip" key={s.sampleId}>
                                                    <strong>{s.sampleId}</strong>
                                                    <span>{s.testType}</span>
                                                    {isStaff && (
                                                        <Link
                                                            to={`/smart-forms?sampleId=${encodeURIComponent(
                                                                s.sampleId
                                                            )}`}
                                                        >
                                                            Smart Form →
                                                        </Link>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                        <Link to="/samples" className="hc-tracker-link">
                                            Open Real-Time Sample Tracker →
                                        </Link>
                                    </div>
                                )}

                                {/* Map & Route Planning */}
                                <div className="hc-route-section">
                                    <div className="hc-route-head">
                                        <h3>Collection Location &amp; Route</h3>
                                        {isStaff && (
                                            <button
                                                type="button"
                                                className="pl-btn pl-btn-secondary"
                                                disabled={busy}
                                                onClick={() =>
                                                    runBookingAction(
                                                        () =>
                                                            api.post(
                                                                `/home-collection/bookings/${selectedBooking._id}/route`
                                                            ),
                                                        'Route checked.'
                                                    )
                                                }
                                            >
                                                Calculate Driving Route
                                            </button>
                                        )}
                                    </div>

                                    {selectedBooking.routeInfo?.available ? (
                                        <div className="hc-route-stats">
                                            <div>
                                                <span>Origin</span>
                                                <strong>
                                                    {selectedBooking.routeInfo.originAddress}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Estimated Distance</span>
                                                <strong>
                                                    {selectedBooking.routeInfo.distanceText}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Routing Estimate (Without Live Traffic)</span>
                                                <strong>
                                                    {selectedBooking.routeInfo.durationText}
                                                </strong>
                                            </div>
                                        </div>
                                    ) : (
                                        selectedBooking.routeInfo?.errorNote && (
                                            <div className="hc-route-note">
                                                {selectedBooking.routeInfo.errorNote}
                                            </div>
                                        )
                                    )}

                                    {selectedBooking.routeInfo?.available && (
                                        <TrafficPlanningEstimate
                                            routeInfo={selectedBooking.routeInfo}
                                        />
                                    )}

                                    <HomeCollectionMap
                                        address={selectedBooking.address?.formattedAddress}
                                        lat={selectedBooking.location?.lat}
                                        lng={selectedBooking.location?.lng}
                                        labOrigin={config.labOrigin}
                                        encodedPolyline={
                                            selectedBooking.routeInfo?.encodedPolyline || ''
                                        }
                                        externalDirectionsUrl={
                                            selectedBooking.externalDirectionsUrl || ''
                                        }
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function TrafficPlanningEstimate({ routeInfo }) {
    const [traffic, setTraffic] = useState('moderate');

    const speeds = {
        light: 40,
        moderate: 25,
        heavy: 15,
        severe: 10
    };

    const distance = Number(routeInfo.distanceMeters);
    const duration = Number(routeInfo.durationSeconds);

    if (distance <= 0 || duration <= 0 ||
        !Number.isFinite(distance) || !Number.isFinite(duration)) {
        return null;
    }

    const minutes = Math.ceil(Math.max(
        duration / 60,
        (distance / 1000) / speeds[traffic] * 60
    ));

    return (
        <div style={{
            padding: '14px',
            margin: '12px 0',
            border: '1px solid #d1d5db',
            borderRadius: '10px'
        }}>
            <strong>Traffic Planning Estimate</strong>

            <label style={{ display: 'block', margin: '10px 0' }}>
                Expected traffic condition
                <select
                    value={traffic}
                    onChange={(e) => setTraffic(e.target.value)}
                    style={{
                        display: 'block',
                        width: '100%',
                        padding: '8px',
                        marginTop: '5px'
                    }}
                >
                    <option value="light">Light Traffic</option>
                    <option value="moderate">Moderate Traffic</option>
                    <option value="heavy">Heavy Traffic</option>
                    <option value="severe">Severe Congestion</option>
                </select>
            </label>

            <div style={{
                fontSize: '26px',
                fontWeight: 'bold',
                color: '#0f766e'
            }}>
                {minutes} min
            </div>

            <small>
                Planning estimate based on an assumed average
                speed of {speeds[traffic]} km/h.
                Live traffic is not included.
                Actual travel time may vary.
            </small>
        </div>
    );
}
