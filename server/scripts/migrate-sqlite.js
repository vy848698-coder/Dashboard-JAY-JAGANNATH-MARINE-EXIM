/**
 * One-off copy of the old SQLite database into MySQL.
 *
 *   npm run migrate-sqlite -- --file=data/dashboard.sqlite
 *
 * Safe to re-run: rows whose email (users) or reference (enquiries) already
 * exist in MySQL are skipped rather than duplicated. Password hashes carry
 * across unchanged, so everyone keeps their existing password.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT } from '../config.js';
import { initDb, pool, q } from '../db.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.length ? rest.join('=') : true];
  }),
);

const file = resolve(ROOT, String(args.file || 'data/dashboard.sqlite'));
if (!existsSync(file)) {
  console.error(`No SQLite file at ${file} — nothing to migrate.`);
  process.exit(1);
}

const sqlite = new DatabaseSync(file, { readOnly: true });
await initDb();

/* ── users ────────────────────────────────────────────────────────── */
const userIdMap = new Map(); // old SQLite id → new MySQL id
let usersAdded = 0;
let usersSkipped = 0;

for (const u of sqlite.prepare('SELECT * FROM users ORDER BY id').all()) {
  const existing = await q.get('SELECT id FROM users WHERE email = ?', [u.email]);
  if (existing) {
    userIdMap.set(u.id, existing.id);
    usersSkipped += 1;
    continue;
  }
  const { insertId } = await q.run(
    `INSERT INTO users
       (email, name, password_hash, role, is_active, token_version, last_login_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [u.email, u.name, u.password_hash, u.role, u.is_active, u.token_version,
     u.last_login_at, u.created_at],
  );
  userIdMap.set(u.id, insertId);
  usersAdded += 1;
}

/* ── enquiries ────────────────────────────────────────────────────── */
const enquiryIdMap = new Map();
let enquiriesAdded = 0;
let enquiriesSkipped = 0;

for (const e of sqlite.prepare('SELECT * FROM enquiries ORDER BY id').all()) {
  const existing = await q.get('SELECT id FROM enquiries WHERE reference = ?', [e.reference]);
  if (existing) {
    enquiryIdMap.set(e.id, existing.id);
    enquiriesSkipped += 1;
    continue;
  }
  const { insertId } = await q.run(
    `INSERT INTO enquiries
       (reference, company, contact_person, email, phone, country, product, packing,
        quantity_mt, discharge_port, incoterm, notes, status, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.reference, e.company, e.contact_person, e.email, e.phone, e.country, e.product,
     e.packing, e.quantity_mt, e.discharge_port, e.incoterm, e.notes, e.status, e.source,
     e.created_at, e.updated_at],
  );
  enquiryIdMap.set(e.id, insertId);
  enquiriesAdded += 1;
}

/* ── notes ────────────────────────────────────────────────────────── */
let notesAdded = 0;
let notesSkipped = 0;

for (const n of sqlite.prepare('SELECT * FROM enquiry_notes ORDER BY id').all()) {
  const enquiryId = enquiryIdMap.get(n.enquiry_id);
  if (!enquiryId) {
    notesSkipped += 1; // its enquiry did not come across
    continue;
  }
  // Notes carry no natural key, so match on enquiry + body + timestamp to stay idempotent.
  const duplicate = await q.get(
    'SELECT id FROM enquiry_notes WHERE enquiry_id = ? AND body = ? AND created_at = ?',
    [enquiryId, n.body, n.created_at],
  );
  if (duplicate) {
    notesSkipped += 1;
    continue;
  }
  await q.run(
    'INSERT INTO enquiry_notes (enquiry_id, user_id, body, created_at) VALUES (?, ?, ?, ?)',
    [enquiryId, userIdMap.get(n.user_id) ?? null, n.body, n.created_at],
  );
  notesAdded += 1;
}

sqlite.close();

console.log('\nMigration complete.');
console.log(`  Users:     ${usersAdded} copied, ${usersSkipped} already present`);
console.log(`  Enquiries: ${enquiriesAdded} copied, ${enquiriesSkipped} already present`);
console.log(`  Notes:     ${notesAdded} copied, ${notesSkipped} skipped`);
console.log(`\nThe SQLite file is untouched at ${file} — keep it until you have verified MySQL.`);

await pool.end();
