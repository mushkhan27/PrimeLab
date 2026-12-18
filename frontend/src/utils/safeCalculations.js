// Pure frontend calculation helpers matching backend utils/calculationRegistry.js.
// Never evaluates arbitrary expressions from the database.

export function computeSafeCalculation(calculationId, values) {
    if (!calculationId || !values) return null;

    if (calculationId === 'hba1c_eag') {
        const raw = values.hba1cLevel;
        if (raw === undefined || raw === null || String(raw).trim() === '') return null;
        const hba1c = Number(raw);
        if (!Number.isFinite(hba1c) || hba1c <= 0) return null;
        return Math.round(28.7 * hba1c - 46.7);
    }

    if (calculationId === 'lipid_non_hdl') {
        const total = Number(values.totalCholesterol);
        const hdl = Number(values.hdlCholesterol);
        if (!Number.isFinite(total) || !Number.isFinite(hdl)) return null;
        return Math.round((total - hdl) * 10) / 10;
    }

    return null;
}

export function getRangeIndicator(field, rawValue) {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return null;
    }

    if (field.inputType === 'radio' || field.inputType === 'select') {
        const isExplicitAbnormal = field.abnormalValues?.includes(rawValue);
        const hasNormalList = Array.isArray(field.normalValues) && field.normalValues.length > 0;
        const isOutsideNormal = hasNormalList && !field.normalValues.includes(rawValue);

        if (isExplicitAbnormal || isOutsideNormal) {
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
        if (
            field.validMin !== null &&
            field.validMin !== undefined &&
            numericValue < field.validMin
        ) {
            return { label: `Below entry min (${field.validMin})`, tone: 'alert' };
        }
        if (
            field.validMax !== null &&
            field.validMax !== undefined &&
            numericValue > field.validMax
        ) {
            return { label: `Above entry max (${field.validMax})`, tone: 'alert' };
        }

        const refMin = field.referenceMin ?? field.min;
        const refMax = field.referenceMax ?? field.max;

        if (refMin !== null && refMin !== undefined && numericValue < refMin) {
            return { label: 'Low', tone: 'warn' };
        }
        if (refMax !== null && refMax !== undefined && numericValue > refMax) {
            return { label: 'High', tone: 'alert' };
        }
        return { label: 'Normal', tone: 'normal' };
    }

    return null;
}

export function getWarningMessage(field, rawValue) {
    if (
        field.inputType !== 'number' ||
        rawValue === undefined ||
        rawValue === null ||
        String(rawValue).trim() === ''
    ) {
        return '';
    }
    const num = Number(rawValue);
    if (!Number.isFinite(num)) return '';
    const rules = field.warningRules || {};
    const hitBelow =
        rules.warnBelow !== null && rules.warnBelow !== undefined && num < rules.warnBelow;
    const hitAbove =
        rules.warnAbove !== null && rules.warnAbove !== undefined && num > rules.warnAbove;
    if (hitBelow || hitAbove) {
        return rules.warnMessage || `Value ${num} requires clinical review.`;
    }
    return '';
}
