import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../lib/auth';

// Dashboard dilayani lewat function (bukan /public) agar ikut dilindungi login admin.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await requireAdmin(req, res))) return;
  const html = readFileSync(join(process.cwd(), 'dashboard.html'), 'utf8');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  // OSM menolak tile (403) tanpa Referer; kirim hanya origin ke situs lain, bukan path.
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.status(200).send(html);
}
