// Evaluates blood test values into clinical flag, severity tier, and specialist advice.
// Keeps `flag` as 'Normal' | 'High' | 'Low' for compatibility with existing UI/reports.
function evaluateClinicalResult(testType, value) {
    const num = Number(value);

    if (Number.isNaN(num)) {
        return {
            unit: 'units',
            referenceRange: 'Standard Clinical Range',
            flag: 'Normal',
            severity: 'Normal',
            alertLabel: 'Pending Review',
            recommendation: {
                specialty: 'General Physician',
                urgency: 'Review result with lab staff',
                isUrgent: false,
                reason: 'Numeric value could not be evaluated against clinical thresholds.',
                nextSteps: ['Confirm the recorded lab value with the pathology desk.']
            }
        };
    }

    if (testType === 'Cholesterol') {
        if (num >= 240) {
            return {
                unit: 'mg/dL',
                referenceRange: 'Under 200 mg/dL',
                flag: 'High',
                severity: 'Critical',
                alertLabel: 'Critical High',
                recommendation: {
                    specialty: 'Cardiologist',
                    urgency: 'Urgent — consult within 1–2 days',
                    isUrgent: true,
                    reason: `Total cholesterol (${num} mg/dL) is well above the 200 mg/dL reference limit (high-risk range ≥ 240 mg/dL).`,
                    nextSteps: [
                        'Book a consultation with a Cardiologist for a full lipid panel (LDL/HDL/triglycerides).',
                        'Limit saturated fats and avoid delaying follow-up if you have hypertension or chest symptoms.'
                    ]
                }
            };
        }
        if (num >= 200) {
            return {
                unit: 'mg/dL',
                referenceRange: 'Under 200 mg/dL',
                flag: 'High',
                severity: 'Warning',
                alertLabel: 'Borderline High',
                recommendation: {
                    specialty: 'Cardiologist / Lipid Specialist',
                    urgency: 'Schedule a follow-up visit soon',
                    isUrgent: false,
                    reason: `Total cholesterol (${num} mg/dL) is borderline elevated above the target under 200 mg/dL.`,
                    nextSteps: [
                        'Discuss dietary adjustments and repeat lipid screening in 3–6 months.',
                        'Consult a Cardiologist or General Physician if you have family history of heart disease.'
                    ]
                }
            };
        }
        return {
            unit: 'mg/dL',
            referenceRange: 'Under 200 mg/dL',
            flag: 'Normal',
            severity: 'Normal',
            alertLabel: 'Normal',
            recommendation: {
                specialty: 'General Physician',
                urgency: 'Routine check-up only',
                isUrgent: false,
                reason: `Total cholesterol (${num} mg/dL) is within the healthy target range.`,
                nextSteps: ['Maintain current diet and routine annual screening.']
            }
        };
    }

    if (testType === 'Blood Sugar (Fasting)') {
        if (num < 54) {
            return {
                unit: 'mg/dL',
                referenceRange: '70 - 100 mg/dL',
                flag: 'Low',
                severity: 'Critical',
                alertLabel: 'Critical Low',
                recommendation: {
                    specialty: 'Endocrinologist (Emergency Care if Symptomatic)',
                    urgency: 'Immediate medical attention recommended',
                    isUrgent: true,
                    reason: `Fasting blood sugar (${num} mg/dL) is dangerously low (severe hypoglycemia < 54 mg/dL).`,
                    nextSteps: [
                        'Seek urgent medical care right away, especially if experiencing dizziness, shaking, or confusion.',
                        'Follow up with an Endocrinologist to review medication or underlying causes.'
                    ]
                }
            };
        }
        if (num < 70) {
            return {
                unit: 'mg/dL',
                referenceRange: '70 - 100 mg/dL',
                flag: 'Low',
                severity: 'Warning',
                alertLabel: 'Low',
                recommendation: {
                    specialty: 'Endocrinologist / General Physician',
                    urgency: 'Follow up promptly',
                    isUrgent: false,
                    reason: `Fasting blood sugar (${num} mg/dL) is below the 70 mg/dL normal lower limit.`,
                    nextSteps: [
                        'Consult a physician to review fasting duration, meals, or diabetes medications.',
                        'Seek immediate care if symptoms like sweating or faintness occur.'
                    ]
                }
            };
        }
        if (num >= 126) {
            return {
                unit: 'mg/dL',
                referenceRange: '70 - 100 mg/dL',
                flag: 'High',
                severity: 'Critical',
                alertLabel: 'Critical High',
                recommendation: {
                    specialty: 'Endocrinologist / Diabetologist',
                    urgency: 'Urgent — consult promptly',
                    isUrgent: true,
                    reason: `Fasting blood sugar (${num} mg/dL) is in the high/diabetic range (≥ 126 mg/dL).`,
                    nextSteps: [
                        'Schedule an urgent appointment with an Endocrinologist or Diabetologist.',
                        'Confirm with a repeat fasting glucose test or HbA1c test as advised.'
                    ]
                }
            };
        }
        if (num > 100) {
            return {
                unit: 'mg/dL',
                referenceRange: '70 - 100 mg/dL',
                flag: 'High',
                severity: 'Warning',
                alertLabel: 'Elevated (Pre-diabetic Range)',
                recommendation: {
                    specialty: 'Endocrinologist / Diabetologist',
                    urgency: 'Schedule a follow-up visit soon',
                    isUrgent: false,
                    reason: `Fasting blood sugar (${num} mg/dL) is above the normal 70–100 mg/dL range.`,
                    nextSteps: [
                        'Book a follow-up with an Endocrinologist or General Physician for an HbA1c test.',
                        'Review nutrition and daily physical activity with your doctor.'
                    ]
                }
            };
        }
        return {
            unit: 'mg/dL',
            referenceRange: '70 - 100 mg/dL',
            flag: 'Normal',
            severity: 'Normal',
            alertLabel: 'Normal',
            recommendation: {
                specialty: 'General Physician',
                urgency: 'Routine check-up only',
                isUrgent: false,
                reason: `Fasting blood sugar (${num} mg/dL) is within the healthy 70–100 mg/dL range.`,
                nextSteps: ['Continue routine annual monitoring.']
            }
        };
    }

    if (testType === 'Hemoglobin') {
        if (num < 10.0) {
            return {
                unit: 'g/dL',
                referenceRange: '13.2 - 16.6 g/dL',
                flag: 'Low',
                severity: 'Critical',
                alertLabel: 'Critical Low',
                recommendation: {
                    specialty: 'Hematologist',
                    urgency: 'Urgent — evaluate for significant anemia',
                    isUrgent: true,
                    reason: `Hemoglobin (${num} g/dL) is severely below the reference range (critical threshold < 10.0 g/dL).`,
                    nextSteps: [
                        'Consult a Hematologist promptly for iron, B12/folate, and complete blood count review.',
                        'Seek urgent care if experiencing shortness of breath, rapid heartbeat, or extreme weakness.'
                    ]
                }
            };
        }
        if (num < 13.2) {
            return {
                unit: 'g/dL',
                referenceRange: '13.2 - 16.6 g/dL',
                flag: 'Low',
                severity: 'Warning',
                alertLabel: 'Low',
                recommendation: {
                    specialty: 'Hematologist / General Physician',
                    urgency: 'Schedule a follow-up visit soon',
                    isUrgent: false,
                    reason: `Hemoglobin (${num} g/dL) is below the 13.2 g/dL lower reference limit.`,
                    nextSteps: [
                        'Discuss iron studies and dietary causes with a physician or Hematologist.',
                        'Note: reference ranges differ slightly by age and biological sex — confirm with your doctor.'
                    ]
                }
            };
        }
        if (num > 18.0) {
            return {
                unit: 'g/dL',
                referenceRange: '13.2 - 16.6 g/dL',
                flag: 'High',
                severity: 'Critical',
                alertLabel: 'Critical High',
                recommendation: {
                    specialty: 'Hematologist',
                    urgency: 'Urgent — consult promptly',
                    isUrgent: true,
                    reason: `Hemoglobin (${num} g/dL) is significantly elevated above 16.6 g/dL (> 18.0 g/dL).`,
                    nextSteps: [
                        'Consult a Hematologist promptly to rule out dehydration or elevated red cell production.',
                        'Bring your complete blood count (CBC) report to the appointment.'
                    ]
                }
            };
        }
        if (num > 16.6) {
            return {
                unit: 'g/dL',
                referenceRange: '13.2 - 16.6 g/dL',
                flag: 'High',
                severity: 'Warning',
                alertLabel: 'Elevated',
                recommendation: {
                    specialty: 'Hematologist / General Physician',
                    urgency: 'Schedule a follow-up visit soon',
                    isUrgent: false,
                    reason: `Hemoglobin (${num} g/dL) is slightly above the 13.2–16.6 g/dL reference range.`,
                    nextSteps: ['Follow up with a physician to check hydration status and repeat CBC if advised.']
                }
            };
        }
        return {
            unit: 'g/dL',
            referenceRange: '13.2 - 16.6 g/dL',
            flag: 'Normal',
            severity: 'Normal',
            alertLabel: 'Normal',
            recommendation: {
                specialty: 'General Physician',
                urgency: 'Routine check-up only',
                isUrgent: false,
                reason: `Hemoglobin (${num} g/dL) is within the normal reference range.`,
                nextSteps: ['No urgent specialist referral needed.']
            }
        };
    }

    if (testType === 'HbA1c') {
        if (num >= 6.5) {
            return {
                unit: '%',
                referenceRange: '4.0% - 5.6%',
                flag: 'High',
                severity: 'Critical',
                alertLabel: 'Critical High',
                recommendation: {
                    specialty: 'Endocrinologist / Diabetologist',
                    urgency: 'Urgent — consult promptly',
                    isUrgent: true,
                    reason: `HbA1c (${num}%) is at or above the 6.5% diabetic-range threshold.`,
                    nextSteps: [
                        'Schedule an appointment with an Endocrinologist or Diabetologist for a management plan.',
                        'Pair this result with fasting blood glucose readings during your visit.'
                    ]
                }
            };
        }
        if (num > 5.6) {
            return {
                unit: '%',
                referenceRange: '4.0% - 5.6%',
                flag: 'High',
                severity: 'Warning',
                alertLabel: 'Elevated (Pre-diabetic Range)',
                recommendation: {
                    specialty: 'Endocrinologist / Diabetologist',
                    urgency: 'Schedule a follow-up visit soon',
                    isUrgent: false,
                    reason: `HbA1c (${num}%) sits in the elevated 5.7%–6.4% range.`,
                    nextSteps: ['Review lifestyle habits and schedule a follow-up HbA1c test with your doctor.']
                }
            };
        }
        if (num < 4.0) {
            return {
                unit: '%',
                referenceRange: '4.0% - 5.6%',
                flag: 'Low',
                severity: 'Warning',
                alertLabel: 'Low',
                recommendation: {
                    specialty: 'Endocrinologist / General Physician',
                    urgency: 'Discuss result with a physician',
                    isUrgent: false,
                    reason: `HbA1c (${num}%) is below the 4.0% lower reference limit.`,
                    nextSteps: ['Discuss this low reading with an Endocrinologist or General Physician.']
                }
            };
        }
        return {
            unit: '%',
            referenceRange: '4.0% - 5.6%',
            flag: 'Normal',
            severity: 'Normal',
            alertLabel: 'Normal',
            recommendation: {
                specialty: 'General Physician',
                urgency: 'Routine check-up only',
                isUrgent: false,
                reason: `HbA1c (${num}%) is within the healthy 4.0%–5.6% range.`,
                nextSteps: ['Continue routine periodic screening.']
            }
        };
    }

    return {
        unit: 'units',
        referenceRange: 'Standard Clinical Range',
        flag: 'Normal',
        severity: 'Normal',
        alertLabel: 'Normal',
        recommendation: {
            specialty: 'General Physician',
            urgency: 'Routine check-up only',
            isUrgent: false,
            reason: 'Standard reference evaluation applied.',
            nextSteps: ['Consult a General Physician if symptoms persist.']
        }
    };
}

module.exports = { evaluateClinicalResult };