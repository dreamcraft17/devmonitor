import type { VercelRequest, VercelResponse } from '@vercel/node';
import { config, requireAdmin } from '../../../lib/auth';
import { db, ready } from '../../../lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  const id = String(req.query.id || '');
  await ready();

  if (req.method === 'PATCH') {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) || null : null;
    const [r] = await db()`UPDATE devices SET label = ${label} WHERE device_id = ${id} RETURNING device_id`;
    if (!r) return res.status(404).end();
    return res.status(200).json({ ok: true, label });
  }
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET, PATCH'); return res.status(405).end(); }

  const [r] = await db()`SELECT latest, last_seen, label FROM devices WHERE device_id = ${id}`;
  if (!r) return res.status(404).end();
  res.status(200).json({
    snapshot: r.latest,
    lastSeen: new Date(r.last_seen).toISOString(),
    offline: Date.now() - new Date(r.last_seen).getTime() > config.offlineHours() * 3600_000,
    label: r.label,
  });
}
