# Jay Jagannath Marine Exim — Enquiry Dashboard

Private dashboard where the client signs in to read and work through the quotation
enquiries submitted on the public website.

Node + Express + MySQL on the server. Plain HTML, CSS and ES modules on the front —
no build step, no framework, matching the public site's approach.

---

## Project structure

```
Dashboard-JAY JAGANNATH MARINE EXIM/
├── package.json
├── .env.example             # copy to .env and fill in
├── .gitignore
├── data/                    # old SQLite file, kept only for migration (git-ignored)
├── server/
│   ├── index.js             # express app, routes, static hosting
│   ├── config.js            # .env loader + validated config
│   ├── db.js                # mysql2 pool, schema, async query helpers
│   ├── seed.js              # creates the first admin account
│   ├── lib/
│   │   ├── password.js      # scrypt hashing + strength check
│   │   ├── token.js         # HMAC-signed session tokens
│   │   └── validate.js      # input trimming, coercion, HttpError
│   ├── middleware/
│   │   ├── auth.js          # loadUser / requireAuth
│   │   ├── cookies.js       # cookie parsing + session cookie helpers
│   │   ├── rateLimit.js     # fixed-window limiter
│   │   └── errors.js        # 404 + central error handler
│   ├── routes/
│   │   ├── auth.js          # login, logout, me, change-password
│   │   ├── enquiries.js     # list, stats, detail, status, notes, CSV
│   │   └── intake.js        # PUBLIC endpoint the website posts to
│   └── scripts/
│       └── create-user.js   # add a user / reset a password
└── public/
    ├── login.html           # sign-in page
    ├── dashboard.html       # dashboard shell
    └── assets/
        ├── css/
        │   ├── tokens.css   # brand tokens — mirrored from the public site
        │   ├── login.css
        │   └── app.css
        ├── js/
        │   ├── api.js       # fetch wrapper
        │   ├── ui.js        # escaping, dates, toasts
        │   ├── login.js
        │   └── dashboard.js
        └── img/             # logo + favicons, copied from the site
```

---

## First run

You need a running MySQL 8 or MariaDB 10.4+ (XAMPP's bundled MariaDB is fine locally).
Create the database and a dedicated user for it first:

```sql
CREATE DATABASE jjme_dashboard CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'jjme'@'localhost' IDENTIFIED BY 'a-strong-password';
GRANT ALL PRIVILEGES ON jjme_dashboard.* TO 'jjme'@'localhost';
FLUSH PRIVILEGES;
```

Then:

```bash
npm install
cp .env.example .env          # then edit .env — see below
npm run seed                  # creates the owner account, prints the password once
npm start                     # http://localhost:4000
```

The tables are created automatically on first start. If the database is unreachable or
the credentials are wrong, the server says so and exits rather than starting and failing
on the first request.

`npm run dev` does the same with auto-restart on file changes.

### Filling in `.env`

Generate the two secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"   # INTAKE_KEY
```

Set `SEED_EMAIL` to the client's address. Leave `SEED_PASSWORD` empty and `npm run seed`
generates a strong password and prints it once — that is the safer path.

### Managing users

```bash
npm run create-user -- --email=ops@example.com --name="Ops Desk"
npm run create-user -- --email=ops@example.com --reset
```

A password reset bumps `token_version`, which signs that user out of every device.

### Migrating from the old SQLite database

The dashboard originally stored data in SQLite. To copy an old file across:

```bash
npm run migrate-sqlite -- --file=data/dashboard.sqlite
```

Users, enquiries and internal notes come over with their password hashes and timestamps
intact, so everyone keeps their existing password. It is safe to re-run — rows already
present in MySQL are skipped, not duplicated — and it never modifies the SQLite file.

---

## Connecting the public website

The website's enquiry form posts to `POST /api/public/enquiries` with the shared
`INTAKE_KEY` header. Add the origin to `ALLOWED_ORIGINS` in `.env` first.

```js
await fetch('https://dashboard.example.com/api/public/enquiries', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Intake-Key': INTAKE_KEY },
  body: JSON.stringify({
    company: 'Orient Cement PLC',
    contactPerson: 'Nguyen Tran',
    email: 'buyer@orientcement.vn',
    country: 'Vietnam',
    product: 'Fly Ash — Class F',
    packing: '1000 kg Jumbo Bag',
    quantityMt: 5000,
    dischargePort: 'Ho Chi Minh',
    incoterm: 'CFR',
    notes: 'Fineness < 12% retained on 45 micron.',
    website: '',            // honeypot — must stay empty
  }),
});
// → { ok: true, reference: "JJME-202608-0001" }
```

The field names line up with the form already on `calculator.html`.

> **Note on the intake key.** It ships in the website's client-side JavaScript, so treat
> it as a spam filter rather than a secret — it stops drive-by posting, not a determined
> reader. The rate limit and honeypot carry the rest of the load. If enquiry volume ever
> justifies it, move the call behind a small serverless proxy so the key stays server-side.

---

## API

| Method | Path | Auth | Purpose |
| ------ | ---- | ---- | ------- |
| `POST` | `/api/auth/login` | — | Sign in; sets the session cookie |
| `POST` | `/api/auth/logout` | — | Clear the session |
| `GET` | `/api/auth/me` | session | Current user |
| `POST` | `/api/auth/change-password` | session | Change password, sign out other devices |
| `GET` | `/api/enquiries` | session | List — `?page`, `?perPage`, `?status`, `?q`, `?sort`, `?dir` |
| `GET` | `/api/enquiries/stats` | session | Tile counts and a 30-day trend |
| `GET` | `/api/enquiries/export.csv` | session | CSV of every enquiry |
| `GET` | `/api/enquiries/:id` | session | One enquiry plus its internal notes |
| `PATCH` | `/api/enquiries/:id` | session | Change status |
| `POST` | `/api/enquiries/:id/notes` | session | Add an internal note |
| `DELETE` | `/api/enquiries/:id` | session | Delete an enquiry |
| `POST` | `/api/public/enquiries` | intake key | Website submits an enquiry |
| `GET` | `/api/health` | — | Liveness check |

Enquiry statuses: `new` → `in_review` → `quoted` → `won` / `lost`.

---

## Security notes

- Passwords hashed with **scrypt** (N=16384), unique salt per password.
- Sessions are **HMAC-signed tokens in an httpOnly, SameSite=Lax cookie**; `Secure` is
  added automatically when `NODE_ENV=production`.
- `token_version` on each user invalidates every outstanding session on password change.
- Login is rate-limited per IP+email; the public intake endpoint per IP.
- Sign-in runs a password verification even for unknown accounts, so a wrong email and a
  wrong password take the same time.
- All enquiry text is escaped before it reaches the DOM, and CSV cells starting with
  `= + - @` are prefixed so spreadsheets do not execute them.
- `SESSION_SECRET` and `INTAKE_KEY` must be strong in production — the server refuses to
  start with placeholder values when `NODE_ENV=production`.

---

## Deploying

Any host that runs a persistent Node process (Railway, Render, Fly.io, a VPS), plus a
MySQL 8 or MariaDB 10.4+ database. Most of those hosts offer managed MySQL; PlanetScale
and Aiven work too. Set the `.env` values as environment variables, and `DB_SSL=1` when
the database is on a different host from the app.

The app creates its own tables on first start, so deployment is: create an empty
database, set the variables, start the process, then `npm run seed` once.

Back up the database on a schedule — it is the only stateful thing here:

```bash
mysqldump -u jjme -p --single-transaction jjme_dashboard > backup-$(date +%F).sql
```

---

## Design

Brand tokens in `public/assets/css/tokens.css` are copied from the public site so the two
stay visually identical:

| Token | Value | Use |
| ----- | ----- | --- |
| `--navy` | `#112A46` | base backgrounds and headers |
| `--gold` | `#D4AF37` | key actions and main buttons |
| `--teal` | `#0A6B74` | active accents and hover states |
| `--white` | `#FFFFFF` | content backgrounds |

Headings use **Cinzel**, body text **Montserrat** — as on the website. If the brand
palette changes, edit `tokens.css` and the matching block in the site's `styles.css`.
