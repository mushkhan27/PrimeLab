// Safe registry of supported clinical calculation functions.
// Never evaluates arbitrary JavaScript strings stored in MongoDB.

const CALCULATION_DEFINITIONS = [
    {
        id: 'hba1c_eag',
        label: 'Estimated Average Glucose (ADAG formula from HbA1c)',
        description: 'Calculates eAG (mg/dL) = (28.7 × HbA1c) - 46.7',
        sourceKeys: ['hba1cLevel'],
        compute(results) {
            const raw = results?.hba1cLevel;
            if (raw === undefined || raw === null || String(raw).trim() === '') {
                return null;
            }
            const hba1c = Number(raw);
            if (!Number.isFinite(hba1c) || hba1c <= 0) {
                return null;
            }
            return Math.round(28.7 * hba1c - 46.7);
        }
    },
    {
        id: 'lipid_non_hdl',
        label: 'Non-HDL Cholesterol (Total - HDL)',
        description: 'Calculates Non-HDL Cholesterol (mg/dL) = Total Cholesterol - HDL Cholesterol',
        sourceKeys: ['totalCholesterol', 'hdlCholesterol'],
        compute(results) {
            const totalRaw = results?.totalCholesterol;
            const hdlRaw = results?.hdlCholesterol;
            if (
                totalRaw === undefined ||
                totalRaw === null ||
                String(totalRaw).trim() === '' ||
                hdlRaw === undefined ||
                hdlRaw === null ||
                String(hdlRaw).trim() === ''
            ) {
                return null;
            }
            const total = Number(totalRaw);
            const hdl = Number(hdlRaw);
            if (!Number.isFinite(total) || !Number.isFinite(hdl)) {
                return null;
            }
            return Math.round((total - hdl) * 10) / 10;
        }
    }
];

const CALCULATION_MAP = new Map(CALCULATION_DEFINITIONS.map((def) => [def.id, def]));

function getSupportedCalculations() {
    return CALCULATION_DEFINITIONS.map(({ id, label, description, sourceKeys }) => ({
        id,
        label,
        description,
        sourceKeys
    }));
}

function isSupportedCalculationId(calculationId) {
    if (!calculationId) return true;
    return CALCULATION_MAP.has(String(calculationId).trim());
}

function computeCalculationValue(calculationId, results) {
    if (!calculationId) return null;
    const def = CALCULATION_MAP.get(String(calculationId).trim());
    if (!def) return null;
    return def.compute(results);
}

module.exports = {
    getSupportedCalculations,
    isSupportedCalculationId,
    computeCalculationValue
};
