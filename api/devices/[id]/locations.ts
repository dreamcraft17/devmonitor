import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../../lib/auth';
import { db, ready } from '../../../lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  const id = String(req.query.id || '');
  const limit = Math.min(Math.max(parseInt(String(req.query.limit || '200'), 10) || 200, 1), 2000);
  await ready();
  const rows = await db()`
    SELECT collected_at, public_ip, city, region, country, lat, lon, source, accuracy_m FROM locations
    WHERE device_id = ${id} ORDER BY collected_at DESC LIMIT ${limit}`;
  res.status(200).json(rows.map((r) => ({
    collectedAt: new Date(r.collected_at).toISOString(),
    publicIp: r.public_ip, city: r.city, region: r.region, country: r.country, lat: r.lat, lon: r.lon,
    source: r.source ?? 'ip', accuracyM: r.accuracy_m === null ? null : Math.round(r.accuracy_m),
  })));
}
