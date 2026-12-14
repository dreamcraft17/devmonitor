-- Opsional: tabel dibuat otomatis saat request pertama (lib/db.ts). Berkas ini untuk referensi/migrasi manual.
CREATE TABLE IF NOT EXISTS devices (
  device_id     text PRIMARY KEY,
  machine_name  text,
  user_name     text,
  os            text,
  model         text,
  serial        text,
  agent_version text,
  label         text, -- nama custom dari admin (mis. "Laptop Budi"), timpa machine_name di UI
  last_seen     timestamptz NOT NULL,
  latest        jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS locations (
  id           bigserial PRIMARY KEY,
  device_id    text NOT NULL,
  collected_at timestamptz NOT NULL,
  public_ip    text,
  city         text,
  region       text,
  country      text,
  lat          double precision NOT NULL,
  lon          double precision NOT NULL
);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS accuracy_m real;
CREATE INDEX IF NOT EXISTS ix_locations_device ON locations (device_id, collected_at DESC);

-- Supabase: tutup akses REST (anon/authenticated). Server memakai koneksi Postgres langsung, jadi tidak terpengaruh.
ALTER TABLE devices   ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS admin_users (
  email         text PRIMARY KEY,
  password_hash text NOT NULL,   -- scrypt$salt$hash; isi lewat `npm run seed`, jangan manual
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;

-- Riwayat metrik 24 jam terakhir (dipangkas otomatis saat snapshot masuk).
CREATE TABLE IF NOT EXISTS metrics (
  device_id text NOT NULL, ts timestamptz NOT NULL,
  cpu real, mem real, disk real, battery real,
  PRIMARY KEY (device_id, ts)
);
ALTER TABLE metrics ENABLE ROW LEVEL SECURITY;

-- Pesan dari admin ke staff (device_id NULL = semua perangkat). Terkirim lewat respons POST /api/snapshots.
CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY, text text NOT NULL, device_id text,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS message_deliveries (
  message_id bigint NOT NULL, device_id text NOT NULL, delivered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, device_id)
);
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_deliveries ENABLE ROW LEVEL SECURITY;
