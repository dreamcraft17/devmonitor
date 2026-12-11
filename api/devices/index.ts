import type { VercelRequest, VercelResponse } from '@vercel/node';
import { config, requireAdmin } from '../../lib/auth';
import { db, ready } from '../../lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).end(); }
  await ready();
  const rows = await db()`SELECT latest, last_seen, label FROM devices ORDER BY last_seen DESC`;
  const limit = config.offlineHours() * 3600_000;
  const now = Date.now();
  res.status(200).json(rows.map((r) => ({
    snapshot: r.latest,
    lastSeen: new Date(r.last_seen).toISOString(),
    offline: now - new Date(r.last_seen).getTime() > limit,
    label: r.label,
  })));
}
