import type { VercelRequest, VercelResponse } from '@vercel/node';
import { config, requireAdmin } from '../../../lib/auth';
import { db, ready } from '../../../lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  const id = String(req.query.id || '');
  await ready();
  const [r] = await db()`SELECT latest, last_seen FROM devices WHERE device_id = ${id}`;
  if (!r) return res.status(404).end();
  res.status(200).json({
    snapshot: r.latest,
    lastSeen: new Date(r.last_seen).toISOString(),
    offline: Date.now() - new Date(r.last_seen).getTime() > config.offlineHours() * 3600_000,
  });
}
