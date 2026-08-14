import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* Minimal .env reader — keeps the project dependency-free beyond express.
   Node's own --env-file works too; this just makes `npm start` self-sufficient. */
function loadEnvFile() {
  let raw;
  try {
    raw = readFileSync(resolve(ROOT, '.env'), 'utf8');
  } catch {
    return; // no .env in this environment, fall back to real env vars
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const value = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnvFile();

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name) {
  const value = env[name];
  if (value && value.length >= 16 && !value.startsWith('change-me')) return value;
  if (!isProd) {
    // Development convenience only: a fixed dev secret so logins survive a restart.
    console.warn(`[config] ${name} is unset or too weak — using a development fallback.`);
    return `dev-only-insecure-${name}`;
  }
  throw new Error(`${name} must be set to a strong random value in production.`);
}

export const config = {
  isProd,
  port: Number(env.PORT || 4000),
  /* How many proxy hops sit in front of this server, so req.ip is the real
     client rather than a proxy — the intake rate limit is keyed on it. One hop
     for a normal host (Railway, Render, Fly); two when the website's enquiry
     relay is also forwarding, since it adds its own X-Forwarded-For entry.
     Set it too low and every enquiry shares one rate-limit bucket. */
  trustProxy: Number(env.TRUST_PROXY || 1),
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    database: env.DB_NAME || 'jjme_dashboard',
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    connectionLimit: Number(env.DB_POOL || 10),
    ssl: env.DB_SSL === '1',
  },
  sessionSecret: required('SESSION_SECRET'),
  sessionMs: Number(env.SESSION_HOURS || 12) * 60 * 60 * 1000,
  intakeKey: required('INTAKE_KEY'),
  allowedOrigins: (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  seed: {
    email: env.SEED_EMAIL || '',
    password: env.SEED_PASSWORD || '',
    name: env.SEED_NAME || 'Administrator',
  },
};

export const COOKIE_NAME = 'jjme_session';
