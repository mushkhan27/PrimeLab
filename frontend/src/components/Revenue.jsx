import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SERVER_URL, formatMoney, getErrorMessage, todayText } from './moneyHelpers';

// ===== Module 3 - Revenue dashboard (Argha) =====
// Managers and owners only. The server does the adding up; this page only draws it.
// The main chart is a "money waterfall": Billed -> discounts -> not collected -> refunds -> commissions -> Net.

const TEAL = '#0f766e'; // the main thing in a chart
const GRAY = '#94a3b8'; // context (the thing we compare with)
const SLATE = '#64748b'; // money that leaves (a deduction)
const AGING_COLORS = ['#99d6d0', '#3fa89f', '#0f766e']; // one hue, light -> dark = older money

const PRESETS = [
    { id: 'today', label: 'Today', days: 0 },
    { id: '7', label: 'Last 7 days', days: 6 },
    { id: '30', label: 'Last 30 days', days: 29 },
    { id: 'all', label: 'All time', days: null }
];

// 1250 -> "1,250", 12000 -> "12K" (chart axis numbers)
function axisNumber(value) {
    if (Math.abs(value) >= 10000) {
        return Math.round(value / 1000) + 'K';
    }
    return Number(value).toLocaleString('en-US');
}

function shortDate(dayText) {
    return new Date(dayText + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Waterfall: every step is a floating bar from "start" to "end".
function buildWaterfall(steps) {
    const biggest = Math.max(1, ...steps.map((step) => Math.abs(step.value)));
    let running = 0;
    return steps.map((step) => {
        let start = 0;
        let end = step.value;
        if (step.kind === 'minus') {
            start = running;
            end = running + step.value; // step.value is negative
            if (step.value === 0) {
                end = running - biggest * 0.004; // a hairline, so a step of 0 is still visible
            }
        }
        const nextRunning = step.kind === 'minus' ? running + step.value : end;
        running = nextRunning;
        return {
            name: step.name,
            kind: step.kind,
            value: step.value,
            range: [Math.min(start, end), Math.max(start, end)]
        };
    });
}

// The little box that shows when you hover a bar. Values first, names second.
function MoneyTooltip({ active, payload, label, rows }) {
    if (!active || !payload || payload.length === 0) {
        return null;
    }
    const item = payload[0].payload;
    return (
        <div className="rv-tip">
            <div className="rv-tip-title">{label || item.name}</div>
            {rows(item).map((row) => (
                <div key={row.name} className="rv-tip-row">
                    <span className="rv-tip-key" style={{ background: row.color }} />
                    <strong>{row.value}</strong>
                    <span>{row.name}</span>
                </div>
            ))}
        </div>
    );
}

function downloadCsv(daily, range) {
    const lines = ['date,billed,collected'];
    daily.forEach((row) => lines.push(row.date + ',' + row.billed + ',' + row.collected));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'primelab-revenue-' + range.from + '-to-' + range.to + '.csv';
    link.click();
    URL.revokeObjectURL(link.href);
}

function RevenueScreen() {
    const [presetId, setPresetId] = useState('30');
    const [customFrom, setCustomFrom] = useState('');
    const [customTo, setCustomTo] = useState('');
    const [range, setRange] = useState({ from: todayText(29), to: todayText(0) });
    const [data, setData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [showTable, setShowTable] = useState(false);
    const [isLive, setIsLive] = useState(false);
    const [reloadCount, setReloadCount] = useState(0);
    const [cellTip, setCellTip] = useState(null);

    // Loads the numbers. Runs again when the dates change or reloadCount goes up.
    useEffect(() => {
        let isCancelled = false;
        async function load() {
            setIsLoading(true);
            try {
                const response = await api.get('/dashboard/revenue', { params: { from: range.from, to: range.to } });
                if (!isCancelled) {
                    setData(response.data.data);
                    setError('');
                }
            } catch (loadError) {
                if (!isCancelled) {
                    setError(getErrorMessage(loadError));
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false);
                }
            }
        }
        load();
        return () => {
            isCancelled = true;
        };
    }, [range.from, range.to, reloadCount]);

    // Live: when any bill is paid or changed, load the numbers again.
    const reloadNow = useCallback(() => setReloadCount((count) => count + 1), []);
    useEffect(() => {
        const socket = io(SERVER_URL);
        socket.on('connect', () => setIsLive(true));
        socket.on('disconnect', () => setIsLive(false));
        socket.on('billing:paid', reloadNow);
        socket.on('billing:updated', reloadNow);
        return () => {
            socket.disconnect();
        };
    }, [reloadNow]);

    function choosePreset(preset) {
        setPresetId(preset.id);
        if (preset.days === null) {
            setRange({ from: '2000-01-01', to: todayText(0) });
        } else {
            setRange({ from: todayText(preset.days), to: todayText(0) });
        }
    }

    function applyCustom(event) {
        event.preventDefault();
        if (!customFrom || !customTo) {
            setError('Pick both dates.');
            return;
        }
        if (customFrom > customTo) {
            setError('The first date must not be after the last date.');
            return;
        }
        setPresetId('custom');
        setError('');
        setRange({ from: customFrom, to: customTo });
    }

    if (!data) {
        return (
            <div className="rv-page">
                <style>{styles}</style>
                <h1 className="pl-page-title">Revenue</h1>
                {error ? <p className="rv-error">{error}</p> : <p className="rv-muted">Loading revenue...</p>}
            </div>
        );
    }

    const summary = data.summary;
    const waterfall = buildWaterfall(data.waterfall);
    const maxCell = Math.max(1, ...data.heatmap.map((row) => Math.max(...row.blocks)));
    const methods = [...data.byMethod].sort((a, b) => b.amount - a.amount);
    const hourLabels = ['0-2', '2-4', '4-6', '6-8', '8-10', '10-12', '12-14', '14-16', '16-18', '18-20', '20-22', '22-24'];

    return (
        <div className="rv-page">
            <style>{styles}</style>

            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Revenue</h1>
                    <p className="pl-page-subtitle">
                        From {shortDate(data.range.from)} to {shortDate(data.range.to)}. Where the money went, from the bill to what the lab keeps.
                    </p>
                </div>
                <div className="pl-header-actions">
                    <span className={'rv-live' + (isLive ? ' rv-live-on' : '')}>{isLive ? 'Live' : 'Offline'}</span>
                    <button type="button" className="pl-btn pl-btn-secondary" onClick={() => setShowTable((value) => !value)}>
                        {showTable ? 'Show charts' : 'Show tables'}
                    </button>
                    <button type="button" className="pl-btn pl-btn-secondary" onClick={() => downloadCsv(data.daily, data.range)} disabled={data.daily.length === 0}>
                        Download CSV
                    </button>
                </div>
            </div>

            {/* One row of filters above everything they change */}
            <div className="rv-filters">
                <div className="rv-presets" role="group" aria-label="Date range">
                    {PRESETS.map((preset) => (
                        <button key={preset.id} type="button" className={'rv-preset' + (presetId === preset.id ? ' rv-preset-on' : '')} onClick={() => choosePreset(preset)}>
                            {preset.label}
                        </button>
                    ))}
                </div>
                <form className="rv-custom" onSubmit={applyCustom}>
                    <label className="rv-small" htmlFor="rvFrom">From</label>
                    <input id="rvFrom" className="rv-date" type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
                    <label className="rv-small" htmlFor="rvTo">To</label>
                    <input id="rvTo" className="rv-date" type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
                    <button type="submit" className="pl-btn pl-btn-secondary">Apply</button>
                </form>
            </div>
            {error && <p className="rv-error">{error}</p>}

            <div className={isLoading ? 'rv-loading' : ''}>
                <div className="pl-kpi-grid">
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Money collected</div>
                        <div className="pl-kpi-value">{formatMoney(summary.collected)}</div>
                        <div className="pl-kpi-meta">Today: {formatMoney(data.today.collected)} from {data.today.bills} bills</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Net revenue</div>
                        <div className="pl-kpi-value pl-text-teal">{formatMoney(summary.netRevenue)}</div>
                        <div className="pl-kpi-meta">After doctor commissions</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Not collected yet</div>
                        <div className="pl-kpi-value pl-text-warning">{formatMoney(summary.notCollected)}</div>
                        <div className="pl-kpi-meta">Unpaid and on-hold bills</div>
                    </div>
                    <div className="pl-kpi-card">
                        <div className="pl-kpi-label">Refunded</div>
                        <div className="pl-kpi-value">{formatMoney(summary.refunds)}</div>
                        <div className="pl-kpi-meta">{summary.billCount} bills in this period</div>
                    </div>
                </div>

                {/* ===== Money waterfall ===== */}
                <section className="rv-card">
                    <h2 className="rv-card-title">Money waterfall</h2>
                    <p className="rv-card-note">Start with everything billed. Each step takes some away. What is left is the net revenue.</p>
                    {showTable ? (
                        <div className="rv-table-wrap">
                            <table className="rv-table">
                                <thead><tr><th>Step</th><th className="rv-right">Amount</th></tr></thead>
                                <tbody>
                                    {data.waterfall.map((step) => (
                                        <tr key={step.name}><td>{step.name}</td><td className="rv-right">{formatMoney(step.value)}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="rv-scroll">
                        <div className="rv-chart rv-chart-wide" role="img" aria-label="Waterfall from billed amount to net revenue">
                            <ResponsiveContainer width="100%" height={300}>
                                <BarChart data={waterfall} margin={{ top: 22, right: 12, left: 0, bottom: 0 }}>
                                    <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                    <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tick={{ fontSize: 12, fill: '#475569' }} interval={0} />
                                    <YAxis tickFormatter={axisNumber} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} width={56} />
                                    <Tooltip
                                        cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                                        content={<MoneyTooltip rows={(item) => [{ name: item.kind === 'total' ? 'total' : 'taken away', value: formatMoney(Math.abs(item.value)), color: item.kind === 'total' ? TEAL : SLATE }]} />}
                                    />
                                    <Bar dataKey="range" maxBarSize={24} radius={[4, 4, 4, 4]} isAnimationActive={false}>
                                        {waterfall.map((step) => (
                                            <Cell key={step.name} fill={step.kind === 'total' ? TEAL : SLATE} />
                                        ))}
                                        <LabelList dataKey="value" position="top" formatter={(value) => (value < 0 ? '-' : '') + Math.abs(value).toLocaleString('en-US')} style={{ fontSize: 12, fill: '#0f172a', fontWeight: 600 }} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        </div>
                    )}
                </section>

                <div className="rv-grid">
                    {/* ===== Billed vs collected per day ===== */}
                    <section className="rv-card">
                        <h2 className="rv-card-title">Billed and collected, day by day</h2>
                        <p className="rv-card-note">The gap between the two bars is money that has not come in.</p>
                        {data.daily.length === 0 ? (
                            <p className="rv-muted">No bills in this period.</p>
                        ) : showTable ? (
                            <div className="rv-table-wrap">
                                <table className="rv-table">
                                    <thead><tr><th>Date</th><th className="rv-right">Billed</th><th className="rv-right">Collected</th></tr></thead>
                                    <tbody>
                                        {data.daily.map((row) => (
                                            <tr key={row.date}><td>{shortDate(row.date)}</td><td className="rv-right">{formatMoney(row.billed)}</td><td className="rv-right">{formatMoney(row.collected)}</td></tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <>
                                <div className="rv-legend">
                                    <span><i className="rv-swatch" style={{ background: GRAY }} /> Billed</span>
                                    <span><i className="rv-swatch" style={{ background: TEAL }} /> Collected</span>
                                </div>
                                <div className="rv-chart" role="img" aria-label="Billed and collected amount for each day">
                                    <ResponsiveContainer width="100%" height={260}>
                                        <BarChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                                            <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                            <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tick={{ fontSize: 12, fill: '#475569' }} minTickGap={16} />
                                            <YAxis tickFormatter={axisNumber} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} width={56} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                                                content={<MoneyTooltip rows={(item) => [{ name: 'billed', value: formatMoney(item.billed), color: GRAY }, { name: 'collected', value: formatMoney(item.collected), color: TEAL }]} />}
                                                labelFormatter={shortDate}
                                            />
                                            <Bar dataKey="billed" fill={GRAY} maxBarSize={14} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                                            <Bar dataKey="collected" fill={TEAL} maxBarSize={14} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </>
                        )}
                    </section>

                    {/* ===== Revenue and commission per test ===== */}
                    <section className="rv-card">
                        <h2 className="rv-card-title">Which tests earn the most</h2>
                        <p className="rv-card-note">Revenue after discounts, and the doctor commission paid on it.</p>
                        {data.byTest.length === 0 ? (
                            <p className="rv-muted">No paid bills in this period.</p>
                        ) : showTable ? (
                            <div className="rv-table-wrap">
                                <table className="rv-table">
                                    <thead><tr><th>Test</th><th className="rv-right">Tests</th><th className="rv-right">Revenue</th><th className="rv-right">Commission</th><th className="rv-right">Left</th></tr></thead>
                                    <tbody>
                                        {data.byTest.map((row) => (
                                            <tr key={row.testType}><td>{row.testType}</td><td className="rv-right">{row.tests}</td><td className="rv-right">{formatMoney(row.revenue)}</td><td className="rv-right">{formatMoney(row.commission)}</td><td className="rv-right">{formatMoney(row.profit)}</td></tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <>
                                <div className="rv-legend">
                                    <span><i className="rv-swatch" style={{ background: TEAL }} /> Revenue</span>
                                    <span><i className="rv-swatch" style={{ background: GRAY }} /> Doctor commission</span>
                                </div>
                                <div className="rv-scroll">
                                <div className="rv-chart" style={{ minWidth: data.byTest.length * 84 }} role="img" aria-label="Revenue and commission for each test">
                                    <ResponsiveContainer width="100%" height={260}>
                                        <BarChart data={data.byTest} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                                            <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                            <XAxis dataKey="testType" tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tick={{ fontSize: 12, fill: '#475569' }} interval={0} />
                                            <YAxis tickFormatter={axisNumber} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} width={56} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                                                content={<MoneyTooltip rows={(item) => [{ name: 'revenue', value: formatMoney(item.revenue), color: TEAL }, { name: 'commission', value: formatMoney(item.commission), color: GRAY }, { name: item.tests + ' tests', value: formatMoney(item.profit) + ' left', color: 'transparent' }]} />}
                                            />
                                            <Bar dataKey="revenue" fill={TEAL} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                                            <Bar dataKey="commission" fill={GRAY} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                                </div>
                            </>
                        )}
                    </section>

                    {/* ===== How people paid ===== */}
                    <section className="rv-card">
                        <h2 className="rv-card-title">How people paid</h2>
                        <p className="rv-card-note">Money collected, after refunds, for each payment method.</p>
                        {methods.length === 0 ? (
                            <p className="rv-muted">No paid bills in this period.</p>
                        ) : showTable ? (
                            <div className="rv-table-wrap">
                                <table className="rv-table">
                                    <thead><tr><th>Method</th><th className="rv-right">Bills</th><th className="rv-right">Amount</th></tr></thead>
                                    <tbody>
                                        {methods.map((row) => (
                                            <tr key={row.method}><td>{row.method}</td><td className="rv-right">{row.bills}</td><td className="rv-right">{formatMoney(row.amount)}</td></tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="rv-chart" role="img" aria-label="Money collected for each payment method">
                                <ResponsiveContainer width="100%" height={Math.max(150, methods.length * 52)}>
                                    <BarChart data={methods} layout="vertical" margin={{ top: 4, right: 70, left: 8, bottom: 0 }}>
                                        <XAxis type="number" hide />
                                        <YAxis type="category" dataKey="method" tickLine={false} axisLine={false} tick={{ fontSize: 13, fill: '#0f172a' }} width={110} />
                                        <Tooltip
                                            cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                                            content={<MoneyTooltip rows={(item) => [{ name: item.bills + ' bills', value: formatMoney(item.amount), color: TEAL }]} />}
                                        />
                                        <Bar dataKey="amount" fill={TEAL} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                                            <LabelList dataKey="amount" position="right" formatter={axisNumber} style={{ fontSize: 12, fill: '#0f172a', fontWeight: 600 }} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </section>

                    {/* ===== Unpaid money by age ===== */}
                    <section className="rv-card">
                        <h2 className="rv-card-title">Unpaid bills by age</h2>
                        <p className="rv-card-note">All bills still unpaid today. The older, the darker.</p>
                        {showTable ? (
                            <div className="rv-table-wrap">
                                <table className="rv-table">
                                    <thead><tr><th>Age</th><th className="rv-right">Bills</th><th className="rv-right">Amount</th></tr></thead>
                                    <tbody>
                                        {data.aging.map((row) => (
                                            <tr key={row.label}><td>{row.label}</td><td className="rv-right">{row.bills}</td><td className="rv-right">{formatMoney(row.amount)}</td></tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="rv-chart" role="img" aria-label="Unpaid amount by age of the bill">
                                <ResponsiveContainer width="100%" height={200}>
                                    <BarChart data={data.aging} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                                        <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                        <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tick={{ fontSize: 12, fill: '#475569' }} />
                                        <YAxis tickFormatter={axisNumber} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} width={56} />
                                        <Tooltip
                                            cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                                            content={<MoneyTooltip rows={(item) => [{ name: item.bills + ' bills', value: formatMoney(item.amount), color: TEAL }]} />}
                                        />
                                        <Bar dataKey="amount" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                                            {data.aging.map((row, index) => (
                                                <Cell key={row.label} fill={AGING_COLORS[index]} />
                                            ))}
                                            <LabelList dataKey="amount" position="top" formatter={axisNumber} style={{ fontSize: 12, fill: '#0f172a', fontWeight: 600 }} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </section>
                </div>

                {/* ===== When do people pay (heatmap) ===== */}
                <section className="rv-card">
                    <h2 className="rv-card-title">When people pay</h2>
                    <p className="rv-card-note">Paid bills by weekday and time of day (Bangladesh time). Darker means busier.</p>
                    {showTable ? (
                        <div className="rv-table-wrap">
                            <table className="rv-table">
                                <thead>
                                    <tr><th>Day</th>{hourLabels.map((label) => <th key={label} className="rv-right">{label}</th>)}</tr>
                                </thead>
                                <tbody>
                                    {data.heatmap.map((row) => (
                                        <tr key={row.day}><td>{row.day}</td>{row.blocks.map((count, index) => <td key={index} className="rv-right">{count}</td>)}</tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="rv-heat-wrap">
                            <div className="rv-heat" role="img" aria-label="Heat map of paid bills by weekday and time of day">
                                <div />
                                {hourLabels.map((label) => (
                                    <div key={label} className="rv-heat-hour">{label.split('-')[0]}</div>
                                ))}
                                {data.heatmap.map((row) => (
                                    <HeatRow key={row.day} row={row} maxCell={maxCell} hourLabels={hourLabels} onTip={setCellTip} />
                                ))}
                            </div>
                            <div className="rv-heat-tip" aria-live="polite">
                                {cellTip ? <><strong>{cellTip.count} paid {cellTip.count === 1 ? 'bill' : 'bills'}</strong> on {cellTip.day}, {cellTip.hours}</> : 'Hover or focus a square to see the number.'}
                            </div>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

function HeatRow({ row, maxCell, hourLabels, onTip }) {
    return (
        <>
            <div className="rv-heat-day">{row.day}</div>
            {row.blocks.map((count, index) => {
                const strength = count === 0 ? 0 : 0.18 + 0.82 * (count / maxCell);
                const info = { count, day: row.day, hours: hourLabels[index] };
                return (
                    <button
                        key={index}
                        type="button"
                        className="rv-heat-cell"
                        style={{ background: count === 0 ? '#f1f5f9' : 'rgba(15, 118, 110, ' + strength.toFixed(2) + ')' }}
                        aria-label={count + ' paid bills on ' + row.day + ', ' + hourLabels[index]}
                        onMouseEnter={() => onTip(info)}
                        onFocus={() => onTip(info)}
                        onMouseLeave={() => onTip(null)}
                        onBlur={() => onTip(null)}
                    />
                );
            })}
        </>
    );
}

// Only managers and owners may see this page. Everyone else gets a short message.
export default function Revenue() {
    const { user } = useAuth();
    if (!user || (user.role !== 'Manager' && user.role !== 'Owner')) {
        return (
            <div className="pl-page-header">
                <div>
                    <h1 className="pl-page-title">Revenue</h1>
                    <p className="pl-page-subtitle">Only managers and owners can see this page.</p>
                </div>
            </div>
        );
    }
    return <RevenueScreen />;
}

const styles = `
.rv-page { max-width: 1240px; }
.rv-muted { color: var(--pl-muted); font-size: 14px; margin: 0; }
.rv-small { font-size: 12px; color: var(--pl-subtle); }
.rv-error { margin: 0 0 16px; padding: 10px 14px; border-radius: 8px; background: var(--pl-danger-bg); border: 1px solid var(--pl-danger-border); color: var(--pl-danger); font-size: 14px; }
.rv-loading { opacity: 0.55; transition: opacity 0.15s; }
.rv-live { font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; background: #f1f5f9; color: var(--pl-subtle); }
.rv-live-on { background: var(--pl-success-bg); color: #047857; }

.rv-filters { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.rv-presets { display: flex; flex-wrap: wrap; gap: 6px; }
.rv-preset { padding: 7px 14px; border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; font-family: inherit; font-size: 13px; font-weight: 600; color: #334155; cursor: pointer; }
.rv-preset:hover { background: #f1f5f9; }
.rv-preset-on { background: var(--pl-teal); border-color: var(--pl-teal); color: #ffffff; }
.rv-preset-on:hover { background: var(--pl-teal-hover); }
.rv-preset:focus-visible, .rv-heat-cell:focus-visible { outline: 3px solid rgba(15, 118, 110, 0.4); outline-offset: 1px; }
.rv-custom { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.rv-date { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 13px; }

.rv-card { background: var(--pl-surface); border: 1px solid var(--pl-border); border-radius: 12px; padding: 20px 22px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); min-width: 0; }
.rv-card-title { margin: 0; font-size: 16px; font-weight: 700; }
.rv-card-note { margin: 3px 0 12px; font-size: 13px; color: var(--pl-muted); }
.rv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.rv-grid .rv-card { margin-bottom: 0; }
.rv-grid { margin-bottom: 20px; }
.rv-chart { width: 100%; min-width: 0; }
.rv-scroll { overflow-x: auto; width: 100%; }
.rv-chart-wide { min-width: 560px; }
.rv-legend { display: flex; flex-wrap: wrap; gap: 16px; font-size: 13px; color: #334155; margin-bottom: 6px; }
.rv-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; }

.rv-tip { background: #ffffff; border: 1px solid var(--pl-border); border-radius: 8px; padding: 8px 12px; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.12); font-size: 12px; }
.rv-tip-title { color: var(--pl-subtle); margin-bottom: 4px; }
.rv-tip-row { display: flex; align-items: center; gap: 8px; color: var(--pl-subtle); }
.rv-tip-row strong { color: var(--pl-text); font-size: 13px; font-variant-numeric: tabular-nums; }
.rv-tip-key { display: inline-block; width: 12px; height: 3px; border-radius: 2px; }

.rv-table-wrap { overflow-x: auto; width: 0; min-width: 100%; }
.rv-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.rv-table th { text-align: left; font-size: 12px; font-weight: 600; color: var(--pl-subtle); padding: 7px 9px; border-bottom: 1px solid var(--pl-border); white-space: nowrap; }
.rv-table td { padding: 8px 9px; border-bottom: 1px solid #f1f5f9; }
.rv-right { text-align: right !important; font-variant-numeric: tabular-nums; }

.rv-heat-wrap { overflow-x: auto; }
.rv-heat { display: grid; grid-template-columns: 48px repeat(12, minmax(26px, 1fr)); gap: 2px; min-width: 460px; }
.rv-heat-hour { font-size: 11px; color: var(--pl-subtle); text-align: left; }
.rv-heat-day { font-size: 12px; color: #334155; display: flex; align-items: center; }
.rv-heat-cell { height: 28px; border: none; border-radius: 4px; padding: 0; cursor: default; }
.rv-heat-tip { margin-top: 10px; font-size: 13px; color: var(--pl-muted); min-height: 20px; }

@media (max-width: 900px) {
  .rv-grid { grid-template-columns: minmax(0, 1fr); }
  .rv-page .pl-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 520px) {
  .rv-page .pl-kpi-grid { grid-template-columns: minmax(0, 1fr); }
  .rv-heat { grid-template-columns: 30px repeat(12, minmax(0, 1fr)); min-width: 0; gap: 1px; }
  .rv-heat-hour { font-size: 9px; }
  .rv-heat-day { font-size: 11px; }
}
`;
