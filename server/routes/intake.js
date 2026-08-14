import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { config } from '../config.js';
import { q } from '../db.js';
import { wrap } from '../lib/async.js';
import { badRequest, isEmail, num, str } from '../lib/validate.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const intakeRouter = Router();

/* CORS for the public website only — the dashboard itself is same-origin. */
intakeRouter.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && config.allowedOrigins.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Intake-Key');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function keyMatches(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(config.intakeKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function nextReference() {
  const month = new Date().toISOString().slice(0, 7).replace('-', '');
  const { n } = await q.get(
    "SELECT COUNT(*) AS n FROM enquiries WHERE DATE_FORMAT(created_at, '%Y%m') = ?",
    [month],
  );
  return `JJME-${month}-${String(n + 1).padStart(4, '0')}`;
}

const intakeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  message: 'Too many enquiries from this address. Please email us directly.',
});

/** Public: the website enquiry form posts here. */
intakeRouter.post('/enquiries', intakeLimiter, wrap(async (req, res) => {
  if (!keyMatches(req.headers['x-intake-key'])) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  // Honeypot: real users never fill a hidden field; bots fill everything.
  if (str(req.body?.website, 100)) {
    return res.status(202).json({ ok: true, reference: `JJME-${randomBytes(4).toString('hex')}` });
  }

  const payload = {
    company: str(req.body?.company, 160),
    contact_person: str(req.body?.contactPerson ?? req.body?.contact_person, 120),
    email: str(req.body?.email, 160).toLowerCase(),
    phone: str(req.body?.phone, 40),
    country: str(req.body?.country, 80),
    product: str(req.body?.product, 80),
    packing: str(req.body?.packing, 80),
    quantity_mt: num(req.body?.quantityMt ?? req.body?.quantity_mt),
    discharge_port: str(req.body?.dischargePort ?? req.body?.discharge_port, 120),
    incoterm: str(req.body?.incoterm, 20),
    notes: str(req.body?.notes, 3000),
    source: str(req.body?.source, 40) || 'website',
  };

  if (!isEmail(payload.email)) throw badRequest('A valid email address is required.');
  if (!payload.contact_person && !payload.company) {
    throw badRequest('Tell us your name or your company.');
  }

  const reference = await nextReference();
  await q.run(
    `INSERT INTO enquiries
       (reference, company, contact_person, email, phone, country, product, packing,
        quantity_mt, discharge_port, incoterm, notes, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      reference,
      payload.company,
      payload.contact_person,
      payload.email,
      payload.phone,
      payload.country,
      payload.product,
      payload.packing,
      payload.quantity_mt,
      payload.discharge_port,
      payload.incoterm,
      payload.notes,
      payload.source,
    ],
  );

  res.status(201).json({ ok: true, reference });
}));
