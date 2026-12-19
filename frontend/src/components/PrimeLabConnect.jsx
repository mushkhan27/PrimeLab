import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import './PrimeLabConnect.css';

const BASE_URL = 'http://localhost:1631';

const CATEGORIES = [
    'Test Preparation',
    'Sample Collection',
    'Home Blood Collection',
    'Appointment Enquiry',
    'Laboratory Services',
    'General Support'
];

function makeClientMessageId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatTime(value) {
    if (!value) return '';
    return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatShortDate(value) {
    if (!value) return '';
    return new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function PrimeLabConnect() {
    const { user, token } = useAuth();
    const isStaff = ['Technician', 'Manager', 'Owner'].includes(user?.role);

    const [conversations, setConversations] = useState([]);
    const [summary, setSummary] = useState(null);
    const [quickReplies, setQuickReplies] = useState([]);
    const [selectedConvId, setSelectedConvId] = useState('');
    const [messages, setMessages] = useState([]);
    const [typingNotice, setTypingNotice] = useState('');

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [categoryFilter, setCategoryFilter] = useState('All');
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [unassignedOnly, setUnassignedOnly] = useState(false);

    const [showNewForm, setShowNewForm] = useState(
        () => new URLSearchParams(window.location.search).get('new') === '1'
    );
    const [newEnquiry, setNewEnquiry] = useState(() => {
        const params = new URLSearchParams(window.location.search);
        const cat = params.get('category');
        const bookingCode = params.get('bookingCode') || '';
        const bookingId = params.get('bookingId') || '';
        return {
            category: CATEGORIES.includes(cat) ? cat : 'Test Preparation',
            subject: bookingCode ? `Home Collection Enquiry (${bookingCode})` : '',
            initialMessage: '',
            linkedBookingCode: bookingCode,
            linkedBookingId: bookingId
        };
    });

    const [draftText, setDraftText] = useState('');
    const [connected, setConnected] = useState(false);
    const [loadingList, setLoadingList] = useState(true);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const socketRef = useRef(null);
    const selectedConvRef = useRef('');
    const messagesEndRef = useRef(null);
    const typingTimerRef = useRef(null);

    useEffect(() => {
        selectedConvRef.current = selectedConvId;
    }, [selectedConvId]);

    const fetchConversations = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (search.trim()) params.set('q', search.trim());
            if (statusFilter !== 'All') params.set('status', statusFilter);
            if (categoryFilter !== 'All') params.set('category', categoryFilter);
            if (isStaff && unreadOnly) params.set('unreadOnly', 'true');
            if (isStaff && unassignedOnly) params.set('unassignedOnly', 'true');

            const res = await api.get(`/connect/conversations?${params.toString()}`);
            setConversations(res.data.data?.conversations || []);
            setSummary(res.data.data?.summary || null);
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to load conversations.');
        } finally {
            setLoadingList(false);
        }
    }, [search, statusFilter, categoryFilter, unreadOnly, unassignedOnly, isStaff]);

    const loadConversationMessages = useCallback(async (convId) => {
        if (!convId) return;
        setLoadingMsgs(true);
        try {
            const res = await api.get(`/connect/conversations/${convId}/messages?limit=60`);
            setMessages(res.data.data?.messages || []);
            await api.put(`/connect/conversations/${convId}/read`).catch(() => null);
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to load conversation messages.');
        } finally {
            setLoadingMsgs(false);
        }
    }, []);

    useEffect(() => {
        let active = true;
        Promise.resolve().then(() => {
            if (active) fetchConversations();
        });
        return () => {
            active = false;
        };
    }, [fetchConversations]);

    useEffect(() => {
        if (!isStaff) return;
        api.get('/connect/quick-replies')
            .then((res) => setQuickReplies(res.data.data || []))
            .catch(() => null);
    }, [isStaff]);

    // Authenticated Socket.io connection + private room listeners
    useEffect(() => {
        const socket = io(BASE_URL, {
            auth: { token: token || localStorage.getItem('primelab_token') || '' }
        });
        socketRef.current = socket;

        socket.on('connect', () => {
            setConnected(true);
            fetchConversations();
            if (selectedConvRef.current) {
                socket.emit('chat:join', { conversationId: selectedConvRef.current });
                loadConversationMessages(selectedConvRef.current);
            }
        });

        socket.on('disconnect', () => {
            setConnected(false);
        });

        socket.on('chat:message', (payload) => {
            if (!payload?.message) return;
            if (String(payload.conversationId) === String(selectedConvRef.current)) {
                setMessages((prev) => {
                    if (prev.some((m) => String(m._id) === String(payload.message._id))) {
                        return prev;
                    }
                    return [...prev, payload.message];
                });
                socket.emit('chat:markRead', { conversationId: payload.conversationId });
            }
            fetchConversations();
        });

        socket.on('chat:conversationCreated', () => {
            fetchConversations();
        });

        socket.on('chat:conversationUpdated', (payload) => {
            if (payload?.conversation) {
                setConversations((prev) => {
                    const exists = prev.some((c) => c._id === payload.conversation._id);
                    if (!exists) return [payload.conversation, ...prev];
                    return prev.map((c) =>
                        c._id === payload.conversation._id ? payload.conversation : c
                    );
                });
            }
            fetchConversations();
        });

        socket.on('chat:statusUpdated', () => {
            fetchConversations();
        });

        socket.on('chat:read', (payload) => {
            if (String(payload?.conversationId) === String(selectedConvRef.current)) {
                setMessages((prev) =>
                    prev.map((m) =>
                        payload.readerRole === 'Patient'
                            ? { ...m, readByPatient: true }
                            : { ...m, readByStaff: true }
                    )
                );
            }
        });

        socket.on('chat:typing', (payload) => {
            if (String(payload?.conversationId) !== String(selectedConvRef.current)) return;
            if (payload.isTyping) {
                setTypingNotice(`${payload.senderName} (${payload.senderRole}) is typing...`);
            } else {
                setTypingNotice('');
            }
        });

        return () => {
            socket.disconnect();
            socketRef.current = null;
        };
    }, [token, fetchConversations, loadConversationMessages]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const activeConversation = useMemo(
        () => conversations.find((c) => c._id === selectedConvId) || null,
        [conversations, selectedConvId]
    );

    async function handleSelectConversation(convId) {
        if (selectedConvRef.current && socketRef.current) {
            socketRef.current.emit('chat:leave', { conversationId: selectedConvRef.current });
        }
        setSelectedConvId(convId);
        setTypingNotice('');
        setError('');
        if (socketRef.current?.connected) {
            socketRef.current.emit('chat:join', { conversationId: convId });
        }
        await loadConversationMessages(convId);
        fetchConversations();
    }

    async function handleCreateConversation(e) {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            const res = await api.post('/connect/conversations', newEnquiry);
            const created = res.data.data?.conversation;
            setShowNewForm(false);
            setNewEnquiry({
                category: 'Test Preparation',
                subject: '',
                initialMessage: '',
                linkedBookingCode: '',
                linkedBookingId: ''
            });
            await fetchConversations();
            if (created?._id) {
                await handleSelectConversation(created._id);
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to start conversation.');
        } finally {
            setBusy(false);
        }
    }

    async function handleSendMessage(e) {
        e.preventDefault();
        const text = draftText.trim();
        if (!text || !selectedConvId) return;

        setError('');
        const clientMessageId = makeClientMessageId();
        setDraftText('');

        if (socketRef.current?.connected) {
            socketRef.current.emit('chat:typing', {
                conversationId: selectedConvId,
                isTyping: false
            });
            socketRef.current.emit(
                'chat:send',
                { conversationId: selectedConvId, content: text, clientMessageId },
                (ack) => {
                    if (!ack?.ok) {
                        setError(ack?.message || 'Message failed to send.');
                    }
                }
            );
        } else {
            try {
                const res = await api.post(`/connect/conversations/${selectedConvId}/messages`, {
                    content: text,
                    clientMessageId
                });
                const savedMsg = res.data.data?.message;
                if (savedMsg) {
                    setMessages((prev) =>
                        prev.some((m) => m._id === savedMsg._id) ? prev : [...prev, savedMsg]
                    );
                }
                fetchConversations();
            } catch (err) {
                setError(err.response?.data?.message || 'Unable to send message.');
            }
        }
    }

    function handleComposerChange(value) {
        setDraftText(value);
        if (!socketRef.current?.connected || !selectedConvId) return;
        socketRef.current.emit('chat:typing', {
            conversationId: selectedConvId,
            isTyping: Boolean(value.trim())
        });
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => {
            socketRef.current?.emit('chat:typing', {
                conversationId: selectedConvId,
                isTyping: false
            });
        }, 1500);
    }

    async function handleAssignToMe() {
        if (!selectedConvId) return;
        try {
            await api.put(`/connect/conversations/${selectedConvId}/assign`);
            await fetchConversations();
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to claim conversation.');
        }
    }

    async function handleStatusChange(nextStatus) {
        if (!selectedConvId) return;
        try {
            await api.put(`/connect/conversations/${selectedConvId}/status`, {
                status: nextStatus
            });
            await fetchConversations();
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to update conversation status.');
        }
    }

    return (
        <div className="pl-page plc-page">
            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">PrimeLab Connect</h1>
                    <p className="pl-page-subtitle">
                        Real-time two-way patient and diagnostic laboratory communication hub.
                    </p>
                </div>
                <div className="pl-header-actions">
                    <span className={connected ? 'plc-conn online' : 'plc-conn offline'}>
                        {connected ? '● Live Socket Connected' : '● Reconnecting'}
                    </span>
                    <button
                        type="button"
                        className="pl-btn pl-btn-primary"
                        onClick={() => setShowNewForm(!showNewForm)}
                    >
                        {showNewForm ? 'Close New Enquiry' : '+ New Enquiry'}
                    </button>
                </div>
            </div>

            <div className="plc-disclaimer">
                <strong>Service Notice:</strong> PrimeLab Connect supports appointment, test
                preparation, sample collection, and laboratory service enquiries only. It does not
                provide emergency medical care or automated clinical diagnosis.
            </div>

            {error && <div className="pl-alert pl-alert-danger">{error}</div>}

            {isStaff && summary && (
                <div className="pl-kpi-grid">
                    <div className="pl-kpi-card">
                        <span className="pl-kpi-label">Open Enquiries</span>
                        <div className="pl-kpi-value pl-text-teal">{summary.openCount}</div>
                        <span className="pl-kpi-meta">Open or In Progress</span>
                    </div>
                    <div className="pl-kpi-card">
                        <span className="pl-kpi-label">Unread Enquiries</span>
                        <div className="pl-kpi-value pl-text-danger">{summary.unreadCount}</div>
                        <span className="pl-kpi-meta">Awaiting staff reply</span>
                    </div>
                    <div className="pl-kpi-card">
                        <span className="pl-kpi-label">Unassigned</span>
                        <div className="pl-kpi-value pl-text-warning">{summary.unassignedCount}</div>
                        <span className="pl-kpi-meta">Needs staff claim</span>
                    </div>
                    <div className="pl-kpi-card">
                        <span className="pl-kpi-label">Resolved</span>
                        <div className="pl-kpi-value">{summary.resolvedCount}</div>
                        <span className="pl-kpi-meta">Completed enquiries</span>
                    </div>
                </div>
            )}

            {showNewForm && (
                <form className="pl-card plc-new-form" onSubmit={handleCreateConversation}>
                    <h3>Start a New Laboratory Enquiry</h3>
                    <div className="plc-new-grid">
                        <label>
                            Enquiry Category *
                            <select
                                value={newEnquiry.category}
                                onChange={(e) =>
                                    setNewEnquiry((p) => ({ ...p, category: e.target.value }))
                                }
                            >
                                {CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                        {cat}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Subject *
                            <input
                                required
                                maxLength={160}
                                placeholder="e.g. Fasting rules before Blood Sugar test"
                                value={newEnquiry.subject}
                                onChange={(e) =>
                                    setNewEnquiry((p) => ({ ...p, subject: e.target.value }))
                                }
                            />
                        </label>
                        <label className="plc-span-2">
                            Message *
                            <textarea
                                required
                                rows="3"
                                maxLength={2000}
                                placeholder="Write your question for PrimeLab staff..."
                                value={newEnquiry.initialMessage}
                                onChange={(e) =>
                                    setNewEnquiry((p) => ({ ...p, initialMessage: e.target.value }))
                                }
                            />
                        </label>
                    </div>
                    {newEnquiry.category === 'Home Blood Collection' && (
                        <div className="plc-home-callout">
                            Need to schedule a phlebotomist visit?{' '}
                            <Link to="/home-collection">Go to Home Blood Collection →</Link>
                        </div>
                    )}
                    <div className="plc-new-actions">
                        <button type="submit" className="pl-btn pl-btn-primary" disabled={busy}>
                            {busy ? 'Starting...' : 'Send Enquiry'}
                        </button>
                    </div>
                </form>
            )}

            <div className="plc-workspace">
                {/* Left Panel: Searchable Conversation List */}
                <aside className="pl-card plc-sidebar-list">
                    <div className="plc-filters">
                        <input
                            type="text"
                            placeholder="Search subject, ID, or patient..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <div className="plc-filter-row">
                            <select
                                value={categoryFilter}
                                onChange={(e) => setCategoryFilter(e.target.value)}
                            >
                                <option value="All">All Categories</option>
                                {CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                        {cat}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                            >
                                <option value="All">All Statuses</option>
                                <option value="Open">Open</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Resolved">Resolved</option>
                            </select>
                        </div>
                        {isStaff && (
                            <div className="plc-staff-checks">
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={unreadOnly}
                                        onChange={(e) => setUnreadOnly(e.target.checked)}
                                    />
                                    Unread only
                                </label>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={unassignedOnly}
                                        onChange={(e) => setUnassignedOnly(e.target.checked)}
                                    />
                                    Unassigned only
                                </label>
                            </div>
                        )}
                    </div>

                    <div className="plc-conv-items">
                        {loadingList ? (
                            <p className="plc-empty">Loading conversations...</p>
                        ) : conversations.length === 0 ? (
                            <p className="plc-empty">
                                No enquiries found. Click <strong>+ New Enquiry</strong> to start.
                            </p>
                        ) : (
                            conversations.map((conv) => {
                                const unread = isStaff ? conv.unreadByStaff : conv.unreadByPatient;
                                const isSelected = conv._id === selectedConvId;
                                return (
                                    <button
                                        key={conv._id}
                                        type="button"
                                        className={
                                            isSelected ? 'plc-conv-item active' : 'plc-conv-item'
                                        }
                                        onClick={() => handleSelectConversation(conv._id)}
                                    >
                                        <div className="plc-conv-top">
                                            <span className="plc-conv-code">
                                                {conv.conversationCode}
                                            </span>
                                            <span className="plc-conv-date">
                                                {formatShortDate(conv.lastMessageAt)}
                                            </span>
                                        </div>
                                        <div className="plc-conv-subject">{conv.subject}</div>
                                        <div className="plc-conv-meta">
                                            <span>{conv.category}</span>
                                            <span
                                                className={`plc-status ${conv.status
                                                    .toLowerCase()
                                                    .replace(/\s+/g, '-')}`}
                                            >
                                                {conv.status}
                                            </span>
                                        </div>
                                        {isStaff && (
                                            <div className="plc-conv-patient">
                                                {conv.patientName}
                                                {conv.patientId ? ` (${conv.patientId})` : ''}
                                            </div>
                                        )}
                                        <div className="plc-conv-bottom">
                                            <span className="plc-preview">
                                                {conv.lastMessagePreview}
                                            </span>
                                            {unread > 0 && (
                                                <span className="plc-unread-badge">{unread}</span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </aside>

                {/* Main Panel: Active Conversation Thread */}
                <section className="pl-card plc-thread-panel">
                    {!activeConversation ? (
                        <div className="plc-empty-thread">
                            <h3>Select an enquiry to view messages</h3>
                            <p>
                                Choose a conversation on the left or start a new enquiry with
                                PrimeLab laboratory staff.
                            </p>
                        </div>
                    ) : (
                        <>
                            <header className="plc-thread-head">
                                <div>
                                    <div className="plc-thread-tags">
                                        <span className="plc-conv-code">
                                            {activeConversation.conversationCode}
                                        </span>
                                        <span className="plc-cat-pill">
                                            {activeConversation.category}
                                        </span>
                                        <span
                                            className={`plc-status ${activeConversation.status
                                                .toLowerCase()
                                                .replace(/\s+/g, '-')}`}
                                        >
                                            {activeConversation.status}
                                        </span>
                                        {activeConversation.linkedBookingCode && (
                                            <Link
                                                to="/home-collection"
                                                className="plc-booking-link"
                                            >
                                                Booking: {activeConversation.linkedBookingCode}
                                            </Link>
                                        )}
                                    </div>
                                    <h2>{activeConversation.subject}</h2>
                                    <p className="plc-thread-sub">
                                        Patient: {activeConversation.patientName}
                                        {activeConversation.patientId
                                            ? ` (${activeConversation.patientId})`
                                            : ''}
                                        {' · '}
                                        Assigned:{' '}
                                        {activeConversation.assignedStaffName || 'Unassigned'}
                                    </p>
                                </div>

                                <div className="plc-thread-actions">
                                    {activeConversation.category === 'Home Blood Collection' && (
                                        <Link
                                            to="/home-collection"
                                            className="pl-btn pl-btn-secondary"
                                        >
                                            Home Collection
                                        </Link>
                                    )}
                                    {isStaff && !activeConversation.assignedStaffId && (
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-secondary"
                                            onClick={handleAssignToMe}
                                        >
                                            Claim Enquiry
                                        </button>
                                    )}
                                    {isStaff && activeConversation.status !== 'Resolved' && (
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-primary"
                                            onClick={() => handleStatusChange('Resolved')}
                                        >
                                            Mark Resolved
                                        </button>
                                    )}
                                    {activeConversation.status === 'Resolved' && (
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-secondary"
                                            onClick={() => handleStatusChange('Open')}
                                        >
                                            Reopen Enquiry
                                        </button>
                                    )}
                                </div>
                            </header>

                            <div className="plc-messages-scroll">
                                {loadingMsgs ? (
                                    <p className="plc-empty">Loading message history...</p>
                                ) : messages.length === 0 ? (
                                    <p className="plc-empty">No messages in this thread yet.</p>
                                ) : (
                                    messages.map((msg) => {
                                        const isMine =
                                            String(msg.senderId) === String(user?.id) ||
                                            (isStaff && msg.senderRole !== 'Patient');
                                        const seenByOther =
                                            msg.senderRole === 'Patient'
                                                ? msg.readByStaff
                                                : msg.readByPatient;
                                        return (
                                            <div
                                                key={msg._id}
                                                className={
                                                    isMine
                                                        ? 'plc-bubble-row mine'
                                                        : 'plc-bubble-row theirs'
                                                }
                                            >
                                                <div className="plc-bubble">
                                                    <div className="plc-bubble-meta">
                                                        <strong>{msg.senderName}</strong>
                                                        <span>{msg.senderRole}</span>
                                                        <span>{formatTime(msg.createdAt)}</span>
                                                    </div>
                                                    <div className="plc-bubble-body">
                                                        {msg.content}
                                                    </div>
                                                    {isMine && (
                                                        <div className="plc-read-receipt">
                                                            {seenByOther ? 'Seen' : 'Sent'}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                                <div ref={messagesEndRef} />
                            </div>

                            {typingNotice && <div className="plc-typing">{typingNotice}</div>}

                            {isStaff &&
                                quickReplies.length > 0 &&
                                activeConversation.status !== 'Resolved' && (
                                    <div className="plc-quick-replies">
                                        <span>Quick replies:</span>
                                        {quickReplies.map((qr) => (
                                            <button
                                                key={qr.id}
                                                type="button"
                                                onClick={() => handleComposerChange(qr.text)}
                                            >
                                                {qr.title}
                                            </button>
                                        ))}
                                    </div>
                                )}

                            {activeConversation.status === 'Resolved' ? (
                                <div className="plc-resolved-bar">
                                    This enquiry is marked <strong>Resolved</strong>. Reopen it to
                                    continue messaging.
                                </div>
                            ) : (
                                <form className="plc-composer" onSubmit={handleSendMessage}>
                                    <input
                                        type="text"
                                        maxLength={2000}
                                        placeholder="Type your message..."
                                        value={draftText}
                                        onChange={(e) => handleComposerChange(e.target.value)}
                                    />
                                    <button
                                        type="submit"
                                        className="pl-btn pl-btn-primary"
                                        disabled={!draftText.trim()}
                                    >
                                        Send
                                    </button>
                                </form>
                            )}
                        </>
                    )}
                </section>
            </div>
        </div>
    );
}
