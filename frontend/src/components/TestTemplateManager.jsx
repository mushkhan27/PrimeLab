import { useEffect, useMemo, useState } from 'react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { getRangeIndicator } from '../utils/safeCalculations';
import './TestTemplateManager.css';

const EMPTY_PARAMETER = () => ({
    key: '',
    label: '',
    inputType: 'number',
    unit: '',
    referenceMin: '',
    referenceMax: '',
    referenceText: '',
    validMin: '',
    validMax: '',
    required: true,
    optionsText: '',
    normalValuesText: '',
    placeholder: '',
    helpText: '',
    step: 'any',
    calculationId: '',
    warnBelow: '',
    warnAbove: '',
    warnMessage: ''
});

const EMPTY_TEMPLATE = () => ({
    _id: '',
    testCode: '',
    testName: '',
    aliasesText: '',
    category: 'Biochemistry',
    sampleType: 'Blood',
    description: '',
    isActive: true,
    parameters: [EMPTY_PARAMETER()]
});

function toFormParameter(param) {
    return {
        key: param.key || '',
        label: param.label || '',
        inputType: param.inputType || 'number',
        unit: param.unit || '',
        referenceMin: param.referenceMin ?? '',
        referenceMax: param.referenceMax ?? '',
        referenceText: param.referenceText || '',
        validMin: param.validMin ?? '',
        validMax: param.validMax ?? '',
        required: param.required !== false,
        optionsText: (param.options || []).join(', '),
        normalValuesText: (param.normalValues || []).join(', '),
        placeholder: param.placeholder || '',
        helpText: param.helpText || '',
        step: param.step || 'any',
        calculationId: param.calculationId || '',
        warnBelow: param.warningRules?.warnBelow ?? '',
        warnAbove: param.warningRules?.warnAbove ?? '',
        warnMessage: param.warningRules?.warnMessage || ''
    };
}

function toApiParameter(param, index) {
    return {
        key: param.key.trim(),
        label: param.label.trim(),
        inputType: param.inputType,
        unit: param.unit.trim(),
        referenceMin: param.referenceMin === '' ? null : Number(param.referenceMin),
        referenceMax: param.referenceMax === '' ? null : Number(param.referenceMax),
        referenceText: param.referenceText.trim(),
        validMin: param.validMin === '' ? null : Number(param.validMin),
        validMax: param.validMax === '' ? null : Number(param.validMax),
        required: Boolean(param.required),
        options: param.optionsText
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
        normalValues: param.normalValuesText
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
        placeholder: param.placeholder.trim(),
        displayOrder: index + 1,
        helpText: param.helpText.trim(),
        step: param.step.trim() || 'any',
        calculationId: param.calculationId.trim(),
        warningRules: {
            warnBelow: param.warnBelow === '' ? null : Number(param.warnBelow),
            warnAbove: param.warnAbove === '' ? null : Number(param.warnAbove),
            warnMessage: param.warnMessage.trim()
        }
    };
}

export default function TestTemplateManager() {
    const { user } = useAuth();
    const isAdmin = ['Manager', 'Owner'].includes(user?.role);

    const [templates, setTemplates] = useState([]);
    const [calculations, setCalculations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [categoryFilter, setCategoryFilter] = useState('All');

    const [mode, setMode] = useState('list'); // 'list' | 'edit'
    const [editor, setEditor] = useState(EMPTY_TEMPLATE);
    const [previewValues, setPreviewValues] = useState({});
    const [showPreview, setShowPreview] = useState(true);

    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    async function loadData() {
        try {
            const [tplRes, calcRes] = await Promise.all([
                api.get('/smart-forms/templates'),
                api.get('/smart-forms/calculations')
            ]);
            setTemplates(tplRes.data.data || []);
            setCalculations(calcRes.data.data || []);
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to load test templates.');
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        let active = true;
        async function init() {
            try {
                const [tplRes, calcRes] = await Promise.all([
                    api.get('/smart-forms/templates'),
                    api.get('/smart-forms/calculations')
                ]);
                if (active) {
                    setTemplates(tplRes.data.data || []);
                    setCalculations(calcRes.data.data || []);
                }
            } catch (err) {
                if (active) {
                    setError(err.response?.data?.message || 'Unable to load test templates.');
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        }
        init();
        return () => {
            active = false;
        };
    }, []);

    const categories = useMemo(() => {
        const set = new Set(templates.map((t) => t.category).filter(Boolean));
        return ['All', ...Array.from(set)];
    }, [templates]);

    const filteredTemplates = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return templates.filter((tpl) => {
            const matchesStatus =
                statusFilter === 'All' ||
                (statusFilter === 'Active' ? tpl.isActive : !tpl.isActive);
            const matchesCat = categoryFilter === 'All' || tpl.category === categoryFilter;
            const matchesText =
                !needle ||
                tpl.testName.toLowerCase().includes(needle) ||
                tpl.testCode.toLowerCase().includes(needle) ||
                tpl.category.toLowerCase().includes(needle);
            return matchesStatus && matchesCat && matchesText;
        });
    }, [templates, search, statusFilter, categoryFilter]);

    function startCreate() {
        setError('');
        setMessage('');
        setEditor(EMPTY_TEMPLATE());
        setPreviewValues({});
        setMode('edit');
    }

    function startEdit(tpl) {
        setError('');
        setMessage('');
        setEditor({
            _id: tpl._id,
            testCode: tpl.testCode,
            testName: tpl.testName,
            aliasesText: (tpl.aliases || []).join(', '),
            category: tpl.category || 'General',
            sampleType: tpl.sampleType || 'Blood',
            description: tpl.description || '',
            isActive: tpl.isActive !== false,
            version: tpl.version || 1,
            updatedByName: tpl.updatedByName,
            updatedAt: tpl.updatedAt,
            parameters: (tpl.parameters || []).map(toFormParameter)
        });
        setPreviewValues({});
        setMode('edit');
    }

    function updateParam(idx, field, value) {
        setEditor((prev) => {
            const nextParams = [...prev.parameters];
            nextParams[idx] = { ...nextParams[idx], [field]: value };
            return { ...prev, parameters: nextParams };
        });
    }

    function addParam() {
        setEditor((prev) => ({
            ...prev,
            parameters: [...prev.parameters, EMPTY_PARAMETER()]
        }));
    }

    function removeParam(idx) {
        setEditor((prev) => {
            if (prev.parameters.length <= 1) return prev;
            return {
                ...prev,
                parameters: prev.parameters.filter((_, i) => i !== idx)
            };
        });
    }

    function moveParam(idx, delta) {
        setEditor((prev) => {
            const target = idx + delta;
            if (target < 0 || target >= prev.parameters.length) return prev;
            const next = [...prev.parameters];
            const [item] = next.splice(idx, 1);
            next.splice(target, 0, item);
            return { ...prev, parameters: next };
        });
    }

    async function handleSaveTemplate(e) {
        e.preventDefault();
        setError('');
        setMessage('');
        setBusy(true);

        try {
            const payload = {
                testCode: editor.testCode.trim().toUpperCase(),
                testName: editor.testName.trim(),
                aliases: editor.aliasesText
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                category: editor.category.trim(),
                sampleType: editor.sampleType.trim(),
                description: editor.description.trim(),
                isActive: editor.isActive,
                parameters: editor.parameters.map(toApiParameter)
            };

            const res = editor._id
                ? await api.put(`/smart-forms/templates/${editor._id}`, payload)
                : await api.post('/smart-forms/templates', payload);

            setMessage(res.data.message);
            await loadData();
            setMode('list');
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to save test template.');
        } finally {
            setBusy(false);
        }
    }

    async function handleToggleActive(tpl) {
        setError('');
        setMessage('');
        setBusy(true);
        try {
            const res = await api.patch(`/smart-forms/templates/${tpl._id}/status`, {
                isActive: !tpl.isActive
            });
            setMessage(res.data.message);
            await loadData();
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to change status.');
        } finally {
            setBusy(false);
        }
    }

    async function handleDelete(tpl) {
        setError('');
        setMessage('');
        setBusy(true);
        try {
            const res = await api.delete(`/smart-forms/templates/${tpl._id}`);
            setMessage(res.data.message);
            await loadData();
        } catch (err) {
            setError(err.response?.data?.message || 'Unable to delete test template.');
        } finally {
            setBusy(false);
        }
    }

    if (!isAdmin) {
        return (
            <div className="pl-page">
                <div className="pl-alert pl-alert-danger">
                    Access denied. Laboratory Test Catalog management requires Manager or Owner role.
                </div>
            </div>
        );
    }

    if (loading) {
        return <div className="pl-page">Loading Laboratory Test Catalog...</div>;
    }

    const previewParams = editor.parameters.map((p, idx) => toApiParameter(p, idx));

    return (
        <div className="pl-page ttm-page">
            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Laboratory Test Catalog</h1>
                    <p className="pl-page-subtitle">
                        Configure MongoDB test templates, measurement units, reference intervals,
                        and validation rules without modifying code.
                    </p>
                </div>
                <div className="pl-header-actions">
                    {mode === 'edit' ? (
                        <button
                            type="button"
                            className="pl-btn pl-btn-secondary"
                            onClick={() => setMode('list')}
                        >
                            ← Back to Catalog
                        </button>
                    ) : (
                        <button
                            type="button"
                            className="pl-btn pl-btn-primary"
                            onClick={startCreate}
                        >
                            + Add New Test Template
                        </button>
                    )}
                </div>
            </div>

            {error && <div className="pl-alert pl-alert-danger">{error}</div>}
            {message && <div className="ttm-success-banner">{message}</div>}

            {mode === 'list' && (
                <>
                    <div className="pl-kpi-grid">
                        <div className="pl-kpi-card">
                            <span className="pl-kpi-label">Total Templates</span>
                            <div className="pl-kpi-value">{templates.length}</div>
                            <span className="pl-kpi-meta">Stored in MongoDB</span>
                        </div>
                        <div className="pl-kpi-card">
                            <span className="pl-kpi-label">Active Tests</span>
                            <div className="pl-kpi-value pl-text-teal">
                                {templates.filter((t) => t.isActive).length}
                            </div>
                            <span className="pl-kpi-meta">Visible in Sample Tracker</span>
                        </div>
                        <div className="pl-kpi-card">
                            <span className="pl-kpi-label">Inactive Tests</span>
                            <div className="pl-kpi-value pl-text-warning">
                                {templates.filter((t) => !t.isActive).length}
                            </div>
                            <span className="pl-kpi-meta">Historical reports preserved</span>
                        </div>
                        <div className="pl-kpi-card">
                            <span className="pl-kpi-label">Pricing Missing</span>
                            <div className="pl-kpi-value">
                                {templates.filter((t) => t.billingConfigured === false).length}
                            </div>
                            <span className="pl-kpi-meta">Needs utils/testPrices.js setup</span>
                        </div>
                    </div>

                    <div className="pl-card ttm-toolbar">
                        <input
                            type="text"
                            placeholder="Search by test name, code, or category..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <select
                            value={categoryFilter}
                            onChange={(e) => setCategoryFilter(e.target.value)}
                        >
                            {categories.map((cat) => (
                                <option key={cat} value={cat}>
                                    {cat === 'All' ? 'All Categories' : cat}
                                </option>
                            ))}
                        </select>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                        >
                            <option value="All">All Statuses</option>
                            <option value="Active">Active Only</option>
                            <option value="Inactive">Inactive Only</option>
                        </select>
                    </div>

                    <div className="ttm-grid">
                        {filteredTemplates.length === 0 ? (
                            <div className="pl-card ttm-empty">
                                No test templates match your filters. Click{' '}
                                <strong>+ Add New Test Template</strong> to create one.
                            </div>
                        ) : (
                            filteredTemplates.map((tpl) => (
                                <div className="pl-card ttm-card" key={tpl._id}>
                                    <div className="ttm-card-head">
                                        <div>
                                            <span className="ttm-code">{tpl.testCode}</span>
                                            <h3>{tpl.testName}</h3>
                                        </div>
                                        <div className="ttm-badges">
                                            <span className="ttm-version">v{tpl.version || 1}</span>
                                            <span
                                                className={
                                                    tpl.isActive
                                                        ? 'ttm-status active'
                                                        : 'ttm-status inactive'
                                                }
                                            >
                                                {tpl.isActive ? 'Active' : 'Inactive'}
                                            </span>
                                        </div>
                                    </div>

                                    <p className="ttm-meta">
                                        {tpl.category} · Sample: {tpl.sampleType} ·{' '}
                                        {(tpl.parameters || []).length} parameters
                                    </p>
                                    {tpl.description && (
                                        <p className="ttm-desc">{tpl.description}</p>
                                    )}

                                    {tpl.billingConfigured === false && (
                                        <div className="ttm-warn-note">
                                            Billing/commission price not configured for this test.
                                        </div>
                                    )}

                                    <div className="ttm-param-chips">
                                        {(tpl.parameters || []).map((p) => (
                                            <span key={p.key} className="ttm-chip">
                                                {p.label}
                                                {p.unit ? ` (${p.unit})` : ''}
                                            </span>
                                        ))}
                                    </div>

                                    <div className="ttm-audit">
                                        Updated by {tpl.updatedByName || 'System'}
                                        {tpl.updatedAt
                                            ? ` · ${new Date(tpl.updatedAt).toLocaleDateString()}`
                                            : ''}
                                    </div>

                                    <div className="ttm-actions">
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-secondary"
                                            onClick={() => startEdit(tpl)}
                                        >
                                            Edit
                                        </button>
                                        <button
                                            type="button"
                                            className="pl-btn pl-btn-secondary"
                                            disabled={busy}
                                            onClick={() => handleToggleActive(tpl)}
                                        >
                                            {tpl.isActive ? 'Deactivate' : 'Activate'}
                                        </button>
                                        <button
                                            type="button"
                                            className="ttm-btn-danger"
                                            disabled={busy}
                                            onClick={() => handleDelete(tpl)}
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </>
            )}

            {mode === 'edit' && (
                <div className="ttm-editor-layout">
                    <form className="pl-card ttm-editor-card" onSubmit={handleSaveTemplate}>
                        <div className="ttm-editor-top">
                            <h2>
                                {editor._id
                                    ? `Edit Template: ${editor.testName} (v${editor.version})`
                                    : 'Create New Laboratory Test Template'}
                            </h2>
                            <button
                                type="button"
                                className="pl-btn pl-btn-secondary"
                                onClick={() => setShowPreview(!showPreview)}
                            >
                                {showPreview ? 'Hide Live Preview' : 'Show Live Preview'}
                            </button>
                        </div>

                        <div className="ttm-form-grid">
                            <label>
                                Test Code *
                                <input
                                    required
                                    disabled={Boolean(editor._id)}
                                    placeholder="e.g. LFT"
                                    value={editor.testCode}
                                    onChange={(e) =>
                                        setEditor((p) => ({
                                            ...p,
                                            testCode: e.target.value.toUpperCase()
                                        }))
                                    }
                                />
                            </label>
                            <label>
                                Test Name *
                                <input
                                    required
                                    placeholder="e.g. Liver Function Test"
                                    value={editor.testName}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, testName: e.target.value }))
                                    }
                                />
                            </label>
                            <label>
                                Category *
                                <select
                                    value={editor.category}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, category: e.target.value }))
                                    }
                                >
                                    <option value="Biochemistry">Biochemistry</option>
                                    <option value="Hematology">Hematology</option>
                                    <option value="Serology">Serology</option>
                                    <option value="Endocrinology">Endocrinology</option>
                                    <option value="Microbiology">Microbiology</option>
                                    <option value="Immunology">Immunology</option>
                                    <option value="General">General</option>
                                </select>
                            </label>
                            <label>
                                Sample Type *
                                <input
                                    required
                                    placeholder="e.g. Serum / Blood / Urine"
                                    value={editor.sampleType}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, sampleType: e.target.value }))
                                    }
                                />
                            </label>
                            <label className="ttm-span-2">
                                Aliases (comma-separated, optional)
                                <input
                                    placeholder="e.g. LFT, Hepatic Panel"
                                    value={editor.aliasesText}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, aliasesText: e.target.value }))
                                    }
                                />
                            </label>
                            <label className="ttm-span-2">
                                Description
                                <input
                                    placeholder="Clinical summary shown to laboratory technicians..."
                                    value={editor.description}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, description: e.target.value }))
                                    }
                                />
                            </label>
                        </div>

                        <div className="ttm-params-head">
                            <h3>Test Parameters ({editor.parameters.length})</h3>
                            <button
                                type="button"
                                className="pl-btn pl-btn-secondary"
                                onClick={addParam}
                            >
                                + Add Parameter
                            </button>
                        </div>

                        <div className="ttm-params-list">
                            {editor.parameters.map((param, idx) => (
                                <div className="ttm-param-box" key={idx}>
                                    <div className="ttm-param-bar">
                                        <strong>Parameter #{idx + 1}</strong>
                                        <div className="ttm-param-controls">
                                            <button
                                                type="button"
                                                disabled={idx === 0}
                                                onClick={() => moveParam(idx, -1)}
                                            >
                                                ↑
                                            </button>
                                            <button
                                                type="button"
                                                disabled={idx === editor.parameters.length - 1}
                                                onClick={() => moveParam(idx, 1)}
                                            >
                                                ↓
                                            </button>
                                            <button
                                                type="button"
                                                className="ttm-btn-danger-sm"
                                                disabled={editor.parameters.length <= 1}
                                                onClick={() => removeParam(idx)}
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    </div>

                                    <div className="ttm-param-grid">
                                        <label>
                                            Parameter Key *
                                            <input
                                                required
                                                placeholder="e.g. bilirubinTotal"
                                                value={param.key}
                                                onChange={(e) =>
                                                    updateParam(idx, 'key', e.target.value)
                                                }
                                            />
                                        </label>
                                        <label>
                                            Display Label *
                                            <input
                                                required
                                                placeholder="e.g. Total Bilirubin"
                                                value={param.label}
                                                onChange={(e) =>
                                                    updateParam(idx, 'label', e.target.value)
                                                }
                                            />
                                        </label>
                                        <label>
                                            Input Type *
                                            <select
                                                value={param.inputType}
                                                onChange={(e) =>
                                                    updateParam(idx, 'inputType', e.target.value)
                                                }
                                            >
                                                <option value="number">Numeric</option>
                                                <option value="radio">Qualitative (Radio)</option>
                                                <option value="select">Dropdown (Select)</option>
                                                <option value="text">Text</option>
                                            </select>
                                        </label>
                                        <label>
                                            Required
                                            <select
                                                value={param.required ? 'yes' : 'no'}
                                                onChange={(e) =>
                                                    updateParam(
                                                        idx,
                                                        'required',
                                                        e.target.value === 'yes'
                                                    )
                                                }
                                            >
                                                <option value="yes">Required</option>
                                                <option value="no">Optional</option>
                                            </select>
                                        </label>

                                        {param.inputType === 'number' && (
                                            <>
                                                <label>
                                                    Unit
                                                    <input
                                                        placeholder="e.g. mg/dL"
                                                        value={param.unit}
                                                        onChange={(e) =>
                                                            updateParam(idx, 'unit', e.target.value)
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Step
                                                    <input
                                                        placeholder="0.1"
                                                        value={param.step}
                                                        onChange={(e) =>
                                                            updateParam(idx, 'step', e.target.value)
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Reference Min
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.referenceMin}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'referenceMin',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Reference Max
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.referenceMax}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'referenceMax',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Valid Entry Min
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.validMin}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'validMin',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Valid Entry Max
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.validMax}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'validMax',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Warning Below (Optional)
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.warnBelow}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'warnBelow',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Warning Above (Optional)
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={param.warnAbove}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'warnAbove',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    Supported Calculation
                                                    <select
                                                        value={param.calculationId}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'calculationId',
                                                                e.target.value
                                                            )
                                                        }
                                                    >
                                                        <option value="">None</option>
                                                        {calculations.map((calc) => (
                                                            <option key={calc.id} value={calc.id}>
                                                                {calc.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>
                                            </>
                                        )}

                                        {(param.inputType === 'radio' ||
                                            param.inputType === 'select') && (
                                            <>
                                                <label className="ttm-span-2">
                                                    Options (comma-separated) *
                                                    <input
                                                        required
                                                        placeholder="e.g. Negative, Positive, Indeterminate"
                                                        value={param.optionsText}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'optionsText',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                                <label className="ttm-span-2">
                                                    Normal Options (comma-separated)
                                                    <input
                                                        placeholder="e.g. Negative"
                                                        value={param.normalValuesText}
                                                        onChange={(e) =>
                                                            updateParam(
                                                                idx,
                                                                'normalValuesText',
                                                                e.target.value
                                                            )
                                                        }
                                                    />
                                                </label>
                                            </>
                                        )}

                                        <label>
                                            Reference Display Text
                                            <input
                                                placeholder="e.g. 0.2 - 1.2 mg/dL"
                                                value={param.referenceText}
                                                onChange={(e) =>
                                                    updateParam(
                                                        idx,
                                                        'referenceText',
                                                        e.target.value
                                                    )
                                                }
                                            />
                                        </label>
                                        <label>
                                            Placeholder
                                            <input
                                                placeholder="e.g. 0.8"
                                                value={param.placeholder}
                                                onChange={(e) =>
                                                    updateParam(idx, 'placeholder', e.target.value)
                                                }
                                            />
                                        </label>
                                        <label className="ttm-span-2">
                                            Help Text (Optional)
                                            <input
                                                placeholder="Guidance shown to technician below parameter label"
                                                value={param.helpText}
                                                onChange={(e) =>
                                                    updateParam(idx, 'helpText', e.target.value)
                                                }
                                            />
                                        </label>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="ttm-save-bar">
                            <label className="ttm-checkbox">
                                <input
                                    type="checkbox"
                                    checked={editor.isActive}
                                    onChange={(e) =>
                                        setEditor((p) => ({ ...p, isActive: e.target.checked }))
                                    }
                                />
                                Active (available in Sample Tracker &amp; Smart Input Forms)
                            </label>
                            <button
                                type="submit"
                                className="pl-btn pl-btn-primary"
                                disabled={busy}
                            >
                                {busy
                                    ? 'Saving Template...'
                                    : editor._id
                                      ? 'Save New Version'
                                      : 'Create Test Template'}
                            </button>
                        </div>
                    </form>

                    {showPreview && (
                        <aside className="pl-card ttm-preview-card">
                            <div className="ttm-preview-head">
                                <span className="ttm-code">{editor.testCode || 'CODE'}</span>
                                <h3>{editor.testName || 'Live Smart Form Preview'}</h3>
                                <p>
                                    {editor.category} · Sample: {editor.sampleType}
                                </p>
                            </div>

                            <div className="ttm-preview-fields">
                                {previewParams.map((field, idx) => {
                                    const val = previewValues[field.key] ?? '';
                                    const ind = getRangeIndicator(field, val);
                                    return (
                                        <div className="ttm-preview-field" key={field.key || idx}>
                                            <div className="ttm-preview-label">
                                                <span>
                                                    {field.label || `Parameter #${idx + 1}`}
                                                    {field.required ? ' *' : ''}
                                                </span>
                                                {ind && (
                                                    <span className={`sf-indicator ${ind.tone}`}>
                                                        {ind.label}
                                                    </span>
                                                )}
                                            </div>
                                            {field.referenceText && (
                                                <small>Ref: {field.referenceText}</small>
                                            )}
                                            {field.inputType === 'radio' ? (
                                                <div className="ttm-preview-radios">
                                                    {field.options.map((opt) => (
                                                        <button
                                                            key={opt}
                                                            type="button"
                                                            className={
                                                                val === opt
                                                                    ? 'ttm-radio-pill active'
                                                                    : 'ttm-radio-pill'
                                                            }
                                                            onClick={() =>
                                                                setPreviewValues((p) => ({
                                                                    ...p,
                                                                    [field.key]: opt
                                                                }))
                                                            }
                                                        >
                                                            {opt}
                                                        </button>
                                                    ))}
                                                </div>
                                            ) : field.inputType === 'select' ? (
                                                <select
                                                    value={val}
                                                    onChange={(e) =>
                                                        setPreviewValues((p) => ({
                                                            ...p,
                                                            [field.key]: e.target.value
                                                        }))
                                                    }
                                                >
                                                    <option value="">-- Select --</option>
                                                    {field.options.map((opt) => (
                                                        <option key={opt} value={opt}>
                                                            {opt}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <input
                                                    type={
                                                        field.inputType === 'number'
                                                            ? 'number'
                                                            : 'text'
                                                    }
                                                    placeholder={
                                                        field.placeholder ||
                                                        (field.unit ? `Enter (${field.unit})` : '')
                                                    }
                                                    value={val}
                                                    onChange={(e) =>
                                                        setPreviewValues((p) => ({
                                                            ...p,
                                                            [field.key]: e.target.value
                                                        }))
                                                    }
                                                />
                                            )}
                                            {field.helpText && (
                                                <small className="ttm-preview-help">
                                                    {field.helpText}
                                                </small>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </aside>
                    )}
                </div>
            )}
        </div>
    );
}
