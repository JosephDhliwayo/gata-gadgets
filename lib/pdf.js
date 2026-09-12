const path = require('path');
const PDFDocument = require('pdfkit');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'img', 'logo.jpg');
const NAVY = '#17181f';
const PURPLE = '#7c3aed';
const MUTED = '#64748b';
const BORDER = '#e2e8f0';

const COMPANY_NAME = 'Gata Gadgets Zimbabwe';
const COMPANY_ADDRESS = 'Shop MS7 Stanley Mall, 43 J Moyo Avenue, Harare';
const COMPANY_PHONE = '+263 77 316 8517';

function money(n) {
  return '$' + (Math.round((n || 0) * 100) / 100).toFixed(2);
}

// Bank details are kept out of source control (the repo is public) — set them as
// env vars on the server. Any blank value omits the whole box from the PDF.
function bankDetailRows() {
  const rows = [];
  if (process.env.BANK_ACCOUNT_NAME) rows.push(['Account Name', process.env.BANK_ACCOUNT_NAME]);
  if (process.env.BANK_ACCOUNT_NUMBER_ZWG) rows.push(['Account Number', `${process.env.BANK_ACCOUNT_NUMBER_ZWG} (ZWG)`]);
  if (process.env.BANK_ACCOUNT_NUMBER_USD) rows.push(['Account Number', `${process.env.BANK_ACCOUNT_NUMBER_USD} (USD)`]);
  if (process.env.BANK_SORT_CODE) rows.push(['Branch sort code', process.env.BANK_SORT_CODE]);
  if (process.env.BANK_NAME) rows.push(['Branch name', process.env.BANK_NAME]);
  return rows;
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

// Centered-letterhead layout used only for quotations (invoices keep the compact drawHeader above).
function drawQuotationLetterhead(doc, { docNumber, docDate, statusLabel, statusColor }) {
  const pageWidth = doc.page.width;
  const marginLeft = doc.page.margins.left;
  const marginRight = doc.page.margins.right;
  const contentWidth = pageWidth - marginLeft - marginRight;
  const logoSize = 80;
  const logoTop = 40;

  try {
    doc.save();
    doc.circle(pageWidth / 2, logoTop + logoSize / 2, logoSize / 2).clip();
    doc.image(LOGO_PATH, pageWidth / 2 - logoSize / 2, logoTop, { width: logoSize, height: logoSize });
    doc.restore();
  } catch (e) {
    // Logo is optional — the document still generates fine without it.
  }

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(26)
    .text('Quotation', marginLeft, logoTop + logoSize + 18, { width: contentWidth, align: 'center' });

  const infoY = logoTop + logoSize + 60;
  const colWidth = contentWidth / 2 - 10;

  let leftY = infoY;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(COMPANY_NAME, marginLeft, leftY, { width: colWidth });
  leftY += 15;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(COMPANY_ADDRESS, marginLeft, leftY, { width: colWidth });
  leftY += 12;
  doc.text(COMPANY_PHONE, marginLeft, leftY, { width: colWidth });
  leftY += 12;

  const rightX = pageWidth - marginRight - colWidth;
  let rightY = infoY;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(`Quotation #${docNumber}`, rightX, rightY, { width: colWidth, align: 'right' });
  rightY += 15;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`Date: ${docDate}`, rightX, rightY, { width: colWidth, align: 'right' });
  rightY += 12;
  if (statusLabel) {
    doc.fillColor(statusColor || PURPLE).font('Helvetica-Bold').fontSize(9).text(statusLabel, rightX, rightY, { width: colWidth, align: 'right' });
    rightY += 12;
  }

  doc.y = Math.max(leftY, rightY) + 12;
}

function drawBillToTag(doc) {
  const x = doc.page.margins.left;
  const y = doc.y;
  const label = 'BILL TO';
  doc.font('Helvetica-Bold').fontSize(9);
  const w = doc.widthOfString(label) + 16;
  const h = 18;
  doc.rect(x, y, w, h).fill(NAVY);
  doc.fillColor('#ffffff').text(label, x + 8, y + 5);
  doc.y = y + h + 8;
}

function drawPlainLines(doc, lines) {
  const x = doc.page.margins.left;
  const filtered = lines.filter(Boolean);
  filtered.forEach((line, i) => {
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === 0 ? 11 : 10).fillColor(NAVY);
    doc.text(line, i === 0 ? x : undefined);
  });
  doc.moveDown(0.6);
}

// Bordered box with vertical column dividers — matches the printed quotation template
// rather than the plain ruled table used for invoices/receipts.
function drawQuotationItemsBox(doc, items) {
  const marginLeft = doc.page.margins.left;
  const marginRight = doc.page.margins.right;
  const tableWidth = doc.page.width - marginLeft - marginRight;
  const cols = {
    desc: marginLeft,
    qty: marginLeft + tableWidth * 0.56,
    rate: marginLeft + tableWidth * 0.72,
    amount: marginLeft + tableWidth * 0.86
  };
  const widths = {
    desc: tableWidth * 0.56,
    qty: tableWidth * 0.16,
    rate: tableWidth * 0.14,
    amount: tableWidth * 0.14
  };
  const rowHeight = 24;
  const headerHeight = 28;
  const boxTop = doc.y;
  const boxHeight = headerHeight + Math.max(items.length, 1) * rowHeight + 12;

  doc.rect(marginLeft, boxTop, tableWidth, boxHeight).lineWidth(1).strokeColor(NAVY).stroke();
  doc.moveTo(cols.rate, boxTop).lineTo(cols.rate, boxTop + boxHeight).strokeColor(NAVY).lineWidth(0.75).stroke();
  doc.moveTo(cols.amount, boxTop).lineTo(cols.amount, boxTop + boxHeight).strokeColor(NAVY).lineWidth(0.75).stroke();

  const headerY = boxTop + 10;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10);
  doc.text('Description', cols.desc + 10, headerY, { width: widths.desc - 16 });
  doc.text('Quantity', cols.qty, headerY, { width: widths.qty, align: 'center' });
  doc.text('Rate', cols.rate, headerY, { width: widths.rate, align: 'center' });
  doc.text('Amount', cols.amount, headerY, { width: widths.amount - 10, align: 'right' });

  doc.font('Helvetica').fontSize(10).fillColor(NAVY);
  items.forEach((it, i) => {
    const y = boxTop + headerHeight + i * rowHeight + 8;
    doc.text(it.product_name, cols.desc + 10, y, { width: widths.desc - 16 });
    doc.text(String(it.quantity), cols.qty, y, { width: widths.qty, align: 'center' });
    doc.text(money(it.unit_price), cols.rate, y, { width: widths.rate, align: 'center' });
    doc.text(money(it.line_total), cols.amount, y, { width: widths.amount - 10, align: 'right' });
  });

  doc.y = boxTop + boxHeight + 16;
}

function drawQuotationTotals(doc, subtotal, total) {
  const marginRight = doc.page.margins.right;
  const boxWidth = 200;
  const valueWidth = 80;
  const x = doc.page.width - marginRight - boxWidth;

  doc.font('Helvetica').fontSize(10).fillColor(NAVY);
  doc.text('Sub-Total', x, doc.y, { width: boxWidth - valueWidth });
  doc.text(money(subtotal), x + boxWidth - valueWidth, doc.y - 12, { width: valueWidth, align: 'right' });
  doc.moveDown(0.7);

  doc.moveTo(x, doc.y).lineTo(x + boxWidth, doc.y).strokeColor(NAVY).lineWidth(1).stroke();
  doc.y += 6;

  doc.font('Helvetica-Bold').fontSize(12);
  doc.text('Total', x, doc.y, { width: boxWidth - valueWidth });
  doc.text(money(total), x + boxWidth - valueWidth, doc.y - 14, { width: valueWidth, align: 'right' });
  doc.moveDown(1.2);
}

function drawBankBox(doc, rows) {
  if (!rows.length) return;
  const marginRight = doc.page.margins.right;
  const boxWidth = 260;
  const labelWidth = 108;
  const valueX = 130;
  const valueWidth = boxWidth - valueX - 10;
  const padding = 10;
  const x = doc.page.width - marginRight - boxWidth;
  const y = doc.y;

  // Row heights are measured (not fixed) since a long value — a bank's registered
  // account name, say — can wrap to two lines and would otherwise overlap the next row.
  doc.font('Helvetica').fontSize(9);
  const rowHeights = rows.map((row) => Math.max(13, doc.heightOfString(row[1], { width: valueWidth })));
  const boxHeight = padding * 2 + rowHeights.reduce((a, b) => a + b, 0);

  doc.rect(x, y, boxWidth, boxHeight).strokeColor(NAVY).lineWidth(1).stroke();
  doc.fillColor(NAVY);
  let ly = y + padding;
  rows.forEach((row, i) => {
    doc.text(row[0], x + 10, ly, { width: labelWidth });
    doc.text(':', x + 122, ly);
    doc.text(row[1], x + valueX, ly, { width: valueWidth });
    ly += rowHeights[i];
  });
  doc.y = y + boxHeight + 20;
}

function drawComments(doc, text) {
  const x = doc.page.margins.left;
  const width = doc.page.width - x - doc.page.margins.right;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text('Comments', x, doc.y, { width });
  doc.moveDown(0.5);
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(text, x, doc.y, { width });
}

function streamQuotationPDF(res, quotation, items) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${quotation.quotation_number}.pdf"`);
  doc.pipe(res);

  drawQuotationLetterhead(doc, {
    docNumber: quotation.quotation_number,
    docDate: quotation.created_at.slice(0, 10).split('-').reverse().join('/'),
    statusLabel: quotation.status === 'converted' ? 'CONVERTED TO SALE' : (quotation.status === 'expired' ? 'EXPIRED' : 'OPEN'),
    statusColor: quotation.status === 'converted' ? '#16a34a' : (quotation.status === 'expired' ? '#dc2626' : PURPLE)
  });

  drawBillToTag(doc);
  drawPlainLines(doc, [quotation.customer_name || 'Walk-in Customer', quotation.customer_phone]);

  drawQuotationItemsBox(doc, items);
  drawQuotationTotals(doc, quotation.subtotal, quotation.total);

  drawBankBox(doc, bankDetailRows());

  const commentsText = quotation.notes
    || (quotation.valid_until
      ? `The prices enlisted on this quotation are valid until ${quotation.valid_until.split('-').reverse().join('/')}.`
      : 'The prices enlisted on this quotation are valid for 72 hours from issue time.');
  drawComments(doc, commentsText);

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
