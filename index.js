require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const { registerSocketHandlers } = require('./socket/registerSocketHandlers');
const { startExpiryCron } = require('./utils/expiryCron');

const app = express();
const server = http.createServer(app);

// Real-time updates for the sample tracker (Moumita)
const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173"
    }
});
app.set('io', io);

app.use(express.json());
app.use(cors());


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

// Running the server using port 1631
server.listen(1631, () => console.log(`Server running on port 1631`));