const express = require('express');
const db = require('../db/database');
const { requireAdmin } = require('../middleware/auth');
const { getCourierBalance } = require('../lib/courier');

const router = express.Router();
router.use(requireAdmin);

router.get('/', (req, res) => {
  const balance = getCourierBalance(db);

  const collections = db.prepare(`
    SELECT cc.*, u.name AS collected_by_name
    FROM courier_collections cc JOIN users u ON u.id = cc.collected_by
    ORDER BY cc.created_at DESC
  `).all();

  const receipts = db.prepare(`
    SELECT r.*, u.name AS cashier_name, rp.amount AS courier_amount
    FROM receipt_payments rp
    JOIN receipts r ON r.id = rp.receipt_id
    JOIN users u ON u.id = r.user_id
    WHERE rp.payment_method = 'courier' AND r.status = 'completed'
    ORDER BY r.created_at DESC
    LIMIT 100
  `).all();

  res.render('courier/index', {
    title: 'Courier Balance', balance, collections, receipts,
    error: req.query.error || null, success: req.query.success || null
  });
});

router.post('/', (req, res) => {
  const amount = Math.round((parseFloat(req.body.amount) || 0) * 100) / 100;
  const note = (req.body.note || '').trim() || null;

  if (amount <= 0) {
    return res.redirect('/courier?error=' + encodeURIComponent('Enter an amount collected greater than $0.'));
  }

  const balance = getCourierBalance(db);
  if (amount > balance.balance) {
    return res.redirect('/courier?error=' + encodeURIComponent(
      `Amount collected ($${amount.toFixed(2)}) exceeds the outstanding courier balance ($${balance.balance.toFixed(2)}).`
    ));
  }

  db.prepare(`
    INSERT INTO courier_collections (amount, note, collected_by, created_at) VALUES (?, ?, ?, datetime('now', '+2 hours'))
  `).run(amount, note, req.session.user.id);

  res.redirect('/courier?success=' + encodeURIComponent(`$${amount.toFixed(2)} collection recorded.`));
});

router.get('/:id/edit', (req, res) => {
  const collection = db.prepare('SELECT * FROM courier_collections WHERE id = ?').get(req.params.id);
  if (!collection) return res.status(404).render('errors/404', { title: 'Not Found' });
  res.render('courier/edit', { title: 'Edit Courier Collection', collection, error: null });
});

router.post('/:id', (req, res) => {
  const collection = db.prepare('SELECT * FROM courier_collections WHERE id = ?').get(req.params.id);
  if (!collection) return res.status(404).render('errors/404', { title: 'Not Found' });

  const amount = Math.round((parseFloat(req.body.amount) || 0) * 100) / 100;
  const note = (req.body.note || '').trim() || null;

  const rerender = (error) => res.status(400).render('courier/edit', {
    title: 'Edit Courier Collection', error,
    collection: { ...collection, amount: req.body.amount, note: req.body.note }
  });

  if (amount <= 0) {
    return rerender('Enter an amount greater than $0.');
  }

  // Editing shouldn't require deleting first — figure out how much room is available for the
  // new amount by adding this record's current amount back to the balance before comparing.
  const balance = getCourierBalance(db);
  const roomAvailable = Math.round((balance.balance + collection.amount) * 100) / 100;
  if (amount > roomAvailable) {
    return rerender(`Amount ($${amount.toFixed(2)}) exceeds what's available to collect ($${roomAvailable.toFixed(2)}).`);
  }

  db.prepare('UPDATE courier_collections SET amount = ?, note = ? WHERE id = ?').run(amount, note, req.params.id);
  res.redirect('/courier?success=' + encodeURIComponent('Collection updated.'));
});

router.post('/:id/delete', (req, res) => {
  const collection = db.prepare('SELECT * FROM courier_collections WHERE id = ?').get(req.params.id);
  if (!collection) return res.redirect('/courier');
  db.prepare('DELETE FROM courier_collections WHERE id = ?').run(req.params.id);
  res.redirect('/courier?success=' + encodeURIComponent(`$${collection.amount.toFixed(2)} collection deleted — added back to the courier balance.`));
});

module.exports = router;
