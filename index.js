require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// Module 1 - Real-time Status Sync (Moumita)
app.use('/api/samples', require('./routes/sampleRoutes'));

// Module 1 - Doctor Commission Calculator (Argha)
app.use('/api', require('./routes/commissionRoutes'));

// Connect to MongoDB database
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("Connected to PrimeLab MongoDB Database"))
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
app.listen(1631, () => console.log(`Server running on port 1631`));