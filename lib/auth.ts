import { createHash, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const sha = (s: string) => createHash('sha256').update(s).digest();
export const safeEq = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

export const config = {
  apiKey: () => process.env.API_KEY || '',
  adminUser: () => process.env.ADMIN_USER || 'admin',
  adminPassword: () => process.env.ADMIN_PASSWORD || '',
  offlineHours: () => Number(process.env.OFFLINE_AFTER_HOURS) || 24,
};

/** Env wajib: tolak bila kunci/password lemah atau kosong supaya tidak pernah jalan "terbuka". */
export function misconfigured(): string | null {
  if (config.apiKey().length < 16) return 'API_KEY belum diisi (minimal 16 karakter)';
  if (config.adminPassword().length < 8) return 'ADMIN_PASSWORD belum diisi (minimal 8 karakter)';
  return null;
}

export function isAdmin(req: VercelRequest): boolean {
  const h = String(req.headers.authorization || '');
  if (!/^basic /i.test(h)) return false;
  const decoded = Buffer.from(h.slice(6), 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 0) return false;
  // Evaluasi keduanya (tanpa short-circuit) agar waktu respons tidak membocorkan user yang benar.
  const u = safeEq(decoded.slice(0, i), config.adminUser());
  const p = safeEq(decoded.slice(i + 1), config.adminPassword());
  return u && p;
}

/** Pagar untuk endpoint admin. Mengembalikan true bila boleh lanjut; kalau tidak, respons sudah dikirim. */
export function requireAdmin(req: VercelRequest, res: VercelResponse): boolean {
  res.setHeader('Cache-Control', 'no-store');
  const bad = misconfigured();
  if (bad) { res.status(500).json({ error: bad }); return false; }
  if (!isAdmin(req)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Device Monitor", charset="UTF-8"');
    res.status(401).send('Unauthorized');
    return false;
  }
  return true;
}
