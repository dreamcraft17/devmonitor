# Device Monitor — Server (Vercel + Supabase Postgres)

Penerima snapshot dari agent + dashboard web admin. API sama dengan server .NET di `src/DeviceMonitor.Server`,
jadi agent dan app Mac admin tidak perlu diubah.

| Endpoint | Auth | Fungsi |
|---|---|---|
| `POST /api/snapshots` | header `X-Api-Key` | agent kirim snapshot |
| `GET /` | Basic (admin) | dashboard web |
| `GET /api/devices`, `/api/devices/{id}`, `/api/devices/{id}/locations` | Basic (admin) | data untuk dashboard & app Mac |

## Deploy
1. `cd devmon-serv && npm i -g vercel && vercel` (login, buat project).
2. Buat project di [Supabase](https://supabase.com) (pilih region terdekat dengan region function Vercel).
   Supabase → **Connect** → **Transaction pooler** → salin connection string (port **6543**), ganti `[YOUR-PASSWORD]`.
   Pakai pooler, bukan "Direct connection": function serverless membuka banyak koneksi dan direct connection cepat habis / hanya IPv6.
   Bisa juga lewat integrasi Supabase di Vercel Marketplace, yang mengisi env var otomatis.
   Tabel dibuat sendiri saat request pertama, lengkap dengan RLS aktif (lihat `schema.sql` bila mau jalankan manual di **SQL Editor**).
3. Isi environment variable (Production):
   - `DATABASE_URL` — connection string Transaction pooler tadi (`postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`).
   - `API_KEY` — minimal 16 karakter acak (`openssl rand -hex 24`), dipakai agent.
   - `ADMIN_PASSWORD` — minimal 8 karakter, kuat. `ADMIN_USER` opsional (default `admin`).
   - `OFFLINE_AFTER_HOURS` — opsional (default 24).
   Tanpa `API_KEY`/`ADMIN_PASSWORD` yang valid semua endpoint menolak (500), tidak pernah terbuka.
4. `vercel --prod`. URL-nya `https://<project>.vercel.app`.

## Menyambungkan
- **Agent**: `ServerUrl = https://<project>.vercel.app/api/snapshots`, `ApiKey = <API_KEY>` (isi ke installer, lalu build ulang).
- **App Mac admin**: alamat `https://<project>.vercel.app`, user `admin`, password `ADMIN_PASSWORD`.

## Catatan
- Kode otomatis memakai SSL dan mematikan prepared statements saat `DATABASE_URL` mengarah ke Supabase / port 6543.
- Jangan pernah memakai `service_role` / anon key Supabase di sini; server hanya butuh `DATABASE_URL`.
- Vercel Hobby tidak boleh untuk pemakaian komersial; perusahaan perlu plan Pro.
- Login admin = HTTP Basic. Pakai password panjang; belum ada pembatasan percobaan login.
- Tabel `locations` bertambah tiap lokasi berubah (geser > ~20 m); bersihkan berkala bila perlu. Kolom `source` (`ip`/`wifi`/`gps`) dan `accuracy_m` terisi bila agent Windows memakai layanan lokasi OS.
# devmonitor
