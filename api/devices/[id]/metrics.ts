import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../../lib/auth';
import { db, ready } from '../../../lib/db';

// Riwayat metrik perangkat (default 24 jam) untuk grafik di dashboard.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  res.setHeader('Cache-Control', 'no-store');
  const id = String(req.query.id || '');
  const hours = Math.min(Math.max(parseInt(String(req.query.hours || '24'), 10) || 24, 1), 24);
  await ready();
  const rows = await db()`
    SELECT ts, cpu, mem, disk, battery FROM metrics
    WHERE device_id = ${id} AND ts > now() - make_interval(hours => ${hours})
    ORDER BY ts ASC LIMIT 3000`;
  res.status(200).json(rows.map((r) => ({
    t: new Date(r.ts).getTime(), cpu: r.cpu, mem: r.mem, disk: r.disk, battery: r.battery,
  })));
}
