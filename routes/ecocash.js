const express = require('express');
const db = require('../db/database');
const { requireAdmin } = require('../middleware/auth');
const { getEcocashBalance } = require('../lib/ecocash');

const router = express.Router();
router.use(requireAdmin);

router.get('/', (req, res) => {
  const balance = getEcocashBalance(db);

  const withdrawals = db.prepare(`
    SELECT ew.*, u.name AS withdrawn_by_name
    FROM ecocash_withdrawals ew JOIN users u ON u.id = ew.withdrawn_by
    ORDER BY ew.created_at DESC
  `).all();

  const receipts = db.prepare(`
    SELECT r.*, u.name AS cashier_name, rp.amount AS ecocash_amount
    FROM receipt_payments rp
    JOIN receipts r ON r.id = rp.receipt_id
    JOIN users u ON u.id = r.user_id
    WHERE rp.payment_method = 'ecocash_usd' AND r.status = 'completed'
    ORDER BY r.created_at DESC
    LIMIT 100
  `).all();

  res.render('ecocash/index', {
    title: 'Ecocash Balance', balance, withdrawals, receipts,
    error: req.query.error || null, success: req.query.success || null
  });
});

router.post('/', (req, res) => {
  const amount = Math.round((parseFloat(req.body.amount) || 0) * 100) / 100;
  const note = (req.body.note || '').trim() || null;

  if (amount <= 0) {
    return res.redirect('/ecocash?error=' + encodeURIComponent('Enter a withdrawal amount greater than $0.'));
  }

  const balance = getEcocashBalance(db);
  if (amount > balance.balance) {
    return res.redirect('/ecocash?error=' + encodeURIComponent(
      `Withdrawal ($${amount.toFixed(2)}) exceeds the available Ecocash balance ($${balance.balance.toFixed(2)}).`
    ));
  }

  db.prepare(`
    INSERT INTO ecocash_withdrawals (amount, note, withdrawn_by, created_at) VALUES (?, ?, ?, datetime('now', '+2 hours'))
  `).run(amount, note, req.session.user.id);

  res.redirect('/ecocash?success=' + encodeURIComponent(`$${amount.toFixed(2)} withdrawal recorded.`));
});

router.get('/:id/edit', (req, res) => {
  const withdrawal = db.prepare('SELECT * FROM ecocash_withdrawals WHERE id = ?').get(req.params.id);
  if (!withdrawal) return res.status(404).render('errors/404', { title: 'Not Found' });
  res.render('ecocash/edit', { title: 'Edit Ecocash Withdrawal', withdrawal, error: null });
});

router.post('/:id', (req, res) => {
  const withdrawal = db.prepare('SELECT * FROM ecocash_withdrawals WHERE id = ?').get(req.params.id);
  if (!withdrawal) return res.status(404).render('errors/404', { title: 'Not Found' });

  const amount = Math.round((parseFloat(req.body.amount) || 0) * 100) / 100;
  const note = (req.body.note || '').trim() || null;

  const rerender = (error) => res.status(400).render('ecocash/edit', {
    title: 'Edit Ecocash Withdrawal', error,
    withdrawal: { ...withdrawal, amount: req.body.amount, note: req.body.note }
  });

  if (amount <= 0) {
    return rerender('Enter an amount greater than $0.');
  }

  // Editing shouldn't require deleting first — figure out how much room is available for the
  // new amount by adding this record's current amount back to the balance before comparing.
  const balance = getEcocashBalance(db);
  const roomAvailable = Math.round((balance.balance + withdrawal.amount) * 100) / 100;
  if (amount > roomAvailable) {
    return rerender(`Amount ($${amount.toFixed(2)}) exceeds the available Ecocash balance ($${roomAvailable.toFixed(2)}).`);
  }

  db.prepare('UPDATE ecocash_withdrawals SET amount = ?, note = ? WHERE id = ?').run(amount, note, req.params.id);
  res.redirect('/ecocash?success=' + encodeURIComponent('Withdrawal updated.'));
});

router.post('/:id/delete', (req, res) => {
  const withdrawal = db.prepare('SELECT * FROM ecocash_withdrawals WHERE id = ?').get(req.params.id);
  if (!withdrawal) return res.redirect('/ecocash');
  db.prepare('DELETE FROM ecocash_withdrawals WHERE id = ?').run(req.params.id);
  res.redirect('/ecocash?success=' + encodeURIComponent(`$${withdrawal.amount.toFixed(2)} withdrawal deleted — added back to the Ecocash balance.`));
});

module.exports = router;
