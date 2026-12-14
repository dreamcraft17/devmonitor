import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isAdmin, misconfigured } from '../lib/auth';

// Dashboard dilayani lewat function (bukan /public) agar ikut dilindungi login admin.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (misconfigured()) return res.status(500).send('Server belum dikonfigurasi.');
  // Belum login → halaman login (200, tanpa WWW-Authenticate supaya tidak muncul prompt bawaan browser).
  const page = (await isAdmin(req)) ? 'dashboard.html' : 'login.html';
  // OSM menolak tile (403) tanpa Referer; kirim hanya origin ke situs lain, bukan path.
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.status(200).send(readFileSync(join(process.cwd(), page), 'utf8'));
}
