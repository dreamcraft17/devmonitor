import type { VercelRequest, VercelResponse } from '@vercel/node';
import { clearSession } from '../lib/session';

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).end(); }
  clearSession(res);
  return res.status(200).json({ ok: true });
}
