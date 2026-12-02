require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const sampleRoutes = require('./routes/sampleRoutes');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173"
    }
});

app.set('io', io);

app.use(express.json());
app.use(cors());
app.use('/api/samples', sampleRoutes);
io.on('connection', (socket) => {
    console.log("Socket connected:", socket.id);

    socket.on('disconnect', () => {
        console.log("Socket disconnected:", socket.id);
    });
});

// Connect using the hidden environment variable
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("Connected to PrimeLab MongoDB Database"))
    .catch(err => console.log("Database connection error:", err));

// Schema
const Inventory = mongoose.model('Inventory', new mongoose.Schema({
    itemName: String,
    batchNo: String,
    quantity: Number,
    expiryDate: String
}));

// Feature 01

app.post('/api/inventory/deduct', async (req, res) => {
    try {
        const { itemName, amountUsed } = req.body;
        const updatedItem = await Inventory.findOneAndUpdate(
            { itemName: itemName },
            { $inc: { quantity: -amountUsed } }, 
            { new: true }
        );
        res.status(200).json({ message: "Stock deducted successfully", updatedItem });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Feature 02: Closed-Loop Restock Verification

app.post('/api/inventory/restock', async (req, res) => {
    try {
        const { itemName, receivedQuantity, isManagerApproved } = req.body;
        if (!isManagerApproved) return res.status(403).json({ message: "Manager approval required" });

        const restockedItem = await Inventory.findOneAndUpdate(
            { itemName: itemName },
            { $inc: { quantity: receivedQuantity } }, 
            { new: true }
        );
        res.status(200).json({ message: "Restock verified and inventory updated", restockedItem });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Temporary Route to Insert Fake Data
app.post('/api/seed-inventory', async (req, res) => {
    await Inventory.create([
        { itemName: "Glucose reagent", batchNo: "GL-88213", quantity: 100, expiryDate: "14 Mar 2027" },
        { itemName: "CBC diluent", batchNo: "CD-10806", quantity: 50, expiryDate: "02 Feb 2027" }
    ]);
    res.json({ message: "Inventory seeded!" });
});

server.listen(1631, () => console.log(`Server running on port 1631`));