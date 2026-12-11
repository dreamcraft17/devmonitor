// Buat semua tabel + seed akun admin. Baca env dari .env.local (tidak pernah dari kode).
//   npm run seed        (butuh DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD)
import { readFileSync } from 'node:fs';

try {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch { /* tanpa .env.local: pakai env proses */ }

async function main() {
  const { db, ready } = await import('../lib/db');
  const { hashPassword } = await import('../lib/auth');
  const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  if (!email || password.length < 8) throw new Error('Isi SEED_ADMIN_EMAIL dan SEED_ADMIN_PASSWORD (min 8 karakter)');
  await ready();
  const sql = db();
  await sql`INSERT INTO admin_users (email, password_hash) VALUES (${email}, ${hashPassword(password)})
            ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`;
  const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`;
  console.log('Tabel:', tables.map((t) => t.table_name).join(', '));
  console.log('Admin di-seed:', email);
  await sql.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
