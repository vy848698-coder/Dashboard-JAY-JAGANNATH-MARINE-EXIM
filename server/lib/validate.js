/** Trim, coerce to string, and cap length so nothing unbounded reaches the database. */
export function str(value, max = 300) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, max);
}

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

export function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
