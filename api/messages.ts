import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/auth';
import { db, ready, withDbTimeout } from '../lib/db';
import { pingAgents } from '../lib/messages';

const TTL_MINUTES = 15; // pesan yang tak sempat terkirim (perangkat mati) dibuang agar tidak muncul basi

// Admin: POST kirim pesan (deviceId kosong = semua perangkat), GET daftar pesan terbaru.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    await withDbTimeout(ready());
    const sql = db();

    if (req.method === 'POST') {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const text = typeof b.text === 'string' ? b.text.trim() : '';
      if (!text || text.length > 300) return res.status(400).json({ error: 'Pesan wajib diisi, maksimal 300 karakter.' });
      const deviceId = typeof b.deviceId === 'string' && b.deviceId ? b.deviceId.slice(0, 100) : null;
      const row = await withDbTimeout((async () => {
        if (deviceId) {
          const d = await sql`SELECT 1 FROM devices WHERE device_id = ${deviceId}`;
          if (!d.length) return null;
        }
        const [r] = await sql`
          INSERT INTO messages (text, device_id, expires_at)
          VALUES (${text}, ${deviceId}, now() + make_interval(mins => ${TTL_MINUTES})) RETURNING id`;
        await sql`DELETE FROM message_deliveries WHERE message_id IN (SELECT id FROM messages WHERE created_at < now() - interval '7 days')`;
        await sql`DELETE FROM messages WHERE created_at < now() - interval '7 days'`;
        return r;
      })());
      if (row === null) return res.status(404).json({ error: 'Perangkat tidak ditemukan.' });
      const pushed = await pingAgents(deviceId);
      return res.status(201).json({ id: Number(row.id), pushed });
    }

    if (req.method === 'GET') {
      const rows = await withDbTimeout(sql`
        SELECT m.id, m.text, m.device_id, m.created_at, m.expires_at, d.machine_name,
               (SELECT count(*) FROM message_deliveries x WHERE x.message_id = m.id)::int AS delivered
        FROM messages m LEFT JOIN devices d ON d.device_id = m.device_id
        ORDER BY m.id DESC LIMIT 20`);
      return res.status(200).json(rows.map((r) => ({
        id: Number(r.id), text: r.text, deviceId: r.device_id, target: r.machine_name ?? null,
        createdAt: new Date(r.created_at).toISOString(), expired: new Date(r.expires_at).getTime() < Date.now(),
        delivered: r.delivered,
      })));
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  } catch (e) {
    if (e instanceof Error && e.message === 'DB_TIMEOUT') return res.status(503).json({ error: 'Koneksi database lambat, coba lagi.' });
    throw e;
  }
}
