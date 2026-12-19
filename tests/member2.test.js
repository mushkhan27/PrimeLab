const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const JWT_SECRET = process.env.JWT_SECRET || 'primelab_cse471_secret_key';

function signTestToken(user) {
    return jwt.sign(
        {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            badgeOrPatientId: user.badgeOrPatientId || ''
        },
        JWT_SECRET,
        { expiresIn: '1h' }
    );
}

// ---------- 1. Automatic Sample ID & Concurrency Tests ----------

test('Sample ID generator produces timezone-aware PL-YYYYMMDD-XXXX sequential IDs', async () => {
    const Counter = require('../models/Counter');
    const { generateSampleId, getDateKey } = require('../services/sampleIdService');

    const origFindOneAndUpdate = Counter.findOneAndUpdate;
    let seq = 0;
    Counter.findOneAndUpdate = async () => {
        seq += 1;
        return { _id: 'mock', seq };
    };

    try {
        const fixedDate = new Date('2026-12-18T10:00:00Z');
        const expectedDateKey = getDateKey(fixedDate, 'Asia/Dhaka');
        const results = await Promise.all([
            generateSampleId(fixedDate),
            generateSampleId(fixedDate),
            generateSampleId(fixedDate),
            generateSampleId(fixedDate),
            generateSampleId(fixedDate)
        ]);
        assert.deepEqual(results, [
            `PL-${expectedDateKey}-0001`,
            `PL-${expectedDateKey}-0002`,
            `PL-${expectedDateKey}-0003`,
            `PL-${expectedDateKey}-0004`,
            `PL-${expectedDateKey}-0005`
        ]);
    } finally {
        Counter.findOneAndUpdate = origFindOneAndUpdate;
    }
});

test('Sample service retries on 11000 duplicate sampleId and succeeds', async () => {
    const Counter = require('../models/Counter');
    const Sample = require('../models/Sample');
    const { createSampleRecord } = require('../services/sampleService');

    const origCounter = Counter.findOneAndUpdate;
    const origCreate = Sample.create;

    let seq = 0;
    Counter.findOneAndUpdate = async () => ({ _id: 'c', seq: ++seq });

    let attempts = 0;
    Sample.create = async (doc) => {
        attempts += 1;
        if (attempts === 1) {
            const dupErr = new Error('E11000 duplicate key error collection: sampleId');
            dupErr.code = 11000;
            dupErr.keyPattern = { sampleId: 1 };
            throw dupErr;
        }
        return { ...doc, _id: new mongoose.Types.ObjectId(), status: 'Collected' };
    };

    try {
        const doctorId = new mongoose.Types.ObjectId();
        const created = await createSampleRecord({
            patientId: 'P-100',
            patientName: 'Test Patient',
            testType: 'CBC Test',
            doctorId
        });
        assert.equal(attempts, 2);
        assert.match(created.sampleId, /^PL-\d{8}-0002$/);
    } finally {
        Counter.findOneAndUpdate = origCounter;
        Sample.create = origCreate;
    }
});

test('Sample API rejects unauthenticated, patient creation, and manual sampleId', async () => {
    const Sample = require('../models/Sample');
    const Counter = require('../models/Counter');
    const sampleRoutes = require('../routes/sampleRoutes');

    const origFind = Sample.find;
    const origCreate = Sample.create;
    const origCounter = Counter.findOneAndUpdate;

    Sample.find = () => ({ sort: async () => [{ sampleId: 'PL-20261218-0001', patientId: 'P-1940' }] });
    let seq = 10;
    Counter.findOneAndUpdate = async () => ({ _id: 'c', seq: ++seq });
    Sample.create = async (doc) => ({ ...doc, _id: 's1', status: 'Collected' });

    const app = express();
    app.use(express.json());
    app.set('io', { to: () => ({ emit: () => {} }) });
    app.use('/api/samples', sampleRoutes);

    const server = app.listen(0);
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    try {
        const unauthRes = await fetch(`${base}/api/samples`);
        assert.equal(unauthRes.status, 401);

        const patientToken = signTestToken({
            id: 'u-pat',
            name: 'Pat',
            email: 'p@test.com',
            role: 'Patient',
            badgeOrPatientId: 'P-1940'
        });
        const patCreate = await fetch(`${base}/api/samples`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patientToken}` },
            body: JSON.stringify({
                patientId: 'P-1940',
                patientName: 'Pat',
                testType: 'CBC Test',
                doctorId: new mongoose.Types.ObjectId().toString()
            })
        });
        assert.equal(patCreate.status, 403);

        const techToken = signTestToken({
            id: 'u-tech',
            name: 'Tech',
            email: 't@test.com',
            role: 'Technician'
        });
        const manualIdRes = await fetch(`${base}/api/samples`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${techToken}` },
            body: JSON.stringify({
                sampleId: 'MANUAL-999',
                patientId: 'P-1940',
                patientName: 'Pat',
                testType: 'CBC Test',
                doctorId: new mongoose.Types.ObjectId().toString()
            })
        });
        assert.equal(manualIdRes.status, 400);

        const autoRes = await fetch(`${base}/api/samples`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${techToken}` },
            body: JSON.stringify({
                patientId: 'P-1940',
                patientName: 'Pat',
                testType: 'CBC Test',
                doctorId: new mongoose.Types.ObjectId().toString()
            })
        });
        assert.equal(autoRes.status, 201);
        const autoJson = await autoRes.json();
        assert.match(autoJson.data.sampleId, /^PL-\d{8}-0011$/);
    } finally {
        Sample.find = origFind;
        Sample.create = origCreate;
        Counter.findOneAndUpdate = origCounter;
        server.close();
    }
});

// ---------- 2. Database-Driven Templates, Validation & Migration Tests ----------

test('Idempotent migration preserves existing customized templates', async () => {
    const TestTemplate = require('../models/TestTemplate');
    const { migrateTestTemplates } = require('../scripts/migrateTestTemplates');

    const origFindOne = TestTemplate.findOne;
    const origCreate = TestTemplate.create;

    const store = new Map([['CBC', { testCode: 'CBC', testName: 'Custom CBC', version: 4 }]]);
    TestTemplate.findOne = async ({ testCode }) => store.get(testCode) || null;
    TestTemplate.create = async (doc) => {
        store.set(doc.testCode, doc);
        return doc;
    };

    try {
        const firstRun = await migrateTestTemplates({ logger: { log: () => {} } });
        assert.equal(firstRun.inserted, 5);
        assert.equal(firstRun.skipped, 1);
        assert.equal(store.get('CBC').version, 4);

        const secondRun = await migrateTestTemplates({ logger: { log: () => {} } });
        assert.equal(secondRun.inserted, 0);
        assert.equal(secondRun.skipped, 6);
    } finally {
        TestTemplate.findOne = origFindOne;
        TestTemplate.create = origCreate;
    }
});

test('Template validation separates entry limits from abnormal reference flags & runs safe calculations', () => {
    const {
        validateAndNormalizeTemplate,
        validateAndSanitizeResults
    } = require('../utils/templateValidation');
    const { computeCalculationValue } = require('../utils/calculationRegistry');

    const tplCheck = validateAndNormalizeTemplate({
        testCode: 'LFT',
        testName: 'Liver Function Test',
        category: 'Biochemistry',
        sampleType: 'Serum',
        parameters: [
            {
                key: 'bilirubin',
                label: 'Total Bilirubin',
                inputType: 'number',
                unit: 'mg/dL',
                referenceMin: 0.2,
                referenceMax: 1.2,
                validMin: 0.01,
                validMax: 50,
                required: true
            },
            {
                key: 'appearance',
                label: 'Serum Appearance',
                inputType: 'select',
                options: ['Clear', 'Icteric', 'Hemolyzed'],
                normalValues: ['Clear'],
                required: true
            }
        ]
    });
    assert.equal(tplCheck.ok, true);

    // Clinically abnormal (3.5 > 1.2) but within valid entry bounds (0.01 - 50) -> accepted with High flag
    const abnormalResult = validateAndSanitizeResults(
        tplCheck.data,
        { bilirubin: 3.5, appearance: 'Icteric' },
        { isDraft: false }
    );
    assert.equal(abnormalResult.ok, true);
    assert.equal(abnormalResult.abnormalFlags.length, 2);
    assert.equal(abnormalResult.abnormalFlags[0].flag, 'High');
    assert.equal(abnormalResult.abnormalFlags[1].flag, 'Icteric');

    // Beyond physiological entry bound (99 > 50) -> rejected
    const invalidLimit = validateAndSanitizeResults(
        tplCheck.data,
        { bilirubin: 99, appearance: 'Clear' },
        { isDraft: false }
    );
    assert.equal(invalidLimit.ok, false);

    // Safe calculation registry (ADAG formula)
    assert.equal(computeCalculationValue('hba1c_eag', { hba1cLevel: 6.5 }), 140);
});

// ---------- 3. PrimeLab Connect Security & Idempotency Tests ----------

test('PrimeLab Connect enforces conversation ownership, rate limiting, and Socket.io JWT auth', async () => {
    const Conversation = require('../models/Conversation');
    const Message = require('../models/Message');
    const { persistAndBroadcastMessage } = require('../services/chatService');
    const { authenticateSocket } = require('../socket/socketAuth');
    const { checkRateLimit } = require('../middleware/rateLimiter');

    const patientOwnerId = new mongoose.Types.ObjectId();
    const otherPatientId = new mongoose.Types.ObjectId();
    const convId = new mongoose.Types.ObjectId();

    const origConvFindById = Conversation.findById;
    const origMsgFindOne = Message.findOne;
    const origMsgCreate = Message.create;

    const convDoc = {
        _id: convId,
        patientUserId: patientOwnerId,
        status: 'Open',
        unreadByPatient: 0,
        unreadByStaff: 0,
        save: async () => convDoc
    };
    Conversation.findById = async (id) => (String(id) === String(convId) ? convDoc : null);

    let createdCount = 0;
    const savedMsg = { _id: new mongoose.Types.ObjectId(), content: 'Hello lab', createdAt: new Date() };
    Message.findOne = async ({ clientMessageId }) =>
        createdCount > 0 && clientMessageId === 'cid-1' ? savedMsg : null;
    Message.create = async (doc) => {
        createdCount += 1;
        return { ...doc, ...savedMsg };
    };

    try {
        // Unauthorized other patient is rejected with 403
        await assert.rejects(
            () =>
                persistAndBroadcastMessage({
                    conversationId: convId,
                    user: { id: otherPatientId, name: 'Other', role: 'Patient' },
                    content: 'Snooping'
                }),
            (err) => err.statusCode === 403
        );

        // Authorized patient sends message & duplicate clientMessageId is deduplicated
        const first = await persistAndBroadcastMessage({
            conversationId: convId,
            user: { id: patientOwnerId, name: 'Owner Pat', role: 'Patient' },
            content: 'Hello lab',
            clientMessageId: 'cid-1'
        });
        assert.equal(first.deduplicated, false);

        const second = await persistAndBroadcastMessage({
            conversationId: convId,
            user: { id: patientOwnerId, name: 'Owner Pat', role: 'Patient' },
            content: 'Hello lab',
            clientMessageId: 'cid-1'
        });
        assert.equal(second.deduplicated, true);
        assert.equal(createdCount, 1);

        // Socket.io auth rejects missing token and accepts valid JWT
        await new Promise((resolve) => {
            authenticateSocket({ handshake: {} }, (err) => {
                assert.ok(err instanceof Error);
                resolve();
            });
        });

        const validToken = signTestToken({ id: 'u1', name: 'Staff', role: 'Technician' });
        await new Promise((resolve) => {
            const fakeSocket = { handshake: { auth: { token: validToken } } };
            authenticateSocket(fakeSocket, (err) => {
                assert.equal(err, undefined);
                assert.equal(fakeSocket.user.role, 'Technician');
                resolve();
            });
        });

        // Rate limiter blocks burst beyond limit
        const key = `test-rl-${Date.now()}`;
        assert.equal(checkRateLimit(key, 2, 10000).allowed, true);
        assert.equal(checkRateLimit(key, 2, 10000).allowed, true);
        assert.equal(checkRateLimit(key, 2, 10000).allowed, false);
    } finally {
        Conversation.findById = origConvFindById;
        Message.findOne = origMsgFindOne;
        Message.create = origMsgCreate;
    }
});

// ---------- 4. Home Collection Workflow, Maps Fallback & Idempotent Sample Registration ----------

test('Home Collection enforces controlled status workflow and idempotent sample creation', async () => {
    const Counter = require('../models/Counter');
    const Sample = require('../models/Sample');
    const {
        canTransitionStatus,
        registerSamplesForCompletedCollection
    } = require('../services/homeCollectionService');
    const { computeDrivingRoute } = require('../services/googleMapsService');

    assert.equal(canTransitionStatus('Requested', 'Confirmed', 'Technician').ok, true);
    assert.equal(canTransitionStatus('Requested', 'Collected', 'Technician').ok, false);
    assert.equal(canTransitionStatus('Requested', 'Confirmed', 'Patient').ok, false);
    assert.equal(canTransitionStatus('Requested', 'Cancelled', 'Patient').ok, true);

    const origCounter = Counter.findOneAndUpdate;
    const origCreate = Sample.create;

    let seq = 50;
    Counter.findOneAndUpdate = async () => ({ _id: 'c', seq: ++seq });
    const createdSampleDocs = [];
    Sample.create = async (doc) => {
        createdSampleDocs.push(doc);
        return { ...doc, _id: new mongoose.Types.ObjectId(), status: 'Collected' };
    };

    try {
        const booking = {
            _id: new mongoose.Types.ObjectId(),
            patientId: 'P-1940',
            patientName: 'Raisha',
            doctorId: new mongoose.Types.ObjectId(),
            selectedTests: ['CBC Test', 'Blood Sugar'],
            linkedSamples: [],
            samplesRegistered: false,
            save: async () => booking
        };

        const first = await registerSamplesForCompletedCollection(booking, null);
        assert.equal(first.createdSamples.length, 2);
        assert.equal(booking.samplesRegistered, true);
        assert.equal(booking.linkedSamples.length, 2);

        // Retrying completion does not create duplicate samples
        const second = await registerSamplesForCompletedCollection(booking, null);
        assert.equal(second.alreadyRegistered, true);
        assert.equal(createdSampleDocs.length, 2);

// Google Maps service handles missing server key gracefully without inventing distances
     const prevKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
     const prevProvider = process.env.MAP_PROVIDER;
     delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
     process.env.MAP_PROVIDER = 'google';
     let route;
     try {
         route = await computeDrivingRoute({
             destinationAddress: 'Dhanmondi 27, Dhaka',
             destinationLat: 23.7509,
             destinationLng: 90.3761
         });
     } finally {
         if (prevKey !== undefined) process.env.GOOGLE_MAPS_SERVER_API_KEY = prevKey;
         if (prevProvider !== undefined) process.env.MAP_PROVIDER = prevProvider;
         else delete process.env.MAP_PROVIDER;
     }
        assert.equal(route.available, false);
        assert.equal(route.distanceMeters, undefined);
        assert.match(route.externalDirectionsUrl, /^https:\/\/www\.google\.com\/maps\/dir\/\?/);
    } finally {
        Counter.findOneAndUpdate = origCounter;
        Sample.create = origCreate;
    }
});

// ---------- 5. Smart Forms API RBAC, Versioning & Snapshot Preservation ----------

test('Smart Forms API enforces admin-only templates, blocks referenced deletion, and scopes patient reports', async () => {
    const TestTemplate = require('../models/TestTemplate');
    const LabReport = require('../models/LabReport');
    const Sample = require('../models/Sample');
    const smartFormRoutes = require('../routes/smartFormRoutes');

    const origTplFindOne = TestTemplate.findOne;
    const origTplCreate = TestTemplate.create;
    const origTplFind = TestTemplate.find;
    const origRepExists = LabReport.exists;
    const origRepFind = LabReport.find;
    const origSampleExists = Sample.exists;

    const templatesStore = new Map();
    TestTemplate.findOne = async (query) => {
        if (query?.testCode) return templatesStore.get(query.testCode) || null;
        for (const tpl of templatesStore.values()) {
            if (query?.$or?.some((cond) => cond.testName?.test?.(tpl.testName))) return tpl;
        }
        return null;
    };
    TestTemplate.create = async (doc) => {
        const created = { ...doc, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
        templatesStore.set(created.testCode, created);
        return created;
    };
    TestTemplate.find = () => ({ sort: () => ({ lean: async () => Array.from(templatesStore.values()) }) });
    LabReport.exists = async () => true;
    Sample.exists = async () => false;

    let capturedFilter = null;
    LabReport.find = (filter) => {
        capturedFilter = filter;
        return { sort: () => ({ lean: async () => [] }) };
    };

    const app = express();
    app.use(express.json());
    app.use('/api/smart-forms', smartFormRoutes);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
        const techToken = signTestToken({ id: 't1', name: 'Tech', role: 'Technician' });
        const mgrToken = signTestToken({ id: 'm1', name: 'Mgr', role: 'Manager' });
        const patToken = signTestToken({
            id: 'p1',
            name: 'Pat',
            role: 'Patient',
            badgeOrPatientId: 'P-1940'
        });

        // Technician cannot create template
        const techCreate = await fetch(`${base}/api/smart-forms/templates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${techToken}` },
            body: JSON.stringify({
                testCode: 'CRP',
                testName: 'C-Reactive Protein',
                category: 'Serology',
                sampleType: 'Serum',
                parameters: [{ key: 'crp', label: 'CRP', inputType: 'number', referenceMin: 0, referenceMax: 5 }]
            })
        });
        assert.equal(techCreate.status, 403);

        // Manager creates new template
        const mgrCreate = await fetch(`${base}/api/smart-forms/templates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgrToken}` },
            body: JSON.stringify({
                testCode: 'CRP',
                testName: 'C-Reactive Protein',
                category: 'Serology',
                sampleType: 'Serum',
                parameters: [{ key: 'crp', label: 'CRP', inputType: 'number', referenceMin: 0, referenceMax: 5 }]
            })
        });
        assert.equal(mgrCreate.status, 201);

        // Referenced template deletion is blocked with 409
        const delRes = await fetch(`${base}/api/smart-forms/templates/CRP`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${mgrToken}` }
        });
        assert.equal(delRes.status, 409);

        // Patient report listing is strictly scoped to Submitted + their own patientId
        const patReports = await fetch(`${base}/api/smart-forms/reports`, {
            headers: { Authorization: `Bearer ${patToken}` }
        });
        assert.equal(patReports.status, 200);
        assert.equal(capturedFilter.patientId, 'P-1940');
        assert.equal(capturedFilter.status, 'Submitted');
    } finally {
        TestTemplate.findOne = origTplFindOne;
        TestTemplate.create = origTplCreate;
        TestTemplate.find = origTplFind;
        LabReport.exists = origRepExists;
        LabReport.find = origRepFind;
        Sample.exists = origSampleExists;
        server.close();
    }
});
