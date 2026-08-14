import { resolve } from 'node:path';
import express from 'express';
import { ROOT, config } from './config.js';
import { initDb, pool } from './db.js';
import { loadUser } from './middleware/auth.js';
import { cookieParser } from './middleware/cookies.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { authRouter } from './routes/auth.js';
import { enquiriesRouter } from './routes/enquiries.js';
import { intakeRouter } from './routes/intake.js';
import { usersRouter } from './routes/users.js';

const app = express();
const PUBLIC = resolve(ROOT, 'public');

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use(express.json({ limit: '64kb' }));
app.use(cookieParser);

app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

/* ── API ──────────────────────────────────────────────────────────── */
app.use('/api', loadUser);
app.use('/api/auth', authRouter);
app.use('/api/enquiries', enquiriesRouter);
app.use('/api/users', usersRouter);
app.use('/api/public', intakeRouter);
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

/* ── Static pages ─────────────────────────────────────────────────── */
app.use(express.static(PUBLIC, { extensions: ['html'], index: false }));

app.get('/', (_req, res) => res.redirect('/login'));
app.get('/login', (_req, res) => res.sendFile(resolve(PUBLIC, 'login.html')));

// Everything else that is not an API call falls back to the dashboard shell,
// which checks the session client-side and bounces to /login if there is none.
app.use(notFound);
app.get('*', (_req, res) => res.sendFile(resolve(PUBLIC, 'dashboard.html')));

app.use(errorHandler);

/* Connect and apply the schema before accepting traffic, so a database problem
   surfaces here as a clear message rather than as a 500 on the first request. */
try {
  await initDb();
} catch (err) {
  console.error(`\n[database] ${err.message}\n`);
  process.exit(1);
}

const server = app.listen(config.port, () => {
  console.log(`JJME dashboard → http://localhost:${config.port}`);
  console.log(`Database: mysql://${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`);
  if (!config.isProd) console.log('Mode: development');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => pool.end().finally(() => process.exit(0)));
  });
}
