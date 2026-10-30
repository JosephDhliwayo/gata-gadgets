const express = require('express');
const db = require('../db/database');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(requireAdmin);

function getCategories() {
  return db.prepare(`
    SELECT DISTINCT category FROM products
    WHERE category IS NOT NULL AND category != ''
    ORDER BY category
  `).all().map(r => r.category);
}

const LAST_RESTOCKED = `(SELECT MAX(sa.created_at) FROM stock_adjustments sa
  WHERE sa.product_id = p.id AND sa.type = 'restock') AS last_restocked_at`;

router.get('/', (req, res) => {
  const q = (req.query.q || '').trim();
  let products;
  if (q) {
    const like = `%${q}%`;
    products = db.prepare(
      `SELECT p.*, ${LAST_RESTOCKED} FROM products p WHERE p.active = 1 AND (p.name LIKE ? OR p.sku LIKE ? OR p.category LIKE ?) ORDER BY p.name`
    ).all(like, like, like);
  } else {
    products = db.prepare(`SELECT p.*, ${LAST_RESTOCKED} FROM products p WHERE p.active = 1 ORDER BY p.name`).all();
  }
  res.render('inventory/list', { title: 'Inventory', products, q });
});

// Log of every stock movement (restocks, corrections, damage, returns), filterable by product
// and date, so admins can see when stock was added and by whom.
router.get('/history', (req, res) => {
  const q = (req.query.q || '').trim();
  const productId = req.query.product_id ? parseInt(req.query.product_id, 10) : null;
  const type = req.query.type || '';
  const from = req.query.from || '';
  const to = req.query.to || '';

  const clauses = [];
  const params = [];
  if (productId) { clauses.push('sa.product_id = ?'); params.push(productId); }
  if (q) { clauses.push('(p.name LIKE ? OR p.sku LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (type) { clauses.push('sa.type = ?'); params.push(type); }
  if (from) { clauses.push('date(sa.created_at) >= date(?)'); params.push(from); }
  if (to) { clauses.push('date(sa.created_at) <= date(?)'); params.push(to); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const entries = db.prepare(`
    SELECT sa.*, p.name AS product_name, p.sku, u.name AS recorded_by_name
    FROM stock_adjustments sa
    JOIN products p ON p.id = sa.product_id
    JOIN users u ON u.id = sa.recorded_by
    ${where}
    ORDER BY sa.created_at DESC, sa.id DESC
    LIMIT 500
  `).all(...params);

  const product = productId ? db.prepare('SELECT * FROM products WHERE id = ?').get(productId) : null;
  const unitsAdded = entries.filter(e => e.quantity_change > 0).reduce((s, e) => s + e.quantity_change, 0);
  const unitsRemoved = entries.filter(e => e.quantity_change < 0).reduce((s, e) => s - e.quantity_change, 0);

  res.render('inventory/history', {
    title: 'Stock History', entries, product, productId, q, type, from, to, unitsAdded, unitsRemoved
  });
});

// Appends the given search term (if any) as a ?q= query string, so admin actions taken from a
// filtered inventory view (edit, restock, remove) return to that same filtered view afterward.
function inventoryUrl(q) {
  return q ? `/inventory?q=${encodeURIComponent(q)}` : '/inventory';
}

router.get('/new', (req, res) => {
  const q = (req.query.q || '').trim();
  res.render('inventory/form', { title: 'Add Product', product: null, error: null, categories: getCategories(), q });
});

router.post('/', (req, res) => {
  const { sku, name, category, cost_price, selling_price, quantity, reorder_level, q } = req.body;
  if (!sku || !name) {
    return res.status(400).render('inventory/form', { title: 'Add Product', product: req.body, error: 'SKU and Name are required.', categories: getCategories(), q });
  }
  try {
    const info = db.prepare(`
      INSERT INTO products (sku, name, category, cost_price, selling_price, quantity, reorder_level, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+2 hours'), datetime('now', '+2 hours'))
    `).run(
      sku.trim(),
      name.trim(),
      (category || '').trim(),
      parseFloat(cost_price) || 0,
      parseFloat(selling_price) || 0,
      parseInt(quantity, 10) || 0,
      parseInt(reorder_level, 10) || 5
    );
    const qty = parseInt(quantity, 10) || 0;
    if (qty > 0) {
      db.prepare(`
        INSERT INTO stock_adjustments (product_id, type, quantity_change, note, recorded_by, created_at)
        VALUES (?, 'restock', ?, 'Initial stock on creation', ?, datetime('now', '+2 hours'))
      `).run(info.lastInsertRowid, qty, req.session.user.id);
    }
    res.redirect(inventoryUrl(q));
  } catch (err) {
    const msg = String(err.message || '').includes('UNIQUE') ? 'A product with that SKU already exists.' : 'Could not save product.';
    res.status(400).render('inventory/form', { title: 'Add Product', product: req.body, error: msg, categories: getCategories(), q });
  }
});

router.get('/:id/edit', (req, res) => {
  const q = (req.query.q || '').trim();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).render('errors/404', { title: 'Not Found' });
  res.render('inventory/form', { title: 'Edit Product', product, error: null, categories: getCategories(), q });
});

router.post('/:id', (req, res) => {
  const { sku, name, category, cost_price, selling_price, reorder_level, q } = req.body;
  if (!sku || !name) {
    const product = { ...req.body, id: req.params.id };
    return res.status(400).render('inventory/form', { title: 'Edit Product', product, error: 'SKU and Name are required.', categories: getCategories(), q });
  }
  try {
    db.prepare(`
      UPDATE products SET sku = ?, name = ?, category = ?, cost_price = ?, selling_price = ?, reorder_level = ?, updated_at = datetime('now', '+2 hours')
      WHERE id = ?
    `).run(
      sku.trim(),
      name.trim(),
      (category || '').trim(),
      parseFloat(cost_price) || 0,
      parseFloat(selling_price) || 0,
      parseInt(reorder_level, 10) || 5,
      req.params.id
    );
    res.redirect(inventoryUrl(q));
  } catch (err) {
    const msg = String(err.message || '').includes('UNIQUE') ? 'A product with that SKU already exists.' : 'Could not update product.';
    const product = { ...req.body, id: req.params.id };
    res.status(400).render('inventory/form', { title: 'Edit Product', product, error: msg, categories: getCategories(), q });
  }
});

router.post('/:id/restock', (req, res) => {
  const qty = parseInt(req.body.quantity_change, 10);
  const note = (req.body.note || '').trim();
  const q = (req.body.q || '').trim();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product || !qty) return res.redirect(inventoryUrl(q));

  const type = qty < 0 ? 'correction' : 'restock';
  const tx = db.transaction(() => {
    db.prepare('UPDATE products SET quantity = quantity + ?, updated_at = datetime(\'now\', \'+2 hours\') WHERE id = ?').run(qty, product.id);
    db.prepare(`
      INSERT INTO stock_adjustments (product_id, type, quantity_change, note, recorded_by, created_at)
      VALUES (?, ?, ?, ?, ?, datetime('now', '+2 hours'))
    `).run(product.id, type, qty, note || null, req.session.user.id);
  });
  tx();
  res.redirect(inventoryUrl(q));
});

router.post('/:id/delete', (req, res) => {
  const q = (req.body.q || '').trim();
  db.prepare('UPDATE products SET active = 0, updated_at = datetime(\'now\', \'+2 hours\') WHERE id = ?').run(req.params.id);
  res.redirect(inventoryUrl(q));
});

module.exports = router;
