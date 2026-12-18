import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
    computeSafeCalculation,
    getRangeIndicator,
    getWarningMessage
} from '../utils/safeCalculations';
import './SmartInputForm.css';

const BASE_URL = 'http://localhost:1631';
const SMART_FORMS_API = '/smart-forms';
const SAMPLES_API = '/samples';

const initialSampleInfo = {
    reportId: '',
    sampleId: '',
    patientId: '',
    patientName: '',
    ageGender: '',
    doctorId: '',
    assignedTechnician: '',
    collectionDate: ''
};

function resolveMatchingTestType(templates, rawTestType) {
    if (!rawTestType || !templates.length) {
        return '';
    }
    const needle = String(rawTestType).trim().toLowerCase();
    const match = templates.find(
        (tpl) =>
            (tpl.testName || tpl.testType || '').toLowerCase() === needle ||
            (tpl.testCode || '').toLowerCase() === needle ||
            tpl.aliases?.some((alias) => alias.toLowerCase() === needle)
    );
    return match ? match.testName || match.testType : '';
}

function SmartInputForm() {
    const { user, token } = useAuth();
    const isStaff = ['Technician', 'Manager', 'Owner'].includes(user?.role);
    const isAdmin = ['Manager', 'Owner'].includes(user?.role);

    const [templates, setTemplates] = useState([]);
    const [samples, setSamples] = useState([]);
    const [reports, setReports] = useState([]);

    const [activeTab, setActiveTab] = useState(isStaff ? 'entry' : 'reports');
    const effectiveTab = isStaff ? activeTab : 'reports';
    const [step, setStep] = useState(1);

    const [sampleInfo, setSampleInfo] = useState(() => ({
        ...initialSampleInfo,
        assignedTechnician: user?.name || 'Tech-A'
    }));
    const [selectedTestType, setSelectedTestType] = useState('');
    const [activeSnapshot, setActiveSnapshot] = useState(null);
    const [testSearch, setTestSearch] = useState('');
    const [formValues, setFormValues] = useState({});
    const [manualOverrides, setManualOverrides] = useState({});
    const [remarks, setRemarks] = useState('');

    const [selectedSampleKey, setSelectedSampleKey] = useState('');
    const [submittedReport, setSubmittedReport] = useState(null);
    const [showJsonPreview, setShowJsonPreview] = useState(false);

    const [reportSearch, setReportSearch] = useState('');
    const [reportStatusFilter, setReportStatusFilter] = useState('All');

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    useEffect(() => {
        let active = true;

        const fetchInitial = async () => {
            try {
                const [templatesRes, reportsRes, samplesRes] = await Promise.all([
                    api.get(`${SMART_FORMS_API}/templates?activeOnly=true`),
                    api.get(`${SMART_FORMS_API}/reports`),
                    api.get(SAMPLES_API).catch(() => ({ data: { data: [] } }))
                ]);

                if (active) {
                    const loadedTemplates = templatesRes.data.data || [];
                    const loadedSamples = samplesRes.data.data || [];
                    setTemplates(loadedTemplates);
                    setReports(reportsRes.data.data || []);
                    setSamples(loadedSamples);

                    const paramSampleId = new URLSearchParams(window.location.search).get('sampleId');
                    if (paramSampleId) {
                        const matchedSample = loadedSamples.find(
                            (item) => item.sampleId === paramSampleId
                        );
                        if (matchedSample) {
                            const matchedTestType = resolveMatchingTestType(
                                loadedTemplates,
                                matchedSample.testType
                            );
                            setSelectedSampleKey(matchedSample.sampleId);
                            setSampleInfo((prev) => ({
                                ...prev,
                                reportId: '',
                                sampleId: matchedSample.sampleId || '',
                                patientId: matchedSample.patientId || '',
                                patientName: matchedSample.patientName || '',
                                doctorId: matchedSample.doctorId || '',
                                assignedTechnician:
                                    prev.assignedTechnician || user?.name || 'Tech-A',
                                collectionDate: matchedSample.createdAt
                                    ? new Date(matchedSample.createdAt).toLocaleDateString(
                                          'en-GB',
                                          { day: 'numeric', month: 'short', year: 'numeric' }
                                      )
                                    : ''
                            }));
                            if (matchedTestType) {
                                setSelectedTestType(matchedTestType);
                            }
                        }
                    }
                }
            } catch {
                if (active) {
                    setError('Unable to load database test templates from server.');
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        fetchInitial();

        const socket = io(BASE_URL, {
            auth: { token: token || localStorage.getItem('primelab_token') || '' }
        });

        socket.on('labReportUpdated', async () => {
            try {
                const res = await api.get(`${SMART_FORMS_API}/reports`);
                if (active) {
                    setReports(res.data.data || []);
                }
            } catch {
                // Keep existing list if silent refresh fails
            }
        });

        return () => {
            active = false;
            socket.disconnect();
        };
    }, [token, user?.name]);

    const refreshReports = async () => {
        try {
            const response = await api.get(`${SMART_FORMS_API}/reports`);
            setReports(response.data.data || []);
        } catch {
            // Keep existing list
        }
    };

    const selectedTemplate = useMemo(() => {
        if (activeSnapshot) {
            return activeSnapshot;
        }
        return (
            templates.find((tpl) => (tpl.testName || tpl.testType) === selectedTestType) || null
        );
    }, [templates, selectedTestType, activeSnapshot]);

    const activeFields = useMemo(() => {
        if (!selectedTemplate) return [];
        const list = selectedTemplate.parameters || selectedTemplate.fields || [];
        return [...list].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    }, [selectedTemplate]);

    const filteredTemplates = useMemo(() => {
        const needle = testSearch.trim().toLowerCase();
        if (!needle) return templates;
        return templates.filter(
            (tpl) =>
                (tpl.testName || '').toLowerCase().includes(needle) ||
                (tpl.testCode || '').toLowerCase().includes(needle) ||
                (tpl.category || '').toLowerCase().includes(needle) ||
                tpl.aliases?.some((alias) => alias.toLowerCase().includes(needle))
        );
    }, [templates, testSearch]);

    const filteredReports = useMemo(() => {
        const needle = reportSearch.trim().toLowerCase();
        return reports.filter((report) => {
            const matchesStatus =
                reportStatusFilter === 'All' || report.status === reportStatusFilter;
            const matchesSearch =
                !needle ||
                [
                    report.reportId,
                    report.sampleId,
                    report.patientId,
                    report.patientName,
                    report.testType
                ].some((field) => String(field || '').toLowerCase().includes(needle));
            return matchesStatus && matchesSearch;
        });
    }, [reports, reportSearch, reportStatusFilter]);

    const draftCount = useMemo(
        () => reports.filter((report) => report.status === 'Draft').length,
        [reports]
    );

    const submittedCount = useMemo(
        () => reports.filter((report) => report.status === 'Submitted').length,
        [reports]
    );

    // Previous submitted report for the same patient + testType for clinical comparison
    const previousReport = useMemo(() => {
        const pid = sampleInfo.patientId.trim();
        const tName = selectedTemplate?.testName || selectedTemplate?.testType;
        if (!pid || !tName) return null;
        return (
            reports.find(
                (r) =>
                    r.status === 'Submitted' &&
                    r.patientId === pid &&
                    r.testType === tName &&
                    r.reportId !== sampleInfo.reportId &&
                    r.sampleId !== sampleInfo.sampleId.trim()
            ) || null
        );
    }, [reports, sampleInfo.patientId, sampleInfo.reportId, sampleInfo.sampleId, selectedTemplate]);

    // Required completion progress for Step 2
    const completionStats = useMemo(() => {
        const requiredFields = activeFields.filter((f) => f.required);
        const filledRequired = requiredFields.filter((f) => {
            const val = formValues[f.key];
            return val !== undefined && val !== null && String(val).trim() !== '';
        }).length;
        const total = requiredFields.length || activeFields.length;
        const filled = requiredFields.length
            ? filledRequired
            : activeFields.filter((f) => {
                  const val = formValues[f.key];
                  return val !== undefined && val !== null && String(val).trim() !== '';
              }).length;
        const pct = total > 0 ? Math.round((filled / total) * 100) : 100;
        return { filled, total, pct };
    }, [activeFields, formValues]);

    const handleTestTypeChange = (nextTestType) => {
        if (nextTestType !== selectedTestType) {
            setFormValues({});
            setManualOverrides({});
            setRemarks('');
            setActiveSnapshot(null);
        }
        setSelectedTestType(nextTestType);
        setError('');
    };

    const handleSampleSelect = (event) => {
        const sampleId = event.target.value;
        setSelectedSampleKey(sampleId);
        setError('');
        setMessage('');
        setActiveSnapshot(null);

        if (!sampleId) return;

        const sample = samples.find((item) => item.sampleId === sampleId);
        if (!sample) return;

        setFormValues({});
        setManualOverrides({});
        setRemarks('');
        const matchedTestType = resolveMatchingTestType(templates, sample.testType);
        setSampleInfo((prev) => ({
            ...prev,
            reportId: '',
            sampleId: sample.sampleId || '',
            patientId: sample.patientId || '',
            patientName: sample.patientName || '',
            doctorId: sample.doctorId || '',
            assignedTechnician: prev.assignedTechnician || user?.name || 'Tech-A',
            collectionDate: sample.createdAt
                ? new Date(sample.createdAt).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                  })
                : ''
        }));

        if (matchedTestType) {
            handleTestTypeChange(matchedTestType);
        }
    };

    // Query param prefill is handled during initial load above

    const handleSampleInfoChange = (event) => {
        const { name, value } = event.target;
        setSampleInfo((prev) => ({
            ...prev,
            [name]: value
        }));
    };

    const handleFieldChange = (fieldKey, value) => {
        const clickedParam = activeFields.find((f) => f.key === fieldKey);
        if (clickedParam?.calculationId) {
            setManualOverrides((prev) => ({ ...prev, [fieldKey]: true }));
        }

        setFormValues((prev) => {
            const next = { ...prev, [fieldKey]: value };
            // Recompute any calculated fields that haven't been manually overridden
            activeFields.forEach((param) => {
                if (
                    param.calculationId &&
                    param.key !== fieldKey &&
                    !manualOverrides[param.key]
                ) {
                    const computed = computeSafeCalculation(param.calculationId, next);
                    if (computed !== null) {
                        next[param.key] = String(computed);
                    }
                }
            });
            return next;
        });

        if (error) {
            setError('');
        }
    };

    const handleContinueToForm = (event) => {
        event.preventDefault();
        setError('');
        setMessage('');

        if (
            !sampleInfo.sampleId.trim() ||
            !sampleInfo.patientId.trim() ||
            !sampleInfo.patientName.trim()
        ) {
            setError('Sample ID, Patient ID, and Patient Name are required.');
            return;
        }

        if (!selectedTemplate) {
            setError('Please select a medical test template from the database.');
            return;
        }

        const tName = selectedTemplate.testName || selectedTemplate.testType;
        const existingReport = reports.find(
            (item) =>
                item.sampleId === sampleInfo.sampleId.trim() &&
                item.testType === tName &&
                item.status === 'Submitted'
        );

        if (existingReport) {
            handleViewReport(existingReport);
            return;
        }

        const existingDraft = reports.find(
            (item) =>
                item.sampleId === sampleInfo.sampleId.trim() &&
                item.testType === tName &&
                item.status === 'Draft'
        );

        if (existingDraft && !sampleInfo.reportId) {
            setSampleInfo((prev) => ({
                ...prev,
                reportId: existingDraft.reportId,
                ageGender: prev.ageGender || existingDraft.ageGender || '',
                assignedTechnician:
                    prev.assignedTechnician ||
                    existingDraft.assignedTechnician ||
                    user?.name ||
                    'Tech-A'
            }));
            if (existingDraft.templateSnapshot) {
                setActiveSnapshot(existingDraft.templateSnapshot);
            }
            setFormValues(existingDraft.results || {});
            setRemarks(existingDraft.remarks || '');
            setMessage(`Loaded saved draft (${existingDraft.reportId}).`);
        }

        setStep(2);
    };

    const validateBeforeSubmit = (targetStatus) => {
        if (!selectedTemplate) {
            return 'No medical test template selected.';
        }

        if (targetStatus === 'Submitted') {
            for (const field of activeFields) {
                const value = formValues[field.key];
                const isEmpty =
                    value === undefined || value === null || String(value).trim() === '';
                if (field.required && isEmpty) {
                    return `${field.label} is required before submitting.`;
                }
            }
        }

        for (const field of activeFields) {
            const value = formValues[field.key];
            if (value === undefined || value === null || String(value).trim() === '') {
                continue;
            }
            if (field.inputType === 'number') {
                const numericValue = Number(value);
                if (!Number.isFinite(numericValue)) {
                    return `${field.label} must be a valid number.`;
                }
                if (
                    field.validMin !== null &&
                    field.validMin !== undefined &&
                    numericValue < field.validMin
                ) {
                    return `${field.label} cannot be less than valid limit ${field.validMin}.`;
                }
                if (
                    field.validMax !== null &&
                    field.validMax !== undefined &&
                    numericValue > field.validMax
                ) {
                    return `${field.label} cannot exceed valid limit ${field.validMax}.`;
                }
            }
        }

        return '';
    };

    const handleSaveOrSubmit = async (targetStatus) => {
        setError('');
        setMessage('');

        const validationError = validateBeforeSubmit(targetStatus);
        if (validationError) {
            setError(validationError);
            return;
        }

        const cleanResults = {};
        activeFields.forEach((field) => {
            const value = formValues[field.key];
            if (value !== undefined && value !== null && String(value).trim() !== '') {
                cleanResults[field.key] =
                    field.inputType === 'number' ? Number(value) : value;
            }
        });

        setBusy(true);
        try {
            const payload = {
                reportId: sampleInfo.reportId || undefined,
                sampleId: sampleInfo.sampleId.trim(),
                patientId: sampleInfo.patientId.trim(),
                patientName: sampleInfo.patientName.trim(),
                ageGender: sampleInfo.ageGender.trim(),
                doctorId: sampleInfo.doctorId || undefined,
                assignedTechnician:
                    sampleInfo.assignedTechnician.trim() || user?.name || 'Tech-A',
                collectionDate: sampleInfo.collectionDate || undefined,
                testType: selectedTemplate.testName || selectedTemplate.testType,
                status: targetStatus,
                results: cleanResults,
                remarks: remarks.trim()
            };

            const response = await api.post(`${SMART_FORMS_API}/reports`, payload);
            const saved = response.data.data;

            await refreshReports();

            if (targetStatus === 'Draft') {
                setSampleInfo((prev) => ({ ...prev, reportId: saved.reportId }));
                setMessage(`Draft saved (${saved.reportId}). You can continue anytime.`);
            } else {
                setSubmittedReport(saved);
                setShowJsonPreview(false);
                setStep(3);
                setMessage(response.data.message);
            }
        } catch (err) {
            setError(
                err.response?.data?.message || 'Unable to save laboratory test results.'
            );
        } finally {
            setBusy(false);
        }
    };

    const handleResumeDraft = (report) => {
        setError('');
        setMessage('');
        setActiveTab('entry');
        setSampleInfo({
            reportId: report.reportId,
            sampleId: report.sampleId,
            patientId: report.patientId,
            patientName: report.patientName,
            ageGender: report.ageGender || '',
            doctorId: report.doctorId || '',
            assignedTechnician: report.assignedTechnician || user?.name || 'Tech-A',
            collectionDate: report.collectionDate || ''
        });
        setActiveSnapshot(report.templateSnapshot || null);
        setSelectedTestType(report.testType);
        setFormValues(report.results || {});
        setManualOverrides({});
        setRemarks(report.remarks || '');
        setStep(2);
    };

    const handleViewReport = (report) => {
        setError('');
        setMessage('');
        setSubmittedReport(report);
        setShowJsonPreview(false);
        setActiveTab('entry');
        setStep(3);
    };

    const handleDeleteDraft = async (reportId) => {
        setError('');
        setMessage('');
        setBusy(true);
        try {
            await api.delete(`${SMART_FORMS_API}/reports/${encodeURIComponent(reportId)}`);
            setReports((prev) => prev.filter((item) => item.reportId !== reportId));
            setMessage(`Draft ${reportId} deleted.`);
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to delete draft.');
        } finally {
            setBusy(false);
        }
    };

    const handleResetForm = () => {
        setSampleInfo({ ...initialSampleInfo, assignedTechnician: user?.name || 'Tech-A' });
        setSelectedSampleKey('');
        setSelectedTestType('');
        setActiveSnapshot(null);
        setTestSearch('');
        setFormValues({});
        setManualOverrides({});
        setRemarks('');
        setSubmittedReport(null);
        setError('');
        setMessage('');
        setStep(1);
    };

    const handleCopyJson = async () => {
        if (!submittedReport) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(submittedReport, null, 2));
            setMessage('Report JSON copied to clipboard.');
        } catch {
            setError('Clipboard copy failed.');
        }
    };

    const submittedSchema = useMemo(() => {
        if (!submittedReport) return null;
        if (submittedReport.templateSnapshot) {
            return submittedReport.templateSnapshot;
        }
        return (
            templates.find(
                (tpl) => (tpl.testName || tpl.testType) === submittedReport.testType
            ) || null
        );
    }, [templates, submittedReport]);

    if (loading) {
        return (
            <section className="smart-form-page">
                <div className="sf-card">Loading database-driven Smart Input Forms...</div>
            </section>
        );
    }

    return (
        <section className="smart-form-page">
            <div className="sf-header">
                <div>
                    <h1>Smart Input Forms</h1>
                    <p>
                        Database-driven laboratory result entry templates with reference validation,
                        version snapshots, and draft recovery.
                    </p>
                </div>

                <div className="sf-tabs">
                    {isStaff && (
                        <button
                            type="button"
                            className={effectiveTab === 'entry' ? 'sf-tab active' : 'sf-tab'}
                            onClick={() => setActiveTab('entry')}
                        >
                            Enter Results
                        </button>
                    )}
                    <button
                        type="button"
                        className={effectiveTab === 'reports' ? 'sf-tab active' : 'sf-tab'}
                        onClick={() => {
                            setActiveTab('reports');
                            refreshReports();
                        }}
                    >
                        {isStaff
                            ? `Drafts & Reports (${draftCount + submittedCount})`
                            : `My Reports (${submittedCount})`}
                    </button>
                    {isAdmin && (
                        <Link to="/test-templates" className="sf-tab sf-tab-link">
                            Manage Test Catalog
                        </Link>
                    )}
                </div>
            </div>

            {error && <div className="sf-alert error">{error}</div>}
            {message && <div className="sf-alert success">{message}</div>}

            {isStaff && effectiveTab === 'entry' && step === 1 && (
                <form className="sf-card" onSubmit={handleContinueToForm}>
                    <div className="sf-step-header">
                        <div>
                            <h2>Enter Laboratory Results</h2>
                            <p>Select a sample or test template stored in MongoDB.</p>
                        </div>
                        <span className="sf-step-badge">Step 1 of 2</span>
                    </div>

                    {samples.length > 0 && (
                        <div className="sf-sample-loader">
                            <div className="sf-loader-top">
                                <label htmlFor="sf-sample-select">
                                    Quick-Fill from Sample Tracker (Optional)
                                </label>
                            </div>
                            <select
                                id="sf-sample-select"
                                value={selectedSampleKey}
                                onChange={handleSampleSelect}
                            >
                                <option value="">
                                    -- Choose a registered sample or type manually below --
                                </option>
                                {samples.map((sample) => (
                                    <option key={sample._id} value={sample.sampleId}>
                                        {sample.sampleId} — {sample.patientName} (
                                        {sample.testType} · {sample.status})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    <div className="sf-section-box">
                        <h3>Sample Information</h3>
                        <div className="sf-info-grid">
                            <label>
                                Sample ID *
                                <input
                                    name="sampleId"
                                    placeholder="e.g. PL-20261218-0001"
                                    value={sampleInfo.sampleId}
                                    onChange={handleSampleInfoChange}
                                    required
                                />
                            </label>
                            <label>
                                Patient ID *
                                <input
                                    name="patientId"
                                    placeholder="e.g. PAT-2042"
                                    value={sampleInfo.patientId}
                                    onChange={handleSampleInfoChange}
                                    required
                                />
                            </label>
                            <label>
                                Patient Name *
                                <input
                                    name="patientName"
                                    placeholder="e.g. Ayesha Rahman"
                                    value={sampleInfo.patientName}
                                    onChange={handleSampleInfoChange}
                                    required
                                />
                            </label>
                            <label>
                                Age / Gender
                                <input
                                    name="ageGender"
                                    placeholder="e.g. 26 years / Female"
                                    value={sampleInfo.ageGender}
                                    onChange={handleSampleInfoChange}
                                />
                            </label>
                            <label>
                                Assigned Technician
                                <input
                                    name="assignedTechnician"
                                    placeholder="e.g. Tech-A"
                                    value={sampleInfo.assignedTechnician}
                                    onChange={handleSampleInfoChange}
                                />
                            </label>
                        </div>
                    </div>

                    <div className="sf-section-box">
                        <div className="sf-test-select-head">
                            <h3>Select Test Template *</h3>
                            <input
                                type="text"
                                className="sf-search-input"
                                placeholder="Search test name or code..."
                                value={testSearch}
                                onChange={(e) => setTestSearch(e.target.value)}
                            />
                        </div>

                        {templates.length === 0 ? (
                            <div className="sf-alert warn">
                                No active test templates found in MongoDB. Ask a Manager/Owner to
                                seed or create templates in <strong>Test Catalog</strong>.
                            </div>
                        ) : (
                            <>
                                <select
                                    className="sf-select-main"
                                    value={selectedTestType}
                                    onChange={(e) => handleTestTypeChange(e.target.value)}
                                    required
                                >
                                    <option value="">-- Select Medical Test Template --</option>
                                    {filteredTemplates.map((tpl) => {
                                        const name = tpl.testName || tpl.testType;
                                        const count = (tpl.parameters || tpl.fields || []).length;
                                        return (
                                            <option key={tpl.testCode} value={name}>
                                                {name} ({tpl.category} · v{tpl.version || 1} ·{' '}
                                                {count} fields)
                                            </option>
                                        );
                                    })}
                                </select>

                                <div className="sf-test-pills">
                                    {filteredTemplates.map((tpl) => {
                                        const name = tpl.testName || tpl.testType;
                                        const count = (tpl.parameters || tpl.fields || []).length;
                                        return (
                                            <button
                                                key={tpl.testCode}
                                                type="button"
                                                className={
                                                    selectedTestType === name
                                                        ? 'sf-test-pill active'
                                                        : 'sf-test-pill'
                                                }
                                                onClick={() => handleTestTypeChange(name)}
                                            >
                                                <span>{name}</span>
                                                <small>
                                                    {count} fields · v{tpl.version || 1}
                                                </small>
                                            </button>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {selectedTemplate && (
                            <div className="sf-schema-preview">
                                <div>
                                    <strong>
                                        {selectedTemplate.testName || selectedTemplate.testType}
                                    </strong>{' '}
                                    · <span>{selectedTemplate.category}</span> ·{' '}
                                    <span>Sample: {selectedTemplate.sampleType}</span> ·{' '}
                                    <span>Template v{selectedTemplate.version || 1}</span>
                                    <p>{selectedTemplate.description}</p>
                                    {selectedTemplate.billingConfigured === false && (
                                        <p className="sf-integration-note">
                                            Note: Billing/commission pricing is not yet configured
                                            for this test in <code>utils/testPrices.js</code>.
                                        </p>
                                    )}
                                </div>
                                <div className="sf-field-tags">
                                    {activeFields.map((field) => (
                                        <span key={field.key} className="sf-field-tag">
                                            {field.label}
                                            {field.required ? ' *' : ''}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="sf-actions-right">
                        <button
                            type="submit"
                            className="sf-btn-primary sf-btn-wide"
                            disabled={!selectedTemplate}
                        >
                            Continue to{' '}
                            {selectedTemplate
                                ? selectedTemplate.testName || selectedTemplate.testType
                                : 'Form'}{' '}
                            →
                        </button>
                    </div>
                </form>
            )}

            {isStaff && effectiveTab === 'entry' && step === 2 && selectedTemplate && (
                <div className="sf-card">
                    <div className="sf-breadcrumb-row">
                        <button
                            type="button"
                            className="sf-btn-link"
                            onClick={() => {
                                setError('');
                                setStep(1);
                            }}
                        >
                            ← Back to Test Selection
                        </button>
                        <span className="sf-step-badge">
                            {selectedTemplate.testName || selectedTemplate.testType} · v
                            {selectedTemplate.version || 1}
                        </span>
                    </div>

                    <div className="sf-step-header">
                        <div>
                            <h2>
                                {selectedTemplate.testName || selectedTemplate.testType} Results
                            </h2>
                            <p>{selectedTemplate.description}</p>
                        </div>
                        <div className="sf-progress-box">
                            <span>
                                Required completion: {completionStats.filled}/
                                {completionStats.total} ({completionStats.pct}%)
                            </span>
                            <div className="sf-progress-track">
                                <div
                                    className="sf-progress-fill"
                                    style={{ width: `${completionStats.pct}%` }}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="sf-summary-strip">
                        <div>
                            <span>Sample ID</span>
                            <strong>{sampleInfo.sampleId}</strong>
                        </div>
                        <div>
                            <span>Patient ID</span>
                            <strong>{sampleInfo.patientId}</strong>
                        </div>
                        <div>
                            <span>Patient Name</span>
                            <strong>{sampleInfo.patientName}</strong>
                        </div>
                        {sampleInfo.ageGender && (
                            <div>
                                <span>Age / Gender</span>
                                <strong>{sampleInfo.ageGender}</strong>
                            </div>
                        )}
                        <div>
                            <span>Technician</span>
                            <strong>{sampleInfo.assignedTechnician || user?.name || 'Tech-A'}</strong>
                        </div>
                    </div>

                    {previousReport && (
                        <div className="sf-prev-compare">
                            <strong>Previous Submitted Result ({previousReport.reportId}):</strong>{' '}
                            {Object.entries(previousReport.results || {})
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' · ')}
                        </div>
                    )}

                    <div className="sf-dynamic-fields">
                        {activeFields.map((field) => {
                            const currentVal = formValues[field.key] ?? '';
                            const indicator = getRangeIndicator(field, currentVal);
                            const warnMsg = getWarningMessage(field, currentVal);
                            const prevVal = previousReport?.results?.[field.key];

                            return (
                                <div className="sf-field-row" key={field.key}>
                                    <div className="sf-field-label-col">
                                        <label htmlFor={`field-${field.key}`}>
                                            {field.label}
                                            {field.required && <span className="sf-req"> *</span>}
                                        </label>
                                        {field.referenceText && (
                                            <small className="sf-ref">
                                                Ref: {field.referenceText}
                                            </small>
                                        )}
                                        {field.helpText && (
                                            <small className="sf-help">{field.helpText}</small>
                                        )}
                                        {field.calculationId && (
                                            <small className="sf-calc-tag">
                                                Auto-calculated ({field.calculationId})
                                            </small>
                                        )}
                                        {prevVal !== undefined && (
                                            <small className="sf-prev-chip">
                                                Prev: {prevVal} {field.unit || ''}
                                            </small>
                                        )}
                                    </div>

                                    <div className="sf-field-input-col">
                                        {field.inputType === 'radio' ? (
                                            <div
                                                className="sf-radio-group"
                                                role="radiogroup"
                                                aria-label={field.label}
                                            >
                                                {(field.options || []).map((option) => {
                                                    const isSelected = currentVal === option;
                                                    const isAbnormalOpt =
                                                        field.abnormalValues?.includes(option) ||
                                                        (field.normalValues?.length > 0 &&
                                                            !field.normalValues.includes(option) &&
                                                            option !== 'Indeterminate');
                                                    const isNormalOpt =
                                                        field.normalValues?.includes(option) ||
                                                        option === 'Negative';
                                                    const toneClass =
                                                        isSelected && isAbnormalOpt
                                                            ? 'positive'
                                                            : isSelected && isNormalOpt
                                                              ? 'negative'
                                                              : isSelected
                                                                ? 'neutral'
                                                                : '';
                                                    return (
                                                        <button
                                                            key={option}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={isSelected}
                                                            className={`sf-radio-btn ${toneClass}`}
                                                            onClick={() =>
                                                                handleFieldChange(
                                                                    field.key,
                                                                    option
                                                                )
                                                            }
                                                        >
                                                            <span className="sf-radio-dot" />
                                                            {option}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : field.inputType === 'select' ? (
                                            <select
                                                id={`field-${field.key}`}
                                                className="sf-select-main"
                                                style={{ marginBottom: 0 }}
                                                value={currentVal}
                                                onChange={(e) =>
                                                    handleFieldChange(field.key, e.target.value)
                                                }
                                            >
                                                <option value="">-- Select option --</option>
                                                {(field.options || []).map((opt) => (
                                                    <option key={opt} value={opt}>
                                                        {opt}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : field.inputType === 'text' ? (
                                            <input
                                                id={`field-${field.key}`}
                                                type="text"
                                                className="sf-text-input"
                                                placeholder={field.placeholder || ''}
                                                value={currentVal}
                                                onChange={(e) =>
                                                    handleFieldChange(field.key, e.target.value)
                                                }
                                            />
                                        ) : (
                                            <div className="sf-number-wrap">
                                                <input
                                                    id={`field-${field.key}`}
                                                    type="number"
                                                    step={field.step || 'any'}
                                                    placeholder={field.placeholder || ''}
                                                    value={currentVal}
                                                    onChange={(e) =>
                                                        handleFieldChange(
                                                            field.key,
                                                            e.target.value
                                                        )
                                                    }
                                                />
                                                {field.unit && (
                                                    <span className="sf-unit">{field.unit}</span>
                                                )}
                                            </div>
                                        )}
                                        {warnMsg && <div className="sf-warn-inline">{warnMsg}</div>}
                                    </div>

                                    <div className="sf-field-status-col">
                                        {indicator && (
                                            <span className={`sf-indicator ${indicator.tone}`}>
                                                {indicator.label}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        <div className="sf-remarks-box">
                            <label htmlFor="sf-remarks">Remarks (Optional)</label>
                            <textarea
                                id="sf-remarks"
                                rows="3"
                                placeholder="Enter any additional clinical observations..."
                                value={remarks}
                                onChange={(e) => setRemarks(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="sf-form-footer">
                        <button
                            type="button"
                            className="sf-btn-secondary"
                            disabled={busy}
                            onClick={() => handleSaveOrSubmit('Draft')}
                        >
                            {busy ? 'Saving...' : 'Save Draft'}
                        </button>
                        <button
                            type="button"
                            className="sf-btn-primary"
                            disabled={busy}
                            onClick={() => handleSaveOrSubmit('Submitted')}
                        >
                            {busy ? 'Submitting...' : 'Submit Results'}
                        </button>
                    </div>
                </div>
            )}

            {effectiveTab === 'entry' && step === 3 && submittedReport && (
                <div className="sf-card sf-success-card">
                    <div className="sf-success-banner">
                        <div className="sf-check-circle">✓</div>
                        <h2>Laboratory Report Finalized</h2>
                        <p>
                            Validated against template v{submittedReport.templateVersion || 1} and
                            preserved with its reference range snapshot.
                        </p>
                    </div>

                    <div className="sf-report-meta">
                        <div>
                            <span>Report ID</span>
                            <strong>{submittedReport.reportId}</strong>
                        </div>
                        <div>
                            <span>Sample ID</span>
                            <strong>{submittedReport.sampleId}</strong>
                        </div>
                        <div>
                            <span>Patient Name</span>
                            <strong>{submittedReport.patientName}</strong>
                        </div>
                        <div>
                            <span>Patient ID</span>
                            <strong>{submittedReport.patientId}</strong>
                        </div>
                        <div>
                            <span>Test Name</span>
                            <strong>{submittedReport.testType}</strong>
                        </div>
                        <div>
                            <span>Sample Type</span>
                            <strong>{submittedReport.sampleType}</strong>
                        </div>
                        <div>
                            <span>Collection Date</span>
                            <strong>{submittedReport.collectionDate || 'Today'}</strong>
                        </div>
                        <div>
                            <span>Assigned Technician</span>
                            <strong>{submittedReport.assignedTechnician}</strong>
                        </div>
                    </div>

                    <div className="sf-results-table-wrap">
                        <h3>Entered Test Parameters</h3>
                        <table className="sf-results-table">
                            <thead>
                                <tr>
                                    <th>Parameter</th>
                                    <th>Result</th>
                                    <th>Reference Range</th>
                                    <th>Flag</th>
                                </tr>
                            </thead>
                            <tbody>
                                {Object.entries(submittedReport.results || {}).map(
                                    ([key, value]) => {
                                        const schemaFields =
                                            submittedSchema?.parameters ||
                                            submittedSchema?.fields ||
                                            [];
                                        const schemaField = schemaFields.find(
                                            (f) => f.key === key
                                        );
                                        const unit =
                                            submittedReport.fieldUnits?.[key] ||
                                            schemaField?.unit ||
                                            '';
                                        const refRange =
                                            submittedReport.referenceRanges?.[key] ||
                                            schemaField?.referenceText ||
                                            '—';
                                        const flagEntry = submittedReport.abnormalFlags?.find(
                                            (f) => f.key === key
                                        );

                                        return (
                                            <tr key={key}>
                                                <td>{schemaField?.label || key}</td>
                                                <td>
                                                    <strong>
                                                        {value} {unit}
                                                    </strong>
                                                </td>
                                                <td>{refRange}</td>
                                                <td>
                                                    {flagEntry ? (
                                                        <span className="sf-indicator alert">
                                                            {flagEntry.flag}
                                                        </span>
                                                    ) : (
                                                        <span className="sf-indicator normal">
                                                            Normal
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    }
                                )}
                            </tbody>
                        </table>

                        {submittedReport.remarks && (
                            <p className="sf-submitted-remarks">
                                <strong>Remarks:</strong> {submittedReport.remarks}
                            </p>
                        )}
                    </div>

                    <div className="sf-json-box">
                        <div className="sf-json-actions">
                            <button
                                type="button"
                                className="sf-btn-link"
                                onClick={() => setShowJsonPreview(!showJsonPreview)}
                            >
                                {showJsonPreview
                                    ? 'Hide Report JSON'
                                    : 'View Structured Report JSON'}
                            </button>
                            <button
                                type="button"
                                className="sf-btn-link"
                                onClick={handleCopyJson}
                            >
                                Copy JSON
                            </button>
                        </div>
                        {showJsonPreview && (
                            <pre className="sf-json-pre">
                                {JSON.stringify(submittedReport, null, 2)}
                            </pre>
                        )}
                    </div>

                    <div className="sf-form-footer">
                        <button
                            type="button"
                            className="sf-btn-secondary"
                            onClick={() => {
                                setActiveTab('reports');
                                refreshReports();
                            }}
                        >
                            View All Reports
                        </button>
                        {isStaff && (
                            <button
                                type="button"
                                className="sf-btn-primary"
                                onClick={handleResetForm}
                            >
                                + Enter Another Result
                            </button>
                        )}
                    </div>
                </div>
            )}

            {effectiveTab === 'reports' && (
                <div className="sf-card">
                    <div className="sf-toolbar">
                        <input
                            type="text"
                            placeholder="Search by Report ID, Sample ID, Patient Name, or Test..."
                            value={reportSearch}
                            onChange={(e) => setReportSearch(e.target.value)}
                        />
                        {isStaff && (
                            <select
                                value={reportStatusFilter}
                                onChange={(e) => setReportStatusFilter(e.target.value)}
                            >
                                <option value="All">All Statuses</option>
                                <option value="Draft">Draft ({draftCount})</option>
                                <option value="Submitted">Submitted ({submittedCount})</option>
                            </select>
                        )}
                        {isStaff && (
                            <button
                                type="button"
                                className="sf-btn-primary"
                                onClick={() => {
                                    handleResetForm();
                                    setActiveTab('entry');
                                }}
                            >
                                + New Smart Form
                            </button>
                        )}
                    </div>

                    {filteredReports.length === 0 ? (
                        <p className="sf-empty">No lab reports or drafts found.</p>
                    ) : (
                        <div className="sf-reports-list">
                            {filteredReports.map((report) => (
                                <div className="sf-report-row" key={report.reportId}>
                                    <div className="sf-report-main">
                                        <div className="sf-report-title-line">
                                            <strong>{report.reportId}</strong>
                                            <span
                                                className={`sf-status-chip ${report.status.toLowerCase()}`}
                                            >
                                                {report.status}
                                            </span>
                                            {report.templateVersion && (
                                                <span className="sf-ver-chip">
                                                    v{report.templateVersion}
                                                </span>
                                            )}
                                            {report.abnormalFlags?.length > 0 && (
                                                <span className="sf-indicator alert">
                                                    {report.abnormalFlags.length} Flagged
                                                </span>
                                            )}
                                        </div>
                                        <p>
                                            <strong>{report.testType}</strong> · Sample:{' '}
                                            {report.sampleId} · Patient: {report.patientName} (
                                            {report.patientId})
                                        </p>
                                    </div>

                                    <div className="sf-report-actions">
                                        {report.status === 'Draft' && isStaff ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="sf-btn-primary sf-btn-sm"
                                                    onClick={() => handleResumeDraft(report)}
                                                >
                                                    Resume Draft
                                                </button>
                                                <button
                                                    type="button"
                                                    className="sf-btn-danger sf-btn-sm"
                                                    disabled={busy}
                                                    onClick={() =>
                                                        handleDeleteDraft(report.reportId)
                                                    }
                                                >
                                                    Delete
                                                </button>
                                            </>
                                        ) : (
                                            <button
                                                type="button"
                                                className="sf-btn-secondary sf-btn-sm"
                                                onClick={() => handleViewReport(report)}
                                            >
                                                View Report
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

export default SmartInputForm;
