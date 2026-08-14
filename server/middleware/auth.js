import { COOKIE_NAME } from '../config.js';
import { q } from '../db.js';
import { readToken } from '../lib/token.js';
import { clearSessionCookie } from './cookies.js';

/** Resolves req.user from the session cookie, or leaves it null. Never throws. */
export async function loadUser(req, _res, next) {
  req.user = null;
  try {
    const claims = readToken(req.cookies?.[COOKIE_NAME]);
    if (claims) {
      const row = await q.get(
        'SELECT id, email, name, role, is_active, token_version FROM users WHERE id = ?',
        [claims.uid],
      );
      // token_version lets us invalidate every existing session on password change.
      if (row && row.is_active && row.token_version === claims.tv) {
        req.user = { id: row.id, email: row.email, name: row.name, role: row.role };
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (req.user) return next();
  clearSessionCookie(res);
  res.status(401).json({ error: 'Not signed in.' });
}

/** Gate a route behind one or more roles. Use after requireAuth. */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Not signed in.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Only an owner can manage accounts.' });
    }
    next();
  };
}
