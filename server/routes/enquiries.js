import { Router } from 'express';
import { STATUSES, q } from '../db.js';
import { wrap } from '../lib/async.js';
import { HttpError, badRequest, num, oneOf, str } from '../lib/validate.js';
import { requireAuth } from '../middleware/auth.js';

export const enquiriesRouter = Router();
enquiriesRouter.use(requireAuth);

const SORTABLE = {
  created_at: 'created_at',
  company: 'company',
  quantity: 'quantity_mt',
  status: 'status',
};

/* ── list ─────────────────────────────────────────────────────────── */
enquiriesRouter.get('/', wrap(async (req, res) => {
  const page = Math.max(1, num(req.query.page) || 1);
  const perPage = Math.min(100, Math.max(5, num(req.query.perPage) || 25));
  const status = STATUSES.includes(req.query.status) ? req.query.status : null;
  const search = str(req.query.q, 120);
  const sort = SORTABLE[req.query.sort] || 'created_at';
  const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';

  const where = [];
  const params = [];

  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  if (search) {
    where.push(
      '(company LIKE ? OR contact_person LIKE ? OR email LIKE ? OR country LIKE ? OR reference LIKE ?)',
    );
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const { total } = await q.get(`SELECT COUNT(*) AS total FROM enquiries ${clause}`, params);
  /* sort/dir come from the whitelist above and the two limits are integers,
     so they are safe to inline — MariaDB will not take placeholders here. */
  const rows = await q.all(
    `SELECT * FROM enquiries ${clause} ORDER BY ${sort} ${dir}, id DESC
     LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
    params,
  );

  res.json({ data: rows, page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)) });
}));

/* ── summary counts for the dashboard tiles ───────────────────────── */
enquiriesRouter.get('/stats', wrap(async (_req, res) => {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of await q.all('SELECT status, COUNT(*) AS n FROM enquiries GROUP BY status')) {
    if (row.status in byStatus) byStatus[row.status] = row.n;
  }

  /* COUNT returns an integer; SUM would come back as a DECIMAL string. */
  const totals = await q.get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(quantity_mt), 0) AS volume,
            COUNT(CASE WHEN created_at >= NOW() - INTERVAL 30 DAY THEN 1 END) AS last30
     FROM enquiries`,
  );

  const trend = await q.all(
    `SELECT DATE(created_at) AS day, COUNT(*) AS n
     FROM enquiries WHERE created_at >= NOW() - INTERVAL 29 DAY
     GROUP BY day ORDER BY day`,
  );

  res.json({ byStatus, ...totals, trend });
}));

/* ── CSV export ───────────────────────────────────────────────────── */
const CSV_COLUMNS = [
  'reference', 'created_at', 'status', 'company', 'contact_person', 'email', 'phone',
  'country', 'product', 'packing', 'quantity_mt', 'discharge_port', 'incoterm', 'notes',
];

const csvCell = (value) => {
  const s = value === null || value === undefined ? '' : String(value);
  // Guard against spreadsheet formula injection on top of normal CSV quoting.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

enquiriesRouter.get('/export.csv', wrap(async (_req, res) => {
  const rows = await q.all('SELECT * FROM enquiries ORDER BY created_at DESC');
  const body = [
    CSV_COLUMNS.join(','),
    ...rows.map((row) => CSV_COLUMNS.map((col) => csvCell(row[col])).join(',')),
  ].join('\r\n');

  const stamp = new Date().toISOString().slice(0, 10);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="jjme-enquiries-${stamp}.csv"`);
  res.send(`﻿${body}`); // BOM so Excel reads UTF-8 correctly
}));

/* ── single enquiry ───────────────────────────────────────────────── */
enquiriesRouter.get('/:id', wrap(async (req, res) => {
  const enquiry = await q.get('SELECT * FROM enquiries WHERE id = ?', [num(req.params.id)]);
  if (!enquiry) throw new HttpError(404, 'Enquiry not found.');

  const notes = await q.all(
    `SELECT n.id, n.body, n.created_at, COALESCE(u.name, u.email, 'Removed user') AS author
     FROM enquiry_notes n LEFT JOIN users u ON u.id = n.user_id
     WHERE n.enquiry_id = ? ORDER BY n.created_at DESC`,
    [enquiry.id],
  );

  res.json({ enquiry, notes });
}));

/* ── update status ────────────────────────────────────────────────── */
enquiriesRouter.patch('/:id', wrap(async (req, res) => {
  const id = num(req.params.id);
  const status = oneOf(str(req.body?.status, 20), STATUSES, null);
  if (!status) throw badRequest(`Status must be one of: ${STATUSES.join(', ')}.`);

  const result = await q.run(
    'UPDATE enquiries SET status = ?, updated_at = NOW() WHERE id = ?',
    [status, id],
  );
  if (result.affectedRows === 0) throw new HttpError(404, 'Enquiry not found.');

  res.json({ enquiry: await q.get('SELECT * FROM enquiries WHERE id = ?', [id]) });
}));

/* ── internal note ────────────────────────────────────────────────── */
enquiriesRouter.post('/:id/notes', wrap(async (req, res) => {
  const id = num(req.params.id);
  const body = str(req.body?.body, 2000);
  if (!body) throw badRequest('Note cannot be empty.');
  if (!(await q.get('SELECT 1 AS ok FROM enquiries WHERE id = ?', [id]))) {
    throw new HttpError(404, 'Enquiry not found.');
  }

  const { insertId } = await q.run(
    'INSERT INTO enquiry_notes (enquiry_id, user_id, body) VALUES (?, ?, ?)',
    [id, req.user.id, body],
  );

  res.status(201).json({
    note: {
      id: insertId,
      body,
      created_at: new Date().toISOString(),
      author: req.user.name || req.user.email,
    },
  });
}));

enquiriesRouter.delete('/:id', wrap(async (req, res) => {
  const result = await q.run('DELETE FROM enquiries WHERE id = ?', [num(req.params.id)]);
  if (result.affectedRows === 0) throw new HttpError(404, 'Enquiry not found.');
  res.json({ ok: true });
}));
