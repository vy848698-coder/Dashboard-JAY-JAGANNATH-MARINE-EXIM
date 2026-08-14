/**
 * Add a dashboard user, or reset an existing one's password.
 *
 *   npm run create-user -- --email=ops@example.com --name="Ops Desk"
 *   npm run create-user -- --email=ops@example.com --reset
 *   npm run create-user -- --email=ops@example.com --password="..." --reset
 *
 * With no --password, a strong one is generated and printed once.
 */
import { randomBytes } from 'node:crypto';
import { initDb, pool, q } from '../db.js';
import { checkPasswordStrength, hashPassword } from '../lib/password.js';
import { isEmail } from '../lib/validate.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.length ? rest.join('=') : true];
  }),
);

const email = String(args.email || '').trim().toLowerCase();
if (!isEmail(email)) {
  console.error('Usage: npm run create-user -- --email=someone@example.com [--name="Name"] [--reset]');
  process.exit(1);
}

const generated = !args.password;
const password = generated ? randomBytes(12).toString('base64url') : String(args.password);

if (!generated) {
  const weak = checkPasswordStrength(password);
  if (weak) {
    console.error(weak);
    process.exit(1);
  }
}

await initDb();

const existing = await q.get('SELECT id FROM users WHERE email = ?', [email]);
const hash = await hashPassword(password);

if (existing) {
  if (!args.reset) {
    console.error(`${email} already exists. Add --reset to set a new password.`);
    await pool.end();
    process.exit(1);
  }
  // Bumping token_version signs the user out everywhere.
  await q.run(
    'UPDATE users SET password_hash = ?, is_active = 1, token_version = token_version + 1 WHERE id = ?',
    [hash, existing.id],
  );
  console.log(`\nPassword reset for ${email}. All existing sessions were signed out.`);
} else {
  await q.run('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)', [
    email,
    String(args.name || ''),
    hash,
    String(args.role || 'owner'),
  ]);
  console.log(`\nUser ${email} created.`);
}

if (generated) console.log(`  Password: ${password}\n\nShown once — save it now.`);

await pool.end();
