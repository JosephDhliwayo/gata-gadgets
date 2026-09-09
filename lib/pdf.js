const path = require('path');
const PDFDocument = require('pdfkit');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'img', 'logo.jpg');
const NAVY = '#17181f';
const PURPLE = '#7c3aed';
const MUTED = '#64748b';
const BORDER = '#e2e8f0';

function money(n) {
  return '$' + (Math.round((n || 0) * 100) / 100).toFixed(2);
}

// Shared letterhead: logo, company name, document title/number/date, right-aligned.
function drawHeader(doc, { docTitle, docNumber, docDate, statusLabel, statusColor }) {
  const pageWidth = doc.page.width;
  const marginLeft = doc.page.margins.left;
  const marginRight = doc.page.margins.right;

  try {
    const logoSize = 46;
    const cx = marginLeft + logoSize / 2;
    const cy = 40 + logoSize / 2;
    doc.save();
    doc.circle(cx, cy, logoSize / 2).clip();
    doc.image(LOGO_PATH, marginLeft, 40, { width: logoSize, height: logoSize });
    doc.restore();
  } catch (e) {
    // Logo is optional — if it can't be loaded, the document still generates fine without it.
  }

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(18).text('GATA GADGETS', marginLeft + 58, 44);
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text('We have it all for you.', marginLeft + 58, 66);

  const rightX = pageWidth - marginRight - 200;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text(docTitle, rightX, 40, { width: 200, align: 'right' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(docNumber, rightX, 66, { width: 200, align: 'right' });
  doc.text(docDate, rightX, 80, { width: 200, align: 'right' });
  if (statusLabel) {
    doc.fillColor(statusColor || PURPLE).font('Helvetica-Bold').fontSize(10)
      .text(statusLabel, rightX, 96, { width: 200, align: 'right' });
  }

  doc.moveTo(marginLeft, 108).lineTo(pageWidth - marginRight, 108).strokeColor(BORDER).lineWidth(1).stroke();
  doc.y = 122;
}

function drawPartyBlock(doc, label, lines) {
  const x = doc.page.margins.left;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text(label.toUpperCase(), x, doc.y);
  doc.moveDown(0.3);
  doc.fillColor(NAVY).font('Helvetica').fontSize(11);
  lines.filter(Boolean).forEach((line) => doc.text(line));
}

// Manually laid out table — pdfkit has no built-in table support, so column x-positions are
// computed once and reused for the header row and every item row.
function drawItemsTable(doc, items) {
  const marginLeft = doc.page.margins.left;
  const marginRight = doc.page.margins.right;
  const tableWidth = doc.page.width - marginLeft - marginRight;
  const cols = {
    item: marginLeft,
    qty: marginLeft + tableWidth * 0.55,
    price: marginLeft + tableWidth * 0.68,
    total: marginLeft + tableWidth * 0.84
  };
  const colWidths = { item: tableWidth * 0.55, qty: tableWidth * 0.13, price: tableWidth * 0.16, total: tableWidth * 0.16 };

  doc.moveDown(1.2);
  const headerY = doc.y;
  doc.rect(marginLeft, headerY - 4, tableWidth, 22).fill('#f8fafc');
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9);
  doc.text('ITEM', cols.item + 6, headerY, { width: colWidths.item - 6 });
  doc.text('QTY', cols.qty, headerY, { width: colWidths.qty, align: 'right' });
  doc.text('UNIT PRICE', cols.price, headerY, { width: colWidths.price, align: 'right' });
  doc.text('LINE TOTAL', cols.total, headerY, { width: colWidths.total - 6, align: 'right' });
  doc.y = headerY + 22;

  doc.font('Helvetica').fontSize(10).fillColor(NAVY);
  items.forEach((it, i) => {
    const rowY = doc.y + 6;
    if (rowY > doc.page.height - doc.page.margins.bottom - 100) {
      doc.addPage();
      doc.y = doc.page.margins.top;
    }
    const y = doc.y + 6;
    doc.text(it.product_name, cols.item + 6, y, { width: colWidths.item - 6 });
    doc.text(String(it.quantity), cols.qty, y, { width: colWidths.qty, align: 'right' });
    doc.text(money(it.unit_price), cols.price, y, { width: colWidths.price, align: 'right' });
    doc.text(money(it.line_total), cols.total, y, { width: colWidths.total - 6, align: 'right' });
    doc.y = y + 16;
    if (i < items.length - 1) {
      doc.moveTo(marginLeft, doc.y).lineTo(marginLeft + tableWidth, doc.y).strokeColor(BORDER).lineWidth(0.5).stroke();
      doc.y += 4;
    }
  });
  doc.moveTo(marginLeft, doc.y + 2).lineTo(marginLeft + tableWidth, doc.y + 2).strokeColor(NAVY).lineWidth(1).stroke();
  doc.y += 12;
}

function drawTotals(doc, rows) {
  const marginRight = doc.page.margins.right;
  const boxWidth = 220;
  const x = doc.page.width - marginRight - boxWidth;
  rows.forEach(({ label, value, grand }) => {
    doc.font(grand ? 'Helvetica-Bold' : 'Helvetica').fontSize(grand ? 12 : 10).fillColor(NAVY);
    doc.text(label, x, doc.y, { width: boxWidth - 90 });
    doc.text(value, x + boxWidth - 90, doc.y - (grand ? 14 : 12), { width: 90, align: 'right' });
    doc.moveDown(grand ? 0.6 : 0.4);
  });
}

function drawFooter(doc, text) {
  doc.moveDown(2);
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(text, { align: 'center' });
}

function streamQuotationPDF(res, quotation, items) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${quotation.quotation_number}.pdf"`);
  doc.pipe(res);

  drawHeader(doc, {
    docTitle: 'QUOTATION',
    docNumber: quotation.quotation_number,
    docDate: quotation.created_at.slice(0, 10).split('-').reverse().join('/'),
    statusLabel: quotation.status === 'converted' ? 'CONVERTED TO SALE' : (quotation.status === 'expired' ? 'EXPIRED' : 'OPEN'),
    statusColor: quotation.status === 'converted' ? '#16a34a' : (quotation.status === 'expired' ? '#dc2626' : PURPLE)
  });

  drawPartyBlock(doc, 'Quoted To', [quotation.customer_name || 'Walk-in Customer', quotation.customer_phone]);
  if (quotation.valid_until) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(9)
      .text(`Valid until: ${quotation.valid_until.split('-').reverse().join('/')}`, doc.page.margins.left, doc.y + 4);
  }

  drawItemsTable(doc, items);
  drawTotals(doc, [
    { label: 'Subtotal', value: money(quotation.subtotal) },
    { label: 'Total', value: money(quotation.total), grand: true }
  ]);

  if (quotation.notes) {
    doc.moveDown(1);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('NOTES');
    doc.font('Helvetica').fontSize(10).fillColor(NAVY).text(quotation.notes);
  }

  drawFooter(doc, 'This is a price quotation, not a tax invoice. Prices are subject to change without notice unless a validity date is stated above.');
  doc.end();
}

function streamInvoicePDF(res, receipt, items, payments) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Invoice-${receipt.receipt_number}.pdf"`);
  doc.pipe(res);

  const paymentLabels = { cash: 'Cash', bank_transfer: 'Bank Transfer', ecocash_usd: 'Ecocash USD', courier: 'Courier (Credit)' };

  drawHeader(doc, {
    docTitle: 'INVOICE',
    docNumber: receipt.receipt_number,
    docDate: receipt.created_at.slice(0, 10).split('-').reverse().join('/'),
    statusLabel: receipt.status === 'void' ? 'VOID' : 'PAID',
    statusColor: receipt.status === 'void' ? '#dc2626' : '#16a34a'
  });

  drawPartyBlock(doc, 'Billed To', [receipt.customer_name || 'Walk-in Customer', receipt.customer_phone]);
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`Served by: ${receipt.cashier_name}`, doc.page.margins.left, doc.y + 4);

  drawItemsTable(doc, items);
  drawTotals(doc, [
    { label: 'Subtotal', value: money(receipt.subtotal) },
    { label: 'Total', value: money(receipt.total), grand: true }
  ]);

  if (payments && payments.length) {
    doc.moveDown(1);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('PAYMENT');
    doc.font('Helvetica').fontSize(10).fillColor(NAVY);
    payments.forEach((p) => {
      doc.text(`${paymentLabels[p.payment_method] || p.payment_method}: ${money(p.amount)}`);
    });
    if (receipt.payment_method === 'courier' || payments.some(p => p.payment_method === 'courier')) {
      if (receipt.courier_destination) doc.fillColor(MUTED).fontSize(9).text(`Courier destination: ${receipt.courier_destination}`);
    }
  }

  drawFooter(doc, 'Thank you for shopping with GATA GADGETS!');
  doc.end();
}

module.exports = { streamQuotationPDF, streamInvoicePDF };
