const express = require('express');
const db = require('../db/database');
const { requireLogin } = require('../middleware/auth');
const { nowHarare } = require('../lib/time');
const { streamQuotationPDF } = require('../lib/pdf');

const router = express.Router();
router.use(requireLogin);

function generateQuotationNumber() {
  const stamp = nowHarare().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const rand = Math.floor(Math.random() * 900 + 100);
  return `GQ-${stamp}-${rand}`;
}

function availableProducts() {
  return db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY name').all();
}

function knownCustomers() {
  return db.prepare('SELECT id, name, phone FROM customers ORDER BY name').all();
}

router.get('/new', (req, res) => {
  res.render('quotations/new', {
    title: 'New Quotation',
    products: availableProducts(),
    customers: knownCustomers(),
    error: null,
    formData: null,
    lines: []
  });
});

router.post('/', (req, res) => {
  const { customer_name, customer_phone, valid_until, notes, product_id, quantity, unit_price } = req.body;
  const productIds = Array.isArray(product_id) ? product_id : (product_id ? [product_id] : []);
  const quantities = Array.isArray(quantity) ? quantity : (quantity ? [quantity] : []);
  const unitPrices = Array.isArray(unit_price) ? unit_price : (unit_price ? [unit_price] : []);

  const submittedLines = productIds.map((pid, i) => ({
    product_id: pid, quantity: quantities[i] || '', unit_price: unitPrices[i] || ''
  }));

  const rerender = (status, error) => res.status(status).render('quotations/new', {
    title: 'New Quotation', products: availableProducts(), customers: knownCustomers(), error,
    formData: req.body, lines: submittedLines
  });

  const cleanName = (customer_name || '').trim();
  if (!cleanName) {
    return rerender(400, 'A customer name is required for a quotation.');
  }

  const getProduct = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
  const items = [];
  for (let i = 0; i < productIds.length; i++) {
    const pid = parseInt(productIds[i], 10);
    const qty = parseInt(quantities[i], 10);
    if (!pid || !qty || qty <= 0) continue;
    const product = getProduct.get(pid);
    if (!product) continue;
    const rawPrice = parseFloat(unitPrices[i]);
    const unitPriceVal = (!isNaN(rawPrice) && rawPrice >= 0) ? Math.round(rawPrice * 100) / 100 : product.selling_price;
    items.push({
      product_id: product.id,
      product_name: product.name,
      quantity: qty,
      unit_price: unitPriceVal,
      line_total: Math.round(unitPriceVal * qty * 100) / 100
    });
  }

  if (items.length === 0) {
    return rerender(400, 'Add at least one valid product line.');
  }

  const subtotal = Math.round(items.reduce((s, it) => s + it.line_total, 0) * 100) / 100;
  const cleanPhone = (customer_phone || '').trim() || null;
  const cleanNotes = (notes || '').trim() || null;
  const cleanValidUntil = (valid_until || '').trim() || null;
  const quotationNumber = generateQuotationNumber();

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO quotations (quotation_number, user_id, customer_name, customer_phone, subtotal, total, notes, valid_until, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+2 hours'))
    `).run(quotationNumber, req.session.user.id, cleanName, cleanPhone, subtotal, subtotal, cleanNotes, cleanValidUntil);
    const quotationId = info.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO quotation_items (quotation_id, product_id, product_name, quantity, unit_price, line_total)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const it of items) {
      insertItem.run(quotationId, it.product_id, it.product_name, it.quantity, it.unit_price, it.line_total);
    }
    return quotationId;
  });

  const quotationId = tx();
  res.redirect(`/quotations/${quotationId}`);
});

router.get('/', (req, res) => {
  const isAdmin = req.session.user.role === 'admin';
  const clauses = [];
  const params = [];
  if (!isAdmin) {
    clauses.push('q.user_id = ?');
    params.push(req.session.user.id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const quotations = db.prepare(`
    SELECT q.*, u.name AS created_by_name
    FROM quotations q JOIN users u ON u.id = q.user_id
    ${where}
    ORDER BY q.created_at DESC
    LIMIT 300
  `).all(...params);

  res.render('quotations/list', { title: 'Quotations', quotations, isAdmin });
});

router.get('/:id', (req, res) => {
  const quotation = db.prepare(`
    SELECT q.*, u.name AS created_by_name
    FROM quotations q JOIN users u ON u.id = q.user_id
    WHERE q.id = ?
  `).get(req.params.id);
  if (!quotation) return res.status(404).render('errors/404', { title: 'Not Found' });
  if (req.session.user.role !== 'admin' && quotation.user_id !== req.session.user.id) {
    return res.status(403).render('errors/403', { title: 'Access Denied' });
  }
  const items = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ?').all(req.params.id);
  res.render('quotations/view', { title: `Quotation ${quotation.quotation_number}`, quotation, items });
});

router.get('/:id/pdf', (req, res) => {
  const quotation = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!quotation) return res.status(404).render('errors/404', { title: 'Not Found' });
  if (req.session.user.role !== 'admin' && quotation.user_id !== req.session.user.id) {
    return res.status(403).render('errors/403', { title: 'Access Denied' });
  }
  const items = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ?').all(req.params.id);
  streamQuotationPDF(res, quotation, items);
});

module.exports = router;
