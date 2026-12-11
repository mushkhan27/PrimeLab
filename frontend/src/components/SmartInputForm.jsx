import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import './SmartInputForm.css';

const BASE_URL = 'http://localhost:1631';
const SMART_FORMS_API = `${BASE_URL}/api/smart-forms`;
const SAMPLES_API = `${BASE_URL}/api/samples`;

const initialSampleInfo = {
    reportId: '',
    sampleId: '',
    patientId: '',
    patientName: '',
    ageGender: '',
    doctorId: '',
    assignedTechnician: 'Tech-A',
    collectionDate: ''
};

function getRangeIndicator(field, rawValue) {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return null;
    }

    if (field.inputType === 'radio') {
        if (field.abnormalValues?.includes(rawValue)) {
            return { label: rawValue, tone: 'alert' };
        }
        if (rawValue === 'Indeterminate') {
            return { label: 'Indeterminate', tone: 'warn' };
        }
        return { label: 'Normal', tone: 'normal' };
    }

    if (field.inputType === 'number') {
        const numericValue = Number(rawValue);
        if (!Number.isFinite(numericValue)) {
            return { label: 'Invalid', tone: 'alert' };
        }
        if (field.validMin !== undefined && numericValue < field.validMin) {
            return { label: `Below min (${field.validMin})`, tone: 'alert' };
        }
        if (field.validMax !== undefined && numericValue > field.validMax) {
            return { label: `Above max (${field.validMax})`, tone: 'alert' };
        }
        if (field.min !== undefined && numericValue < field.min) {
            return { label: 'Low', tone: 'warn' };
        }
        if (field.max !== undefined && numericValue > field.max) {
            return { label: 'High', tone: 'alert' };
        }
        return { label: 'Normal', tone: 'normal' };
    }

    return null;
}

function resolveMatchingTestType(schemas, rawTestType) {
    if (!rawTestType || !schemas.length) {
        return '';
    }
    const needle = String(rawTestType).trim().toLowerCase();
    const match = schemas.find(
        (schema) =>
            schema.testType.toLowerCase() === needle ||
            schema.testCode.toLowerCase() === needle ||
            schema.aliases?.some((alias) => alias.toLowerCase() === needle)
    );
    return match ? match.testType : '';
}

function SmartInputForm() {
    const [schemas, setSchemas] = useState([]);
    const [samples, setSamples] = useState([]);
    const [reports, setReports] = useState([]);

    const [activeTab, setActiveTab] = useState('entry'); // 'entry' | 'reports'
    const [step, setStep] = useState(1); // 1: Sample & Test Select, 2: Dynamic Form, 3: Submitted View

    const [sampleInfo, setSampleInfo] = useState(initialSampleInfo);
    const [selectedTestType, setSelectedTestType] = useState('');
    const [testSearch, setTestSearch] = useState('');
    const [formValues, setFormValues] = useState({});
    const [remarks, setRemarks] = useState('');

    const [selectedSampleKey, setSelectedSampleKey] = useState('');
    const [showOnlyMoumitaSamples, setShowOnlyMoumitaSamples] = useState(true);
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
                const [schemasRes, reportsRes, samplesRes] = await Promise.all([
                    axios.get(`${SMART_FORMS_API}/schemas`),
                    axios.get(`${SMART_FORMS_API}/reports`),
                    axios.get(SAMPLES_API).catch(() => ({ data: { data: [] } }))
                ]);

                if (active) {
                    setSchemas(schemasRes.data.data || []);
                    setReports(reportsRes.data.data || []);
                    setSamples(samplesRes.data.data || []);
                }
            } catch {
                if (active) {
                    setError('Unable to load Smart Input Form schemas from server.');
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        fetchInitial();

        return () => {
            active = false;
        };
    }, []);

    const refreshReports = async () => {
        try {
            const response = await axios.get(`${SMART_FORMS_API}/reports`);
            setReports(response.data.data || []);
        } catch {
            // Keep existing list if silent refresh fails
        }
    };

    const selectedSchema = useMemo(
        () => schemas.find((schema) => schema.testType === selectedTestType) || null,
        [schemas, selectedTestType]
    );

    const filteredSchemas = useMemo(() => {
        const needle = testSearch.trim().toLowerCase();
        if (!needle) {
            return schemas;
        }
        return schemas.filter(
            (schema) =>
                schema.testType.toLowerCase().includes(needle) ||
                schema.testCode.toLowerCase().includes(needle) ||
                schema.category.toLowerCase().includes(needle) ||
                schema.aliases?.some((alias) => alias.toLowerCase().includes(needle))
        );
    }, [schemas, testSearch]);

    const selectableSamples = useMemo(() => {
        if (!showOnlyMoumitaSamples) {
            return samples;
        }
        const moumitaSamples = samples.filter((sample) =>
            sample.sampleId?.startsWith('MOUMITA-TEST-')
        );
        return moumitaSamples.length > 0 ? moumitaSamples : samples;
    }, [samples, showOnlyMoumitaSamples]);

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

    const handleTestTypeChange = (nextTestType) => {
        if (nextTestType !== selectedTestType) {
            // Reset field values whenever test type changes so no stray values leak across forms
            setFormValues({});
            setRemarks('');
        }
        setSelectedTestType(nextTestType);
        setError('');
    };

    const handleSampleSelect = (event) => {
        const sampleId = event.target.value;
        setSelectedSampleKey(sampleId);
        setError('');
        setMessage('');

        if (!sampleId) {
            return;
        }

        const sample = samples.find((item) => item.sampleId === sampleId);
        if (!sample) {
            return;
        }

        const matchedTestType = resolveMatchingTestType(schemas, sample.testType);
        setSampleInfo((prev) => ({
            ...prev,
            reportId: '',
            sampleId: sample.sampleId || '',
            patientId: sample.patientId || '',
            patientName: sample.patientName || '',
            doctorId: sample.doctorId || '',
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

    const handleSampleInfoChange = (event) => {
        const { name, value } = event.target;
        setSampleInfo((prev) => ({
            ...prev,
            [name]: value
        }));
    };

    const handleFieldChange = (fieldKey, value) => {
        setFormValues((prev) => ({
            ...prev,
            [fieldKey]: value
        }));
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

        if (!selectedSchema) {
            setError('Please select a medical test type to load its specific input fields.');
            return;
        }

        // Check if a draft already exists for this sample + testType and pre-load it
        const existingDraft = reports.find(
            (item) =>
                item.sampleId === sampleInfo.sampleId.trim() &&
                item.testType === selectedSchema.testType &&
                item.status === 'Draft'
        );

        if (existingDraft && !sampleInfo.reportId) {
            setSampleInfo((prev) => ({
                ...prev,
                reportId: existingDraft.reportId,
                ageGender: prev.ageGender || existingDraft.ageGender || '',
                assignedTechnician:
                    prev.assignedTechnician || existingDraft.assignedTechnician || 'Tech-A'
            }));
            setFormValues(existingDraft.results || {});
            setRemarks(existingDraft.remarks || '');
            setMessage(`Loaded saved draft (${existingDraft.reportId}).`);
        }

        setStep(2);
    };

    const validateBeforeSubmit = (targetStatus) => {
        if (!selectedSchema) {
            return 'No medical test schema selected.';
        }

        if (targetStatus === 'Submitted') {
            for (const field of selectedSchema.fields) {
                const value = formValues[field.key];
                const isEmpty =
                    value === undefined || value === null || String(value).trim() === '';
                if (field.required && isEmpty) {
                    return `${field.label} is required before submitting.`;
                }
            }
        }

        for (const field of selectedSchema.fields) {
            const value = formValues[field.key];
            if (value === undefined || value === null || String(value).trim() === '') {
                continue;
            }
            if (field.inputType === 'number') {
                const numericValue = Number(value);
                if (!Number.isFinite(numericValue)) {
                    return `${field.label} must be a valid number.`;
                }
                if (field.validMin !== undefined && numericValue < field.validMin) {
                    return `${field.label} cannot be less than ${field.validMin}.`;
                }
                if (field.validMax !== undefined && numericValue > field.validMax) {
                    return `${field.label} cannot exceed ${field.validMax}.`;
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

        // Only send keys that belong to the active schema
        const cleanResults = {};
        selectedSchema.fields.forEach((field) => {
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
                assignedTechnician: sampleInfo.assignedTechnician.trim() || 'Tech-A',
                collectionDate: sampleInfo.collectionDate || undefined,
                testType: selectedSchema.testType,
                status: targetStatus,
                results: cleanResults,
                remarks: remarks.trim()
            };

            const response = await axios.post(`${SMART_FORMS_API}/reports`, payload);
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
            assignedTechnician: report.assignedTechnician || 'Tech-A',
            collectionDate: report.collectionDate || ''
        });
        setSelectedTestType(report.testType);
        setFormValues(report.results || {});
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
            await axios.delete(`${SMART_FORMS_API}/reports/${encodeURIComponent(reportId)}`);
            setReports((prev) => prev.filter((item) => item.reportId !== reportId));
            setMessage(`Draft ${reportId} deleted.`);
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to delete draft.');
        } finally {
            setBusy(false);
        }
    };

    const handleResetForm = () => {
        setSampleInfo(initialSampleInfo);
        setSelectedSampleKey('');
        setSelectedTestType('');
        setTestSearch('');
        setFormValues({});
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
        return (
            schemas.find((schema) => schema.testType === submittedReport.testType) || null
        );
    }, [schemas, submittedReport]);

    if (loading) {
        return (
            <section className="smart-form-page">
                <div className="sf-card">Loading Smart Input Forms...</div>
            </section>
        );
    }

    return (
        <section className="smart-form-page">
            <div className="sf-header">
                <div>
                    <h1>Smart Input Forms</h1>
                    <p>
                        Select a medical test to render only its required laboratory result
                        fields and prevent entry errors.
                    </p>
                </div>

                <div className="sf-tabs">
                    <button
                        type="button"
                        className={activeTab === 'entry' ? 'sf-tab active' : 'sf-tab'}
                        onClick={() => setActiveTab('entry')}
                    >
                        Enter Results
                    </button>
                    <button
                        type="button"
                        className={activeTab === 'reports' ? 'sf-tab active' : 'sf-tab'}
                        onClick={() => {
                            setActiveTab('reports');
                            refreshReports();
                        }}
                    >
                        Drafts & Reports ({draftCount + submittedCount})
                    </button>
                </div>
            </div>

            {error && <div className="sf-alert error">{error}</div>}
            {message && <div className="sf-alert success">{message}</div>}

            {activeTab === 'entry' && step === 1 && (
                <form className="sf-card" onSubmit={handleContinueToForm}>
                    <div className="sf-step-header">
                        <div>
                            <h2>Enter Laboratory Results</h2>
                            <p>Select a test to display its required input fields.</p>
                        </div>
                        <span className="sf-step-badge">Step 1 of 2</span>
                    </div>

                    {samples.length > 0 && (
                        <div className="sf-sample-loader">
                            <div className="sf-loader-top">
                                <label htmlFor="sf-sample-select">
                                    Quick-Fill from Sample Tracker (Optional)
                                </label>
                                <label className="sf-checkbox-inline">
                                    <input
                                        type="checkbox"
                                        checked={showOnlyMoumitaSamples}
                                        onChange={(e) =>
                                            setShowOnlyMoumitaSamples(e.target.checked)
                                        }
                                    />
                                    Show my samples first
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
                                {selectableSamples.map((sample) => (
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
                                    placeholder="e.g. PL-1025"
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
                            <h3>Select Test Type *</h3>
                            <input
                                type="text"
                                className="sf-search-input"
                                placeholder="Search test name (e.g. Dengue, CBC)..."
                                value={testSearch}
                                onChange={(e) => setTestSearch(e.target.value)}
                            />
                        </div>

                        <select
                            className="sf-select-main"
                            value={selectedTestType}
                            onChange={(e) => handleTestTypeChange(e.target.value)}
                            required
                        >
                            <option value="">-- Select Medical Test Type --</option>
                            {filteredSchemas.map((schema) => (
                                <option key={schema.testCode} value={schema.testType}>
                                    {schema.testType} ({schema.category} · {schema.fields.length}{' '}
                                    fields)
                                </option>
                            ))}
                        </select>

                        <div className="sf-test-pills">
                            {filteredSchemas.map((schema) => (
                                <button
                                    key={schema.testCode}
                                    type="button"
                                    className={
                                        selectedTestType === schema.testType
                                            ? 'sf-test-pill active'
                                            : 'sf-test-pill'
                                    }
                                    onClick={() => handleTestTypeChange(schema.testType)}
                                >
                                    <span>{schema.testType}</span>
                                    <small>{schema.fields.length} fields</small>
                                </button>
                            ))}
                        </div>

                        {selectedSchema && (
                            <div className="sf-schema-preview">
                                <div>
                                    <strong>{selectedSchema.testType}</strong> ·{' '}
                                    <span>{selectedSchema.category}</span> ·{' '}
                                    <span>Sample: {selectedSchema.sampleType}</span>
                                    <p>{selectedSchema.description}</p>
                                </div>
                                <div className="sf-field-tags">
                                    {selectedSchema.fields.map((field) => (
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
                        <button type="submit" className="sf-btn-primary sf-btn-wide">
                            Continue to {selectedSchema ? selectedSchema.testType : 'Form'} →
                        </button>
                    </div>
                </form>
            )}

            {activeTab === 'entry' && step === 2 && selectedSchema && (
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
                            Smart Input Forms &gt; {selectedSchema.testType}
                        </span>
                    </div>

                    <div className="sf-step-header">
                        <div>
                            <h2>{selectedSchema.testType} Results</h2>
                            <p>{selectedSchema.description}</p>
                        </div>
                        <span className="sf-pill-info">
                            Showing {selectedSchema.fields.length} test-specific fields only
                        </span>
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
                            <strong>{sampleInfo.assignedTechnician || 'Tech-A'}</strong>
                        </div>
                    </div>

                    <div className="sf-dynamic-fields">
                        {selectedSchema.fields.map((field) => {
                            const currentVal = formValues[field.key] ?? '';
                            const indicator = getRangeIndicator(field, currentVal);

                            return (
                                <div className="sf-field-row" key={field.key}>
                                    <div className="sf-field-label-col">
                                        <label htmlFor={`field-${field.key}`}>
                                            {field.label}
                                            {field.required && (
                                                <span className="sf-req"> *</span>
                                            )}
                                        </label>
                                        {field.referenceText && (
                                            <small className="sf-ref">
                                                Ref: {field.referenceText}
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
                                                {field.options.map((option) => {
                                                    const isSelected = currentVal === option;
                                                    const toneClass =
                                                        isSelected && option === 'Positive'
                                                            ? 'positive'
                                                            : isSelected && option === 'Negative'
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
                                                    <span className="sf-unit">
                                                        {field.unit}
                                                    </span>
                                                )}
                                            </div>
                                        )}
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

            {activeTab === 'entry' && step === 3 && submittedReport && (
                <div className="sf-card sf-success-card">
                    <div className="sf-success-banner">
                        <div className="sf-check-circle">✓</div>
                        <h2>Results Submitted Successfully!</h2>
                        <p>
                            The laboratory test results have been validated and saved in the
                            system.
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
                                        const schemaField = submittedSchema?.fields.find(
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
                                    ? 'Hide Handoff JSON'
                                    : 'View Teammate Handoff JSON'}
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
                        <button
                            type="button"
                            className="sf-btn-primary"
                            onClick={handleResetForm}
                        >
                            + Enter Another Result
                        </button>
                    </div>
                </div>
            )}

            {activeTab === 'reports' && (
                <div className="sf-card">
                    <div className="sf-toolbar">
                        <input
                            type="text"
                            placeholder="Search by Report ID, Sample ID, Patient Name, or Test..."
                            value={reportSearch}
                            onChange={(e) => setReportSearch(e.target.value)}
                        />
                        <select
                            value={reportStatusFilter}
                            onChange={(e) => setReportStatusFilter(e.target.value)}
                        >
                            <option value="All">All Statuses</option>
                            <option value="Draft">Draft ({draftCount})</option>
                            <option value="Submitted">Submitted ({submittedCount})</option>
                        </select>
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
                                        {report.status === 'Draft' ? (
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
