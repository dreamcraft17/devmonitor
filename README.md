# Device Monitor — Server (Vercel + Postgres)

Penerima snapshot dari agent + dashboard web admin. API sama dengan server .NET di `src/DeviceMonitor.Server`,
jadi agent dan app Mac admin tidak perlu diubah.

| Endpoint | Auth | Fungsi |
|---|---|---|
| `POST /api/snapshots` | header `X-Api-Key` | agent kirim snapshot |
| `GET /` | Basic (admin) | dashboard web |
| `GET /api/devices`, `/api/devices/{id}`, `/api/devices/{id}/locations` | Basic (admin) | data untuk dashboard & app Mac |

## Deploy
1. `cd device-monitor-vercel && npm i -g vercel && vercel` (login, buat project).
2. Dashboard Vercel → **Storage** → buat database **Neon (Postgres)** dan sambungkan ke project. Ini otomatis mengisi `DATABASE_URL`.
   Tabel dibuat sendiri saat request pertama (lihat `schema.sql` bila mau manual).
3. Isi environment variable (Production):
   - `API_KEY` — minimal 16 karakter acak (`openssl rand -hex 24`), dipakai agent.
   - `ADMIN_PASSWORD` — minimal 8 karakter, kuat. `ADMIN_USER` opsional (default `admin`).
   - `OFFLINE_AFTER_HOURS` — opsional (default 24).
   Tanpa `API_KEY`/`ADMIN_PASSWORD` yang valid semua endpoint menolak (500), tidak pernah terbuka.
4. `vercel --prod`. URL-nya `https://<project>.vercel.app`.

## Menyambungkan
- **Agent**: `ServerUrl = https://<project>.vercel.app/api/snapshots`, `ApiKey = <API_KEY>` (isi ke installer, lalu build ulang).
- **App Mac admin**: alamat `https://<project>.vercel.app`, user `admin`, password `ADMIN_PASSWORD`.

## Catatan
- Vercel Hobby tidak boleh untuk pemakaian komersial; perusahaan perlu plan Pro.
- Login admin = HTTP Basic. Pakai password panjang; belum ada pembatasan percobaan login.
- Tabel `locations` bertambah tiap lokasi berubah; bersihkan berkala bila perlu.
# devmonitor
