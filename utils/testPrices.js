// The lab's test price list (in taka).
// These are the same prices the commission module uses.
const TEST_PRICES = {
    'Blood Sugar': 300,
    'CBC': 500,
    'Lipid Profile': 800,
    'HbA1c': 700,
    'Dengue Test': 1200,
    'Dengue': 1200,
    'Thyroid Panel': 1500
};

// Finds the price of a test. It ignores capital letters and extra spaces,
// so "  cbc " finds "CBC". Gives back undefined when the test is not in the list.
function getTestPrice(testType) {
    const wanted = String(testType).trim().toLowerCase();
    const name = Object.keys(TEST_PRICES).find((key) => key.toLowerCase() === wanted);
    return name ? TEST_PRICES[name] : undefined;
}

module.exports = { TEST_PRICES, getTestPrice };
