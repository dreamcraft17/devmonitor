import postgres from 'postgres';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

let _sql: ReturnType<typeof postgres> | null = null;
let _lastUse = 0;
// Instance serverless dibekukan di antara request; koneksi yang menganggur lama bisa sudah dimatikan pooler
// tanpa instance tahu, lalu query berikutnya menggantung sampai timeout. Koneksi yang lama tak dipakai dibuang.
const STALE_MS = 10_000;
let _ready: Promise<void> | null = null;

const isSupabase = /supabase\.(co|com)/.test(url);
// Transaction pooler Supabase (port 6543) tidak mendukung prepared statements.
const isTxPooler = /:6543\b/.test(url) || url.includes('pooler.supabase.com:6543');

/**
 * Satu koneksi per instance function (serverless).
 * Supabase: pakai connection string "Transaction pooler" (port 6543); SSL dipaksa aktif.
 */
export function db() {
  if (!url) throw new Error('DATABASE_URL belum diisi');
  const now = Date.now();
  if (_sql && now - _lastUse > STALE_MS) { const old = _sql; _sql = null; old.end({ timeout: 1 }).catch(() => {}); }
  _lastUse = now;
  if (!_sql) {
    _sql = postgres(url, {
      max: 1,
      // idle_timeout dimatikan (0): instance serverless bisa dibekukan lalu dibangunkan lagi
      // tepat saat timer idle_timeout ini mau menembak, membunuh koneksi di tengah query baru
      // (CONNECTION_DESTROYED). Recycle koneksi basi sudah ditangani manual lewat STALE_MS di atas.
      idle_timeout: 0,
      connect_timeout: 10,
      ...(isSupabase ? { ssl: 'require' as const } : {}),
      ...(isTxPooler ? { prepare: false } : {}),
    });
  }
  return _sql;
}

/**
 * Pooler Supabase kadang mematikan koneksi tanpa mengirim error (bukan CONNECTION_DESTROYED yang
 * langsung ketahuan, tapi diam saja) — query jadi menggantung sampai timeout keras Vercel (300 detik)
 * yang membunuhnya, bikin request kelihatan macet bukan gagal. Bungkus kerja DB dengan batas waktu
 * sendiri: kalau kelewat, buang koneksi yang nyangkut itu (biar request berikutnya dapat koneksi baru)
 * dan lempar error cepat supaya endpoint bisa langsung balas gagal, bukan diam 5 menit.
 */
export async function withDbTimeout<T>(p: Promise<T>, ms = 8000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      if (_sql) { const old = _sql; _sql = null; old.end({ timeout: 1 }).catch(() => {}); }
      reject(new Error('DB_TIMEOUT'));
    }, ms);
  });
  try { return await Promise.race([p, timeout]); } finally { clearTimeout(timer!); }
}

/** Buat tabel bila belum ada (idempoten, sekali per cold start). */
export function ready(): Promise<void> {
  if (!_ready) {
    const sql = db();
    _ready = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS devices (
        device_id text PRIMARY KEY, machine_name text, user_name text, os text, model text, serial text,
        agent_version text, last_seen timestamptz NOT NULL, latest jsonb NOT NULL)`;
      await sql`ALTER TABLE devices ADD COLUMN IF NOT EXISTS label text`;
      await sql`CREATE TABLE IF NOT EXISTS locations (
        id bigserial PRIMARY KEY, device_id text NOT NULL, collected_at timestamptz NOT NULL,
        public_ip text, city text, region text, country text, lat double precision NOT NULL, lon double precision NOT NULL)`;
      await sql`ALTER TABLE locations ADD COLUMN IF NOT EXISTS source text`;
      await sql`ALTER TABLE locations ADD COLUMN IF NOT EXISTS accuracy_m real`;
      await sql`CREATE INDEX IF NOT EXISTS ix_locations_device ON locations (device_id, collected_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS admin_users (
        email text PRIMARY KEY, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS metrics (
        device_id text NOT NULL, ts timestamptz NOT NULL, cpu real, mem real, disk real, battery real,
        PRIMARY KEY (device_id, ts))`;
      await sql`CREATE TABLE IF NOT EXISTS messages (
        id bigserial PRIMARY KEY, text text NOT NULL, device_id text,
        created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL)`;
      await sql`CREATE TABLE IF NOT EXISTS message_deliveries (
        message_id bigint NOT NULL, device_id text NOT NULL, delivered_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (message_id, device_id))`;
      await sql`CREATE TABLE IF NOT EXISTS screen_sessions (
        id bigserial PRIMARY KEY, device_id text NOT NULL, token text NOT NULL, requested_by text,
        started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, stopped_at timestamptz)`;
      await sql`ALTER TABLE screen_sessions ADD COLUMN IF NOT EXISTS mode text`;
      await sql`CREATE INDEX IF NOT EXISTS ix_screen_device ON screen_sessions (device_id, started_at DESC)`;
      // Supabase membuka tabel schema public lewat REST API (anon key). RLS tanpa policy = tertutup untuk anon;
      // koneksi Postgres langsung dari server (role postgres) tetap bisa baca/tulis.
      // Hanya ALTER kalau RLS belum aktif: ALTER butuh lock eksklusif dan bisa membekukan semua request.
      const off = await sql`SELECT relname FROM pg_class WHERE relname IN ('devices','locations','admin_users','metrics','messages','message_deliveries','screen_sessions')
        AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity`;
      for (const r of off) await sql.unsafe(`ALTER TABLE ${r.relname} ENABLE ROW LEVEL SECURITY`);
    })().catch((e) => { _ready = null; throw e; });
  }
  return _ready;
}
