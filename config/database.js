const { Pool } = require('pg');

const { DATABASE_URL, DB_USER, DB_PASSWORD, DB_HOST, DB_PORT, DB_NAME, DB_SSL } = process.env;

// Use DATABASE_URL, or the separate DB_* settings if it isn't set.
const connection = DATABASE_URL
  ? { connectionString: DATABASE_URL }
  : { user: DB_USER, password: DB_PASSWORD, host: DB_HOST, port: DB_PORT, database: DB_NAME };

function hostOf() {
  try {
    return DATABASE_URL ? new URL(DATABASE_URL).hostname : DB_HOST;
  } catch {
    return DB_HOST;
  }
}

// Hosted databases need TLS; one on this machine or in docker compose usually has none.
const isLocal = ['localhost', '127.0.0.1', '::1', 'db', undefined].includes(hostOf());
const useSsl = DB_SSL ? DB_SSL === 'true' : !isLocal;

const pool = new Pool({
  ...connection,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// An idle connection dropped by the host must not take the whole server down.
pool.on('error', (error) => console.error('Idle database connection lost:', error.message));

module.exports = pool;
