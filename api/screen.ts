import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/auth';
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
  const deviceId = typeof b.deviceId === 'string' ? b.deviceId.slice(0, 100) : '';
  if (!deviceId) return res.status(400).json({ error: 'deviceId wajib diisi.' });
  const dev = await sql`SELECT 1 FROM devices WHERE device_id = ${deviceId}`;
  if (!dev.length) return res.status(404).json({ error: 'Perangkat tidak ditemukan.' });

  if (b.action === 'stop') {
    await sql`UPDATE screen_sessions SET stopped_at = now() WHERE device_id = ${deviceId} AND stopped_at IS NULL`;
    const pushed = await pingAgents(deviceId);
    return res.status(200).json({ stopped: true, pushed });
  }
  if (b.action !== 'start') return res.status(400).json({ error: 'action harus start atau stop.' });

  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return res.status(503).json({ error: 'Realtime belum dikonfigurasi di server (SUPABASE_URL / SUPABASE_ANON_KEY).' });

  await sql`UPDATE screen_sessions SET stopped_at = now() WHERE device_id = ${deviceId} AND stopped_at IS NULL`;
  const token = randomBytes(24).toString('hex'); // topik tak bisa ditebak; hanya admin & perangkat ini yang tahu
  const who = String((req.headers.authorization || '').toString().startsWith('Basic ')
    ? Buffer.from(String(req.headers.authorization).slice(6), 'base64').toString('utf8').split(':')[0] : '').slice(0, 100);
  // expires_at jauh ke depan (kolom NOT NULL); sesi nyata dihentikan lewat stopped_at saja
  const [row] = await sql`
    INSERT INTO screen_sessions (device_id, token, requested_by, expires_at)
    VALUES (${deviceId}, ${token}, ${who}, now() + interval '100 years')
    RETURNING id, expires_at`;
  const pushed = await pingAgents(deviceId);
  return res.status(201).json({
    sessionId: Number(row.id), topic: `screen-${token}`, expiresAt: new Date(row.expires_at).toISOString(),
    realtimeUrl: url, realtimeKey: anon, pushed,
  });
}
