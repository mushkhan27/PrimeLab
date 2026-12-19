const nodemailer = require('nodemailer');
const PDFDocument = require('pdfkit');

// Cache one Ethereal test account per server run so demos stay fast
let cachedTransporter = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function getEtherealTransporter() {
    if (cachedTransporter) return cachedTransporter;

    const testAccount = await nodemailer.createTestAccount();
    cachedTransporter = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
            user: testAccount.user,
            pass: testAccount.pass
        }
    });

    console.log(`Ethereal test inbox ready: ${testAccount.user}`);
    return cachedTransporter;
}

// 1. Build a clean Purchase Order PDF directly in memory
function generatePurchaseOrderPdf(po) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50, size: 'A4' });
        const chunks = [];

        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        // Header banner
        doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f766e').text('PrimeLab Central Diagnostic Lab', 50, 48);
        doc.font('Helvetica').fontSize(10).fillColor('#475569').text('Dhaka, Bangladesh  |  Automated Supply & Procurement', 50, 74);
        doc.font('Helvetica-Bold').fontSize(14).fillColor('#0f172a').text('PURCHASE ORDER', 400, 50, { width: 145, align: 'right' });

        doc.moveTo(50, 96).lineTo(545, 96).strokeColor('#cbd5e1').lineWidth(1).stroke();

        // PO metadata
        const metaTop = 112;
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('PO Number:', 50, metaTop);
        doc.font('Helvetica').text(po.poNumber || 'N/A', 130, metaTop);

        doc.font('Helvetica-Bold').text('Supplier:', 50, metaTop + 18);
        doc.font('Helvetica').text(po.supplier || 'MediChem Supplies Ltd', 130, metaTop + 18);

        doc.font('Helvetica-Bold').text('Ordered On:', 340, metaTop);
        doc.font('Helvetica').text(po.orderedOn || new Date().toISOString().slice(0, 10), 420, metaTop);

        doc.font('Helvetica-Bold').text('Status:', 340, metaTop + 18);
        doc.font('Helvetica').text(po.status || 'Pending', 420, metaTop + 18);

        if (po.supplierEmail) {
            doc.font('Helvetica-Bold').text('Supplier Email:', 50, metaTop + 36);
            doc.font('Helvetica').text(po.supplierEmail, 130, metaTop + 36);
        }

        // Table header
        let y = metaTop + 72;
        doc.rect(50, y, 495, 24).fill('#f1f5f9');
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10);
        doc.text('Item Name', 58, y + 7, { width: 185 });
        doc.text('Qty', 248, y + 7, { width: 55 });
        doc.text('Unit', 310, y + 7, { width: 65 });
        doc.text('Batch / Expiry', 385, y + 7, { width: 155 });
        y += 30;

        // Table rows
        const items = Array.isArray(po.items) ? po.items : [];
        let totalUnits = 0;

        doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
        items.forEach((item, index) => {
            if (y > 720) {
                doc.addPage();
                y = 50;
            }

            const qty = Number(item.orderedQuantity) || 0;
            totalUnits += qty;
            const details = [
                item.batchNo ? `Batch: ${item.batchNo}` : '',
                item.expiryDate ? `Exp: ${item.expiryDate}` : ''
            ].filter(Boolean).join(' | ') || '-';

            if (index % 2 === 1) {
                doc.rect(50, y - 4, 495, 22).fill('#f8fafc');
                doc.fillColor('#1e293b');
            }

            doc.text(item.itemName || 'Unnamed reagent', 58, y, { width: 185 });
            doc.text(String(qty), 248, y, { width: 55 });
            doc.text(item.unit || 'bottles', 310, y, { width: 65 });
            doc.text(details, 385, y, { width: 155 });

            y += 24;
        });

        // Summary line
        doc.moveTo(50, y + 6).lineTo(545, y + 6).strokeColor('#cbd5e1').lineWidth(1).stroke();
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a');
        doc.text(`Total Line Items: ${items.length}`, 50, y + 18);
        doc.text(`Total Units Ordered: ${totalUnits}`, 340, y + 18, { width: 205, align: 'right' });

        // Footer note
        doc.font('Helvetica').fontSize(9).fillColor('#64748b').text(
            'Please confirm stock availability, batch numbers, and expected delivery date upon receipt. ' +
            'Generated automatically by PrimeLab Supply Automation.',
            50,
            760,
            { width: 495, align: 'center' }
        );

        doc.end();
    });
}

// 2. Email a Purchase Order PDF via Ethereal test inbox
async function sendPurchaseOrderEmail(po, recipientEmail) {
    const transporter = await getEtherealTransporter();
    const sentTo = String(recipientEmail || po.supplierEmail || 'supplier-demo@medichem.example').trim();
    const safeFilename = `${String(po.poNumber || 'purchase-order').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    const pdfBuffer = await generatePurchaseOrderPdf(po);

    const itemRows = (po.items || [])
        .map((item) => `<li><strong>${escapeHtml(item.itemName)}</strong> — ${Number(item.orderedQuantity) || 0} ${escapeHtml(item.unit || 'bottles')}</li>`)
        .join('');

    const info = await transporter.sendMail({
        from: '"PrimeLab Operations" <no-reply@primelab.local>',
        to: sentTo,
        subject: `Purchase Order ${po.poNumber} — PrimeLab Central Diagnostic Lab`,
        text: `Hello ${po.supplier},\n\nPlease find Purchase Order ${po.poNumber} attached as a PDF.\nOrdered on: ${po.orderedOn}\n\nThank you,\nPrimeLab Procurement`,
        html: `
            <div style="font-family: Arial, sans-serif; color: #0f172a;">
                <h2 style="color: #0f766e; margin-bottom: 4px;">PrimeLab Purchase Order: ${escapeHtml(po.poNumber)}</h2>
                <p>Hello <strong>${escapeHtml(po.supplier)}</strong>,</p>
                <p>Please find our official Purchase Order attached as a PDF (ordered on ${escapeHtml(po.orderedOn)}):</p>
                <ul>${itemRows}</ul>
                <p style="color: #475569; font-size: 13px;">Please reply with batch numbers, expiry dates, and delivery confirmation.</p>
            </div>
        `,
        attachments: [
            {
                filename: safeFilename,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    });

    const previewUrl = nodemailer.getTestMessageUrl(info) || '';
    console.log(`PO ${po.poNumber} sent to ${sentTo}. Preview: ${previewUrl}`);

    return {
        messageId: info.messageId || '',
        previewUrl,
        sentTo
    };
}

// 3. Email an automated expiry & low-stock summary via Ethereal
async function sendExpiryAlertEmail(expiringItems = [], lowStockItems = [], recipientEmail = 'owner@primelab.local') {
    const transporter = await getEtherealTransporter();
    const sentTo = String(recipientEmail).trim();

    const expiringHtml = expiringItems.length
        ? expiringItems.map((i) => `<li><strong>${escapeHtml(i.itemName)}</strong> (Batch ${escapeHtml(i.batchNo)}) — expires ${escapeHtml(i.expiryDate)} (${i.daysLeft < 0 ? 'EXPIRED' : `${i.daysLeft} days left`})</li>`).join('')
        : '<li>None</li>';

    const lowStockHtml = lowStockItems.length
        ? lowStockItems.map((i) => `<li><strong>${escapeHtml(i.itemName)}</strong> (Batch ${escapeHtml(i.batchNo)}) — ${Number(i.quantity) || 0} left</li>`).join('')
        : '<li>None</li>';

    const info = await transporter.sendMail({
        from: '"PrimeLab Alerts" <alerts@primelab.local>',
        to: sentTo,
        subject: `PrimeLab Alert: ${expiringItems.length} expiring, ${lowStockItems.length} low-stock reagents`,
        text: `PrimeLab automated scan found ${expiringItems.length} expiring/expired batch(es) and ${lowStockItems.length} low-stock item(s).`,
        html: `
            <div style="font-family: Arial, sans-serif; color: #0f172a;">
                <h2 style="color: #0f766e;">PrimeLab Automated Inventory Alert</h2>
                <h3>Expiring / Expired Soon (${expiringItems.length})</h3>
                <ul>${expiringHtml}</ul>
                <h3>Low Stock (${lowStockItems.length})</h3>
                <ul>${lowStockHtml}</ul>
            </div>
        `
    });

    const previewUrl = nodemailer.getTestMessageUrl(info) || '';
    console.log(`Expiry/Low-stock alert sent to ${sentTo}. Preview: ${previewUrl}`);

    return {
        messageId: info.messageId || '',
        previewUrl,
        sentTo
    };
}

module.exports = {
    generatePurchaseOrderPdf,
    sendPurchaseOrderEmail,
    sendExpiryAlertEmail
};