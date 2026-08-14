import { COOKIE_NAME, config } from '../config.js';

/** Tiny cookie parser — the only cookie this app reads is its own session. */
export function cookieParser(req, _res, next) {
  req.cookies = Object.create(null);
  const header = req.headers.cookie;
  if (header) {
    for (const pair of header.split(';')) {
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const key = pair.slice(0, eq).trim();
      try {
        req.cookies[key] = decodeURIComponent(pair.slice(eq + 1).trim());
      } catch {
        req.cookies[key] = pair.slice(eq + 1).trim();
      }
    }
  }
  next();
}

export function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.sessionMs,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: '/',
  });
}
