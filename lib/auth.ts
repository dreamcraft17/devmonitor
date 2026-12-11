import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { db, ready } from './db';

const sha = (s: string) => createHash('sha256').update(s).digest();
export const safeEq = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

export const config = {
  apiKey: () => process.env.API_KEY || '',
  offlineHours: () => Number(process.env.OFFLINE_AFTER_HOURS) || 24,
};

/** Env wajib: tolak bila kunci lemah atau kosong supaya tidak pernah jalan "terbuka". */
export function misconfigured(): string | null {
  if (config.apiKey().length < 16) return 'API_KEY belum diisi (minimal 16 karakter)';
  return null;
}

/** Format hash: scrypt$<salt hex>$<hash hex>. */
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw: string, stored: string): boolean {
  const [, saltHex, hashHex] = stored.split('$');
  const expected = Buffer.from(hashHex || '', 'hex');
  const actual = scryptSync(pw, Buffer.from(saltHex || '', 'hex'), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const DUMMY = hashPassword('dummy-password-for-timing');

/** Login admin = HTTP Basic (email:password) dicocokkan ke tabel admin_users. */
export async function isAdmin(req: VercelRequest): Promise<boolean> {
  const h = String(req.headers.authorization || '');
  if (!/^basic /i.test(h)) return false;
  const decoded = Buffer.from(h.slice(6), 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 0) return false;
  const email = decoded.slice(0, i).trim().toLowerCase();
  await ready();
  const rows = await db()`SELECT password_hash FROM admin_users WHERE email = ${email}`;
  // Selalu hitung scrypt (hash palsu bila user tak ada) agar waktu respons tidak membocorkan keberadaan user.
  const ok = verifyPassword(decoded.slice(i + 1), rows[0]?.password_hash ?? DUMMY);
  return ok && rows.length > 0;
}

/** Pagar untuk endpoint admin. Mengembalikan true bila boleh lanjut; kalau tidak, respons sudah dikirim. */
export async function requireAdmin(req: VercelRequest, res: VercelResponse): Promise<boolean> {
  res.setHeader('Cache-Control', 'no-store');
  const bad = misconfigured();
  if (bad) { res.status(500).json({ error: bad }); return false; }
  if (!(await isAdmin(req))) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Device Monitor", charset="UTF-8"');
    res.status(401).send('Unauthorized');
    return false;
  }
  return true;
}
