import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Sesi login admin: cookie bertanda tangan HMAC (kunci diturunkan dari API_KEY), HttpOnly + Secure + SameSite=Strict.
const COOKIE = 'dm_session';
const TTL_SECONDS = 12 * 3600;

const key = () => createHmac('sha256', 'dm-session-v1').update(process.env.API_KEY || '').digest();
const b64u = (b: Buffer) => b.toString('base64url');
const sign = (body: string) => b64u(createHmac('sha256', key()).update(body).digest());

export function issueSession(res: VercelResponse, email: string) {
  const body = b64u(Buffer.from(JSON.stringify({ e: email, x: Math.floor(Date.now() / 1000) + TTL_SECONDS })));
  res.setHeader('Set-Cookie', `${COOKIE}=${body}.${sign(body)}; Path=/; Max-Age=${TTL_SECONDS}; HttpOnly; Secure; SameSite=Strict`);
}

export function clearSession(res: VercelResponse) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
}

/** Email dari cookie sesi yang sah dan belum kedaluwarsa, atau null. */
export function readSession(req: VercelRequest): string | null {
  const raw = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [body, mac] = raw.slice(COOKIE.length + 1).split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body)), got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return typeof p.e === 'string' && typeof p.x === 'number' && p.x > Date.now() / 1000 ? p.e : null;
  } catch { return null; }
}
