import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/auth';
import { readSession } from '../lib/session';
import { db, ready } from '../lib/db';
import { activeScreen, pingAgents } from '../lib/messages';

// Admin: POST {deviceId, action:'start'|'stop'} memulai/menghentikan "lihat layar"; GET ?deviceId= cek sesi aktif.
// Sesi berjalan sampai admin menekan Hentikan (tidak ada batas waktu otomatis).
// Frame gambar TIDAK lewat server ini: perangkat -> Supabase Realtime (topik acak sekali pakai) -> browser admin.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  res.setHeader('Cache-Control', 'no-store');
  await ready();
  const sql = db();

  if (req.method === 'GET') {
    const deviceId = String(req.query.deviceId || '').slice(0, 100);
    return res.status(200).json({ screen: deviceId ? await activeScreen(deviceId) : null });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).end(); }

  const b = (req.body ?? {}) as Record<string, unknown>;
  const mode = b.mode === 'thumb' ? 'thumb' : 'full'; // thumb = gambar kecil untuk "dinding layar", kedaluwarsa 10 menit
  const bulk = Array.isArray(b.deviceIds)
    ? [...new Set(b.deviceIds.filter((x): x is string => typeof x === 'string' && x.length > 0).map((x) => x.slice(0, 100)))].slice(0, 100)
    : null;
  const deviceId = typeof b.deviceId === 'string' ? b.deviceId.slice(0, 100) : '';
  const ids = bulk ?? (deviceId ? [deviceId] : []);
  if (!ids.length) return res.status(400).json({ error: 'deviceId wajib diisi.' });

  if (b.action === 'stop') {
    await sql`UPDATE screen_sessions SET stopped_at = now() WHERE device_id = ANY(${ids}::text[]) AND stopped_at IS NULL`;
    const pushed = await pingAgents(ids.length === 1 ? ids[0] : null);
    return res.status(200).json({ stopped: true, pushed });
  }
  if (b.action !== 'start') return res.status(400).json({ error: 'action harus start atau stop.' });

  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return res.status(503).json({ error: 'Realtime belum dikonfigurasi di server (SUPABASE_URL / SUPABASE_ANON_KEY).' });

  const known = new Set((await sql`SELECT device_id FROM devices WHERE device_id = ANY(${ids}::text[])`).map((r) => r.device_id as string));
  const targets = ids.filter((i) => known.has(i));
  if (!targets.length) return res.status(404).json({ error: 'Perangkat tidak ditemukan.' });

  const who = (readSession(req) ?? (String(req.headers.authorization || '').startsWith('Basic ')
    ? Buffer.from(String(req.headers.authorization).slice(6), 'base64').toString('utf8').split(':')[0] : '')).slice(0, 100);
  // Sesi penuh: expires_at jauh ke depan (kolom NOT NULL), dihentikan lewat stopped_at. Sesi thumb: 10 menit, dashboard memperbarui.
  const expires = new Date(Date.now() + (mode === 'thumb' ? 10 * 60_000 : 100 * 365 * 86_400_000)).toISOString();
  const sessions = await sql.begin(async (tx) => {
    await tx`UPDATE screen_sessions SET stopped_at = now() WHERE device_id = ANY(${targets}::text[]) AND stopped_at IS NULL`;
    const out: { deviceId: string; sessionId: number; topic: string; expiresAt: string }[] = [];
    for (const id of targets) {
      const token = randomBytes(24).toString('hex'); // topik tak bisa ditebak; hanya admin & perangkat ini yang tahu
      const [row] = await tx`
        INSERT INTO screen_sessions (device_id, token, requested_by, expires_at, mode)
        VALUES (${id}, ${token}, ${who}, ${expires}::timestamptz, ${mode}) RETURNING id, expires_at`;
      out.push({ deviceId: id, sessionId: Number(row.id), topic: `screen-${token}`, expiresAt: new Date(row.expires_at).toISOString() });
    }
    return out;
  });
  const pushed = await pingAgents(targets.length === 1 ? targets[0] : null);
  if (bulk) return res.status(201).json({ sessions, mode, realtimeUrl: url, realtimeKey: anon, pushed });
  const one = sessions[0];
  return res.status(201).json({ sessionId: one.sessionId, topic: one.topic, expiresAt: one.expiresAt, mode, realtimeUrl: url, realtimeKey: anon, pushed });
}
