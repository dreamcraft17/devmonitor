import type { VercelRequest, VercelResponse } from '@vercel/node';
import { config, misconfigured, safeEq } from '../lib/auth';
import { ready } from '../lib/db';
import { activeScreen, claimMessages } from '../lib/messages';

// Dipanggil agent (X-Api-Key) saat dibangunkan sinyal Realtime: ambil pesan yang menunggu.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).end(); }
  if (misconfigured()) return res.status(500).end();
  const key = String(req.headers['x-api-key'] || '');
  if (!key || !safeEq(key, config.apiKey())) return res.status(401).end();
  const deviceId = String(req.query.deviceId || '').slice(0, 100);
  if (!deviceId) return res.status(400).end();
  await ready();
  const messages = await claimMessages(deviceId);
  const screen = await activeScreen(deviceId);
  return res.status(200).json({ messages, screen });
}
