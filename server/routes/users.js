import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { q } from '../db.js';
import { wrap } from '../lib/async.js';
import { checkPasswordStrength, hashPassword } from '../lib/password.js';
import { HttpError, badRequest, isEmail, num, str } from '../lib/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const usersRouter = Router();

/* Managing accounts is owner-only. Every route below is behind both gates. */
usersRouter.use(requireAuth, requireRole('owner'));

const PUBLIC_COLUMNS = 'id, email, name, role, is_active, last_login_at, created_at';

const countActiveOwners = async () =>
  (await q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND is_active = 1")).n;

/** Refuse any change that would leave nobody able to sign in. */
async function guardLastOwner(target) {
  if (target.role === 'owner' && target.is_active && (await countActiveOwners()) <= 1) {
    throw new HttpError(
      409,
      'This is the last active owner. Add another owner before removing this one.',
    );
  }
}

async function getTarget(id) {
  const row = await q.get(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`, [id]);
  if (!row) throw new HttpError(404, 'Account not found.');
  return row;
}

/* ── list ─────────────────────────────────────────────────────────── */
usersRouter.get('/', wrap(async (_req, res) => {
  res.json({
    users: await q.all(
      `SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY is_active DESC, created_at ASC`,
    ),
  });
}));

/* ── add an owner ─────────────────────────────────────────────────── */
usersRouter.post('/', wrap(async (req, res) => {
  const email = str(req.body?.email, 160).toLowerCase();
  const name = str(req.body?.name, 120);
  const wantsGenerated = !req.body?.password;
  const password = wantsGenerated ? randomBytes(12).toString('base64url') : String(req.body.password);

  if (!isEmail(email)) throw badRequest('Enter a valid email address.');
  if (!name) throw badRequest('Enter a name for this owner.');

  if (!wantsGenerated) {
    const weak = checkPasswordStrength(password);
    if (weak) throw badRequest(weak);
  }

  if (await q.get('SELECT 1 AS ok FROM users WHERE email = ?', [email])) {
    throw new HttpError(409, 'An account with that email already exists.');
  }

  const { insertId } = await q.run(
    "INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'owner')",
    [email, name, await hashPassword(password)],
  );

  res.status(201).json({
    user: await getTarget(insertId),
    // Shown once in the UI, then gone — it is never stored in readable form.
    generatedPassword: wantsGenerated ? password : null,
  });
}));

/* ── enable / disable ─────────────────────────────────────────────── */
usersRouter.patch('/:id', wrap(async (req, res) => {
  const target = await getTarget(num(req.params.id));
  const isActive = req.body?.isActive === true;

  if (target.id === req.user.id && !isActive) {
    throw badRequest('You cannot disable your own account.');
  }
  if (!isActive) await guardLastOwner(target);

  await q.run(
    'UPDATE users SET is_active = ?, token_version = token_version + 1 WHERE id = ?',
    [isActive ? 1 : 0, target.id],
  );

  res.json({ user: await getTarget(target.id) });
}));

/* ── reset another owner's password ───────────────────────────────── */
usersRouter.post('/:id/password', wrap(async (req, res) => {
  const target = await getTarget(num(req.params.id));
  const wantsGenerated = !req.body?.password;
  const password = wantsGenerated ? randomBytes(12).toString('base64url') : String(req.body.password);

  if (!wantsGenerated) {
    const weak = checkPasswordStrength(password);
    if (weak) throw badRequest(weak);
  }

  // Bumping token_version signs that account out everywhere.
  await q.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    [await hashPassword(password), target.id],
  );

  res.json({ ok: true, generatedPassword: wantsGenerated ? password : null });
}));

/* ── delete ───────────────────────────────────────────────────────── */
usersRouter.delete('/:id', wrap(async (req, res) => {
  const target = await getTarget(num(req.params.id));

  if (target.id === req.user.id) {
    throw badRequest('You cannot delete your own account.');
  }
  await guardLastOwner(target);

  await q.run('DELETE FROM users WHERE id = ?', [target.id]);
  res.json({ ok: true });
}));
