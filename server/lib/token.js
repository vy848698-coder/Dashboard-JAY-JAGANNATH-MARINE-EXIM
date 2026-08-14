import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function sign(payloadB64) {
  return createHmac('sha256', config.sessionSecret).update(payloadB64).digest('base64url');
}

/** Compact HMAC-signed session token: `<payload>.<signature>`. */
export function issueToken({ userId, tokenVersion }) {
  const payload = b64(
    JSON.stringify({ uid: userId, tv: tokenVersion, exp: Date.now() + config.sessionMs }),
  );
  return `${payload}.${sign(payload)}`;
}

export function readToken(token) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return null;

  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof claims.exp !== 'number' || claims.exp < Date.now()) return null;
  return claims;
}
