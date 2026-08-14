import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

const N = 16384; // CPU/memory cost
const r = 8;
const p = 1;
const KEY_LEN = 64;

/** Returns `scrypt$N$r$p$saltHex$hashHex`. */
export async function hashPassword(plain) {
  const salt = randomBytes(16);
  const key = await scryptAsync(plain, salt, KEY_LEN, { N, r, p });
  return ['scrypt', N, r, p, salt.toString('hex'), key.toString('hex')].join('$');
}

export async function verifyPassword(plain, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const [, n, rr, pp, saltHex, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  let actual;
  try {
    actual = await scryptAsync(plain, Buffer.from(saltHex, 'hex'), expected.length, {
      N: Number(n),
      r: Number(rr),
      p: Number(pp),
    });
  } catch {
    return false;
  }
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Rejects the passwords that get people breached, without being precious about it. */
export function checkPasswordStrength(plain) {
  const value = String(plain || '');
  if (value.length < 10) return 'Password must be at least 10 characters.';
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return 'Password must contain both letters and numbers.';
  }
  return null;
}
