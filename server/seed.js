import { randomBytes } from 'node:crypto';
import { config } from './config.js';
import { initDb, pool, q } from './db.js';
import { checkPasswordStrength, hashPassword } from './lib/password.js';
import { isEmail } from './lib/validate.js';

const email = config.seed.email.trim().toLowerCase();

if (!isEmail(email)) {
  console.error('Set SEED_EMAIL in .env to a valid email address, then run `npm run seed` again.');
  process.exit(1);
}

await initDb();

if (await q.get('SELECT 1 AS ok FROM users WHERE email = ?', [email])) {
  console.log(`User ${email} already exists — nothing to do.`);
  console.log('To reset the password, run: npm run create-user -- --reset');
  await pool.end();
  process.exit(0);
}

// Fall back to a generated password so no account is ever created with a guessable one.
const generated = !config.seed.password;
const password = generated ? randomBytes(12).toString('base64url') : config.seed.password;

if (!generated) {
  const weak = checkPasswordStrength(password);
  if (weak) {
    console.error(`SEED_PASSWORD is too weak: ${weak}`);
    console.error('Fix it in .env, or leave SEED_PASSWORD empty to have one generated.');
    await pool.end();
    process.exit(1);
  }
}

await q.run('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)', [
  email,
  config.seed.name,
  await hashPassword(password),
  'owner',
]);

console.log('\nOwner account created.');
console.log(`  Email:    ${email}`);
if (generated) {
  console.log(`  Password: ${password}`);
  console.log('\nThis password is shown once. Save it now, then change it after signing in.');
} else {
  console.log('  Password: (the SEED_PASSWORD from your .env)');
  console.log('\nRemove SEED_PASSWORD from .env once you have signed in.');
}

await pool.end();
