require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// Connect to MongoDB Atlas securely
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("Connected to PrimeLab MongoDB Database"))
    .catch(err => console.log("Database connection error:", err));

// Import and use your specific isolated routes
const inventoryRoutes = require('./routes/inventoryRoutes');
app.use('/api/inventory', inventoryRoutes);

// Temporary Route to Insert Fake Data (so you can test deductions)
const Inventory = require('./models/Inventory');
app.post('/api/seed-inventory', async (req, res) => {
    await Inventory.create([
        { itemName: "Glucose reagent", batchNo: "GL-88213", quantity: 100, expiryDate: "14 Mar 2027" },
        { itemName: "CBC diluent", batchNo: "CD-10806", quantity: 50, expiryDate: "02 Feb 2027" }
    ]);
    res.json({ message: "Inventory seeded!" });
});

// Run server on your specific port
app.listen(1631, () => console.log(`Server running on port 1631`));