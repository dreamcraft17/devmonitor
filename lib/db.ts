import postgres from 'postgres';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

let _sql: ReturnType<typeof postgres> | null = null;
let _ready: Promise<void> | null = null;

/** Satu koneksi per instance function (serverless); pakai URL "pooled" dari Neon/Vercel Postgres. */
export function db() {
  if (!url) throw new Error('DATABASE_URL belum diisi');
  if (!_sql) _sql = postgres(url, { max: 1, idle_timeout: 20, connect_timeout: 10 });
  return _sql;
}

/** Buat tabel bila belum ada (idempoten, sekali per cold start). */
export function ready(): Promise<void> {
  if (!_ready) {
    const sql = db();
    _ready = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS devices (
        device_id text PRIMARY KEY, machine_name text, user_name text, os text, model text, serial text,
        agent_version text, last_seen timestamptz NOT NULL, latest jsonb NOT NULL)`;
      await sql`CREATE TABLE IF NOT EXISTS locations (
        id bigserial PRIMARY KEY, device_id text NOT NULL, collected_at timestamptz NOT NULL,
        public_ip text, city text, region text, country text, lat double precision NOT NULL, lon double precision NOT NULL)`;
      await sql`CREATE INDEX IF NOT EXISTS ix_locations_device ON locations (device_id, collected_at DESC)`;
    })().catch((e) => { _ready = null; throw e; });
  }
  return _ready;
}
