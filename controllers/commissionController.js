const mongoose = require('mongoose');
const Doctor = require('../models/Doctor');
const CommissionEntry = require('../models/CommissionEntry');

// Default test prices. If Moumita sends a testPrice, that price is used instead.
const TEST_PRICES = {
    'Blood Sugar': 300,
    'CBC': 500,
    'Lipid Profile': 800,
    'HbA1c': 700,
    'Dengue Test': 1200,
    'Dengue': 1200,
    'Thyroid Panel': 1500
};

// Every API answers in the same shape (Playbook rule):
// { success: true/false, message: "...", data: {...} }
function sendResponse(res, statusCode, success, message, data) {
    return res.status(statusCode).json({ success, message, data: data || null });
}

// Round money to 2 decimal places (e.g. 37.5)
function round2(number) {
    return Math.round(number * 100) / 100;
}

// Add up all "Owed" entries of one doctor and save the total on the doctor.
// (Re-adding from the entries each time keeps the money exact.)
async function recalculateOwed(doctorId) {
    const owedEntries = await CommissionEntry.find({ doctorId, status: 'Owed' });
    let total = 0;
    owedEntries.forEach((entry) => {
        total += entry.commissionAmount;
    });
    return Doctor.findByIdAndUpdate(doctorId, { owedCommission: round2(total) }, { returnDocument: 'after' });
}

// ---------- DOCTORS ----------

// POST /api/doctors/seed  -> adds 3 sample doctors (only if there are none yet)
async function seedDoctors(req, res) {
    try {
        const count = await Doctor.countDocuments();
        if (count > 0) {
            const doctors = await Doctor.find().sort({ createdAt: 1 });
            return sendResponse(res, 200, true, 'Doctors already exist. Nothing added.', { doctors });
        }
        const doctors = await Doctor.insertMany([
            { doctorName: 'Dr. Rahman', specialty: 'Medicine', commissionPercent: 10 },
            { doctorName: 'Dr. Nusrat', specialty: 'Pathology', commissionPercent: 8 },
            { doctorName: 'Dr. Karim', specialty: 'Cardiology', commissionPercent: 12 }
        ]);
        return sendResponse(res, 201, true, 'Sample doctors added.', { doctors });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/doctors
async function addDoctor(req, res) {
    try {
        const { doctorName, specialty, commissionPercent } = req.body || {};
        if (!doctorName) {
            return sendResponse(res, 400, false, 'doctorName is required.');
        }
        const doctor = await Doctor.create({ doctorName, specialty, commissionPercent });
        return sendResponse(res, 201, true, 'Doctor added.', { doctor });
    } catch (error) {
        if (error.name === 'ValidationError') {
            return sendResponse(res, 400, false, error.message);
        }
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/doctors
async function getDoctors(req, res) {
    try {
        const doctors = await Doctor.find().sort({ createdAt: 1 });
        return sendResponse(res, 200, true, 'Doctors found.', { doctors });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/doctors/:doctorId
async function getDoctor(req, res) {
    try {
        const { doctorId } = req.params;
        if (!mongoose.isValidObjectId(doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not valid.');
        }
        const doctor = await Doctor.findById(doctorId);
        if (!doctor) {
            return sendResponse(res, 404, false, 'Doctor not found.');
        }
        return sendResponse(res, 200, true, 'Doctor found.', { doctor });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/doctors/:doctorId  -> change name / specialty / commissionPercent
async function updateDoctor(req, res) {
    try {
        const { doctorId } = req.params;
        if (!mongoose.isValidObjectId(doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not valid.');
        }
        const body = req.body || {};
        const changes = {};
        ['doctorName', 'specialty', 'commissionPercent'].forEach((field) => {
            if (body[field] !== undefined) {
                changes[field] = body[field];
            }
        });
        const doctor = await Doctor.findByIdAndUpdate(doctorId, changes, {
            returnDocument: 'after',
            runValidators: true
        });
        if (!doctor) {
            return sendResponse(res, 404, false, 'Doctor not found.');
        }
        return sendResponse(res, 200, true, 'Doctor updated.', { doctor });
    } catch (error) {
        if (error.name === 'ValidationError') {
            return sendResponse(res, 400, false, error.message);
        }
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/doctors/:doctorId/ledger  -> the doctor + all entries + totals
async function getDoctorLedger(req, res) {
    try {
        const { doctorId } = req.params;
        if (!mongoose.isValidObjectId(doctorId)) {
            return sendResponse(res, 400, false, 'doctorId is not valid.');
        }
        const doctor = await Doctor.findById(doctorId);
        if (!doctor) {
            return sendResponse(res, 404, false, 'Doctor not found.');
        }
        const entries = await CommissionEntry.find({ doctorId }).sort({ createdAt: -1 });

        let totalOwed = 0;
        let totalPaid = 0;
        entries.forEach((entry) => {
            if (entry.status === 'Paid') {
                totalPaid += entry.commissionAmount;
            } else {
                totalOwed += entry.commissionAmount;
            }
        });

        return sendResponse(res, 200, true, 'Doctor ledger found.', {
            doctor,
            totalOwed: round2(totalOwed),
            totalPaid: round2(totalPaid),
            entries
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// ---------- COMMISSIONS ----------

// Find the default price of a test. Capital letters do not matter ("cbc" = "CBC").
function getTestPrice(testType) {
    const wanted = String(testType).trim().toLowerCase();
    const name = Object.keys(TEST_PRICES).find((key) => key.toLowerCase() === wanted);
    return name ? TEST_PRICES[name] : undefined;
}

// Saves ONE commission entry and updates what we owe the doctor.
// Used by both "log" (one sample) and "sync" (all completed samples).
// It gives back { ok: true, entry, doctor } or { ok: false, statusCode, message }.
async function addCommission({ sampleId, doctorId, patientId, testType, testPrice }) {
    if (!sampleId || !doctorId || !testType) {
        return { ok: false, statusCode: 400, message: 'sampleId, doctorId and testType are required.' };
    }
    if (!mongoose.isValidObjectId(doctorId)) {
        return { ok: false, statusCode: 400, message: 'doctorId is not valid.' };
    }

    const doctor = await Doctor.findById(doctorId);
    if (!doctor) {
        return { ok: false, statusCode: 404, message: 'Doctor not found.' };
    }

    const alreadyLogged = await CommissionEntry.findOne({ sampleId });
    if (alreadyLogged) {
        return { ok: false, statusCode: 409, message: 'Commission for this sample is already logged.' };
    }

    // Use the price that was sent, otherwise look it up in the price list.
    let price = getTestPrice(testType);
    if (testPrice !== undefined && testPrice !== null && testPrice !== '') {
        price = Number(testPrice);
    }
    if (price === undefined || Number.isNaN(price) || price < 0) {
        return { ok: false, statusCode: 400, message: 'No valid price for "' + testType + '". Please send testPrice.' };
    }

    const commissionAmount = round2((price * doctor.commissionPercent) / 100);

    try {
        const entry = await CommissionEntry.create({
            doctorId,
            sampleId,
            patientId,
            testType,
            testPrice: price,
            commissionPercent: doctor.commissionPercent,
            commissionAmount
        });

        // Update what we owe the doctor.
        const updatedDoctor = await recalculateOwed(doctorId);
        return { ok: true, entry, doctor: updatedDoctor };
    } catch (error) {
        // Two requests for the same sampleId at the same time
        if (error.code === 11000) {
            return { ok: false, statusCode: 409, message: 'Commission for this sample is already logged.' };
        }
        throw error;
    }
}

// POST /api/commissions/log
// Logs the commission for ONE completed sample.
// Body: { sampleId, doctorId, patientId, testType, testPrice (optional) }
async function logCommission(req, res) {
    try {
        const result = await addCommission(req.body || {});
        if (!result.ok) {
            return sendResponse(res, result.statusCode, false, result.message);
        }
        return sendResponse(res, 201, true, 'Commission logged.', { entry: result.entry, doctor: result.doctor });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// POST /api/commissions/sync
// Looks at ALL samples with status "Completed" (Moumita's module) and logs the
// commission for every sample that is not logged yet.
// We only READ her samples. We never change them (Playbook rule).
async function syncCompletedSamples(req, res) {
    try {
        const samples = await mongoose.connection
            .collection('samples')
            .find({ status: 'Completed' })
            .toArray();

        const logged = [];
        const skipped = [];

        for (const sample of samples) {
            const sampleId = sample.sampleId;

            // Already logged before: nothing to do.
            const alreadyLogged = await CommissionEntry.findOne({ sampleId });
            if (alreadyLogged) {
                continue;
            }

            if (!sample.doctorId) {
                skipped.push({ sampleId, reason: 'This sample has no doctorId.' });
                continue;
            }

            const result = await addCommission({
                sampleId,
                doctorId: String(sample.doctorId),
                patientId: sample.patientId,
                testType: sample.testType,
                testPrice: sample.testPrice
            });

            if (result.ok) {
                logged.push(result.entry);
            } else {
                skipped.push({ sampleId, reason: result.message });
            }
        }

        const message = 'Sync finished. ' + logged.length + ' logged, ' + skipped.length + ' skipped.';
        return sendResponse(res, 200, true, message, {
            loggedCount: logged.length,
            skippedCount: skipped.length,
            logged,
            skipped
        });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// GET /api/commissions?doctorId=...&status=Owed
async function getCommissions(req, res) {
    try {
        const filter = {};
        if (req.query.doctorId) {
            if (!mongoose.isValidObjectId(req.query.doctorId)) {
                return sendResponse(res, 400, false, 'doctorId is not valid.');
            }
            filter.doctorId = req.query.doctorId;
        }
        if (req.query.status) {
            filter.status = req.query.status;
        }
        const entries = await CommissionEntry.find(filter).sort({ createdAt: -1 });
        return sendResponse(res, 200, true, 'Commission entries found.', { entries });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

// PUT /api/commissions/:entryId/pay  -> mark one entry as Paid
async function payCommission(req, res) {
    try {
        const { entryId } = req.params;
        if (!mongoose.isValidObjectId(entryId)) {
            return sendResponse(res, 400, false, 'entryId is not valid.');
        }
        const entry = await CommissionEntry.findById(entryId);
        if (!entry) {
            return sendResponse(res, 404, false, 'Commission entry not found.');
        }
        if (entry.status === 'Paid') {
            return sendResponse(res, 409, false, 'This commission is already paid.');
        }

        entry.status = 'Paid';
        entry.paidAt = new Date();
        await entry.save();

        // Update what we owe the doctor.
        const doctor = await recalculateOwed(entry.doctorId);

        return sendResponse(res, 200, true, 'Commission marked as paid.', { entry, doctor });
    } catch (error) {
        return sendResponse(res, 500, false, error.message);
    }
}

module.exports = {
    seedDoctors,
    addDoctor,
    getDoctors,
    getDoctor,
    updateDoctor,
    getDoctorLedger,
    logCommission,
    syncCompletedSamples,
    getCommissions,
    payCommission
};
