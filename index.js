require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const { registerSocketHandlers } = require('./socket/registerSocketHandlers');
const { startExpiryCron } = require('./utils/expiryCron');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Shared CORS allowlist for both Express and Socket.IO
// Supports comma-separated URLs in FRONTEND_URL plus local Vite dev server
const allowedOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
if (process.env.FRONTEND_URL) {
    const configuredOrigins = process.env.FRONTEND_URL.split(',');
    for (let i = 0; i < configuredOrigins.length; i++) {
        const cleanedOrigin = configuredOrigins[i].trim().replace(/\/+$/, '');
        if (cleanedOrigin && !allowedOrigins.includes(cleanedOrigin)) {
            allowedOrigins.push(cleanedOrigin);
        }
    }
}

function checkCorsOrigin(origin, callback) {
    // Allow non-browser requests (health checks, curl, PowerShell, gateway callbacks)
    if (!origin) {
        return callback(null, true);
    }
    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
    }
    return callback(null, false);
}

// Real-time updates for the sample tracker (Moumita)
const io = new Server(server, {
    cors: {
        origin: checkCorsOrigin,
        methods: ['GET', 'POST'],
        credentials: true
    }
});
app.set('io', io);

app.use(express.json());
app.use(cors({
    origin: checkCorsOrigin,
    credentials: true
}));

// Health check endpoint for hosting providers and live verification
app.get('/api/health', (req, res) => {
    const dbStateMap = {
        0: 'disconnected',
        1: 'connected',
        2: 'connecting',
        3: 'disconnecting'
    };
    const readyState = mongoose.connection.readyState;
    res.status(readyState === 1 ? 200 : 503).json({
        ok: readyState === 1,
        service: 'PrimeLab API',
        database: dbStateMap[readyState] || 'unknown'
    });
});

// Authentication and role bassed access
app.use('/api/auth', require('./routes/authRoutes'));

// Module 1 - Real-time Status Sync (Moumita)
app.use('/api/samples', require('./routes/sampleRoutes'));

// Module 2 - Smart Input Forms (Moumita)
app.use('/api/smart-forms', require('./routes/smartFormRoutes'));

// Module 1 - Doctor Commission Calculator (Argha)
app.use('/api', require('./routes/commissionRoutes'));

// Module 2 - Smart Billing & Discounts (Argha)
app.use('/api', require('./routes/billRoutes'));

// Module 3 - online payment (Stripe cards or SSLCommerz), QR pay link, refunds (Argha)
app.use('/api', require('./routes/paymentRoutes'));

// Module 3 - Revenue dashboard and Security dashboard (Argha)
app.use('/api', require('./routes/dashboardRoutes'));

// Module 1 &2 Graphs and QR report verification
app.use('/api/graphs', require('./routes/graphRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));

// Module 3 - PrimeLab Connect & Home Blood Collection (Moumita)
app.use('/api/connect', require('./routes/chatRoutes'));
app.use('/api/home-collection', require('./routes/homeCollectionRoutes'));

// Supplier Portal & Order Fulfillment (Mushroor)
app.use('/api/supplier', require('./routes/supplierRoutes'));

registerSocketHandlers(io);

// Connect to MongoDB database
mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log("Connected to PrimeLab MongoDB Database");
        startExpiryCron();
    })
    .catch(err => console.log("Database connection error:", err));

// isolated routes (Mushroor Module 1)
const inventoryRoutes = require('./routes/inventoryRoutes');
app.use('/api/inventory', inventoryRoutes);

// Temporary route using fake data to test
const Inventory = require('./models/Inventory');
app.post('/api/seed-inventory', async (req, res) => {
    try {
        await Inventory.deleteMany({}); // Clears old data to prevent duplicate key errors
        await Inventory.create([
            { itemName: "Glucose reagent", batchNo: "GL-88213", quantity: 100, expiryDate: "14 Mar 2027" },
            { itemName: "CBC diluent", batchNo: "CD-10806", quantity: 50, expiryDate: "02 Feb 2027" }
        ]);
        res.json({ message: "Inventory seeded!" });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Running the server using injected PORT (hosts) or 1631 locally
const PORT = process.env.PORT || 1631;
server.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));