import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  charset: 'utf8mb4_unicode_ci',
  /* Return DATETIME as 'YYYY-MM-DD HH:MM:SS' strings rather than JS Dates.
     The browser treats those as UTC (see ui.js), which holds because every
     connection below is pinned to UTC. */
  dateStrings: true,
  timezone: 'Z',
  ...(config.db.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
});

/* Pin each pooled connection to UTC so CURRENT_TIMESTAMP defaults and NOW()
   agree with what the front end assumes, whatever the server's own clock is. */
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

/* ── query helpers ────────────────────────────────────────────────── */
export const q = {
  async all(sql, params = []) {
    const [rows] = await pool.query(sql, params);
    return rows;
  },
  async get(sql, params = []) {
    const [rows] = await pool.query(sql, params);
    return rows[0] ?? null;
  },
  async run(sql, params = []) {
    const [result] = await pool.query(sql, params);
    return result;
  },
};

export const STATUSES = ['new', 'in_review', 'quoted', 'won', 'lost'];

/* ── schema ───────────────────────────────────────────────────────── */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
     email         VARCHAR(190) NOT NULL,
     name          VARCHAR(120) NOT NULL DEFAULT '',
     password_hash VARCHAR(255) NOT NULL,
     role          VARCHAR(20)  NOT NULL DEFAULT 'admin',
     is_active     TINYINT(1)   NOT NULL DEFAULT 1,
     token_version INT UNSIGNED NOT NULL DEFAULT 1,
     last_login_at DATETIME     NULL,
     created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (id),
     UNIQUE KEY uniq_users_email (email)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS enquiries (
     id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
     reference      VARCHAR(32)  NOT NULL,
     company        VARCHAR(160) NOT NULL DEFAULT '',
     contact_person VARCHAR(120) NOT NULL DEFAULT '',
     email          VARCHAR(190) NOT NULL DEFAULT '',
     phone          VARCHAR(40)  NOT NULL DEFAULT '',
     country        VARCHAR(80)  NOT NULL DEFAULT '',
     product        VARCHAR(80)  NOT NULL DEFAULT '',
     packing        VARCHAR(80)  NOT NULL DEFAULT '',
     quantity_mt    DOUBLE       NULL,
     discharge_port VARCHAR(120) NOT NULL DEFAULT '',
     incoterm       VARCHAR(20)  NOT NULL DEFAULT '',
     notes          TEXT         NULL,
     status         VARCHAR(20)  NOT NULL DEFAULT 'new',
     source         VARCHAR(40)  NOT NULL DEFAULT 'website',
     created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
     updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (id),
     UNIQUE KEY uniq_enquiries_reference (reference),
     KEY idx_enquiries_status (status),
     KEY idx_enquiries_created (created_at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS enquiry_notes (
     id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
     enquiry_id INT UNSIGNED NOT NULL,
     user_id    INT UNSIGNED NULL,
     body       TEXT         NOT NULL,
     created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (id),
     KEY idx_notes_enquiry (enquiry_id),
     KEY idx_notes_user (user_id),
     CONSTRAINT fk_notes_enquiry FOREIGN KEY (enquiry_id)
       REFERENCES enquiries(id) ON DELETE CASCADE,
     CONSTRAINT fk_notes_user FOREIGN KEY (user_id)
       REFERENCES users(id) ON DELETE SET NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/** Connect, apply the schema, and fail loudly with a usable message. */
export async function initDb() {
  try {
    for (const statement of SCHEMA) await pool.query(statement);
  } catch (err) {
    const where = `${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`;
    if (err.code === 'ECONNREFUSED') {
      throw new Error(`Cannot reach MySQL at ${where}. Is the server running?`);
    }
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      throw new Error(`MySQL refused the credentials for ${where}. Check DB_USER and DB_PASSWORD.`);
    }
    if (err.code === 'ER_BAD_DB_ERROR') {
      throw new Error(
        `The database "${config.db.database}" does not exist. Create it first:\n` +
        `  CREATE DATABASE ${config.db.database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
      );
    }
    throw err;
  }
}
