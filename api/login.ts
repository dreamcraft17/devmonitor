import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkCredentials, misconfigured } from '../lib/auth';
import { issueSession } from '../lib/session';

// Halaman login mengirim {email, password}; sukses = cookie sesi (HttpOnly) lalu dashboard dimuat ulang.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).end(); }
  if (misconfigured()) return res.status(500).json({ error: 'Server belum dikonfigurasi.' });
  const b = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.slice(0, 200) : '';
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  if (!email || !password) return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
  const who = await checkCredentials(email, password);
  if (!who) {
    await new Promise((r) => setTimeout(r, 700)); // perlambat tebak-tebakan
    return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  }
  issueSession(res, who);
  return res.status(200).json({ ok: true });
}
