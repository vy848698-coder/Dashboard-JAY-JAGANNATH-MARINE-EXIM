import { Router } from 'express';
import { q } from '../db.js';
import { wrap } from '../lib/async.js';
import { checkPasswordStrength, hashPassword, verifyPassword } from '../lib/password.js';
import { issueToken } from '../lib/token.js';
import { badRequest, isEmail, str } from '../lib/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { clearSessionCookie, setSessionCookie } from '../middleware/cookies.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => `${req.ip}:${str(req.body?.email, 120).toLowerCase()}`,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});

authRouter.post('/login', loginLimiter, wrap(async (req, res) => {
  const email = str(req.body?.email, 120).toLowerCase();
  const password = String(req.body?.password || '');

  if (!isEmail(email) || !password) {
    throw badRequest('Enter a valid email address and your password.');
  }

  const user = await q.get('SELECT * FROM users WHERE email = ?', [email]);
  // Always run a verification so a missing account and a wrong password cost the same.
  const stored = user?.password_hash || 'scrypt$16384$8$1$00$00';
  const ok = await verifyPassword(password, stored);

  if (!user || !ok || !user.is_active) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }

  await q.run('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  setSessionCookie(res, issueToken({ userId: user.id, tokenVersion: user.token_version }));

  res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
}));

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ user: req.user });
});

authRouter.post('/change-password', requireAuth, wrap(async (req, res) => {
  const current = String(req.body?.currentPassword || '');
  const next = String(req.body?.newPassword || '');

  const user = await q.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!(await verifyPassword(current, user.password_hash))) {
    throw badRequest('Your current password is incorrect.');
  }

  const weak = checkPasswordStrength(next);
  if (weak) throw badRequest(weak);

  await q.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    [await hashPassword(next), user.id],
  );

  // Every old session is now invalid — re-issue one for this device.
  setSessionCookie(res, issueToken({ userId: user.id, tokenVersion: user.token_version + 1 }));
  res.json({ ok: true });
}));
