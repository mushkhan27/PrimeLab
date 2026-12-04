const express = require('express');
const router = express.Router();
const Inventory = require('../models/Inventory');

// Feature 01 (Module 1): Usage-Based Auto-Deduction
// Endpoint: POST /api/inventory/deduct
router.post('/deduct', async (req, res) => {
    try {
        const { itemName, amountUsed } = req.body;
        
        const updatedItem = await Inventory.findOneAndUpdate(
            { itemName: itemName },
            { $inc: { quantity: -amountUsed } }, 
            { returnDocument: 'after' } 
        );

        if (!updatedItem) {
            return res.status(404).json({ success: false, message: "Item not found in inventory" });
        }

        res.status(200).json({ 
            success: true, 
            message: "Stock deducted successfully", 
            data: updatedItem 
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;