import type { VercelRequest, VercelResponse } from '@vercel/node';
import { config, misconfigured, safeEq } from '../lib/auth';
import { db, ready } from '../lib/db';
import { claimMessages } from '../lib/messages';

const str = (v: unknown, max = 500): string | null =>
  typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).end(); }

  const bad = misconfigured();
  if (bad) return res.status(500).json({ error: bad });

  const key = String(req.headers['x-api-key'] || '');
  if (!key || !safeEq(key, config.apiKey())) return res.status(401).end();

  const s = req.body as Record<string, any> | undefined;
  if (!s || typeof s !== 'object') return res.status(400).send('JSON tidak valid');
  const deviceId = str(s.deviceId, 100);
  const machineName = str(s.machineName, 200);
  if (!deviceId || !machineName) return res.status(400).send('deviceId dan machineName wajib');

  let collected = new Date(String(s.collectedAt));
  if (Number.isNaN(collected.getTime())) return res.status(400).send('collectedAt tidak valid');
  // Jam laptop yang ngawur ke masa depan jangan sampai "mengunci" data terbaru.
  if (collected.getTime() > Date.now() + 5 * 60_000) collected = new Date();
  const collectedIso = collected.toISOString();

  await ready();
  const sql = db();
  const loc = s.location && typeof s.location === 'object' ? s.location : null;
  const lat = typeof loc?.latitude === 'number' ? loc.latitude : null;
  const lon = typeof loc?.longitude === 'number' ? loc.longitude : null;
  // source: "ip" (kota) | "wifi" | "gps" | "cellular" | "device"; accuracy dalam meter (hanya dari layanan lokasi perangkat).
  const locSource = str(loc?.source, 20) ?? 'ip';
  const locAcc = typeof loc?.accuracyMeters === 'number' && Number.isFinite(loc.accuracyMeters) && loc.accuracyMeters >= 0
    ? Math.min(loc.accuracyMeters, 1e6) : null;

  // Batasi daftar aplikasi hari ini (unik, max 200 nama, tiap nama max 120 karakter).
  const appsToday = Array.isArray(s.appsToday)
    ? [...new Set(
        s.appsToday
          .filter((a: unknown): a is string => typeof a === 'string')
          .map((a: string) => a.trim().slice(0, 120))
          .filter(Boolean)
      )].slice(0, 200).sort((a, b) => a.localeCompare(b, 'id'))
    : [];
  const snapshot = { ...s, appsToday };

  await sql.begin(async (tx) => {
    // Snapshot lama (outbox terlambat) tidak boleh menimpa yang lebih baru.
    await tx`
      INSERT INTO devices (device_id, machine_name, user_name, os, model, serial, agent_version, last_seen, latest)
      VALUES (${deviceId}, ${machineName}, ${str(s.loggedInUser)}, ${str(s.osDescription)}, ${str(s.model)},
              ${str(s.serialNumber)}, ${str(s.agentVersion, 50)}, ${collectedIso}::timestamptz, ${tx.json(snapshot as any)})
      ON CONFLICT (device_id) DO UPDATE SET
        machine_name = EXCLUDED.machine_name, user_name = EXCLUDED.user_name, os = EXCLUDED.os, model = EXCLUDED.model,
        serial = EXCLUDED.serial, agent_version = EXCLUDED.agent_version, last_seen = EXCLUDED.last_seen, latest = EXCLUDED.latest
      WHERE EXCLUDED.last_seen >= devices.last_seen`;

    // Titik metrik untuk grafik 24 jam; persen dihitung di sini supaya dashboard ringan.
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const mem = s.memory && num(s.memory.totalMb) && s.memory.totalMb > 0 && num(s.memory.freeMb) !== null
      ? 100 * (1 - s.memory.freeMb / s.memory.totalMb) : null;
    const disks = Array.isArray(s.disks) ? s.disks.filter((d: any) => num(d?.totalGb) && d.totalGb > 0 && num(d?.freeGb) !== null) : [];
    const disk = disks.length ? Math.max(...disks.map((d: any) => 100 * (1 - d.freeGb / d.totalGb))) : null;
    await tx`
      INSERT INTO metrics (device_id, ts, cpu, mem, disk, battery)
      VALUES (${deviceId}, ${collectedIso}::timestamptz, ${num(s.cpuPercent)}, ${mem}, ${disk}, ${num(s.battery?.chargePercent)})
      ON CONFLICT DO NOTHING`;
    await tx`DELETE FROM metrics WHERE device_id = ${deviceId} AND ts < now() - interval '24 hours'`;

    if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      // Lewati bila praktis sama dengan catatan terakhir (IP sama, sumber sama, geser < ~20 m): lokasi Wi-Fi/GPS bergetar tiap pembacaan.
      await tx`
        INSERT INTO locations (device_id, collected_at, public_ip, city, region, country, lat, lon, source, accuracy_m)
        SELECT ${deviceId}::text, ${collectedIso}::timestamptz, ${str(loc.publicIp, 64)}::text, ${str(loc.city, 120)}::text,
               ${str(loc.region, 120)}::text, ${str(loc.country, 120)}::text, ${lat}::double precision, ${lon}::double precision,
               ${locSource}::text, ${locAcc}::real
        WHERE NOT EXISTS (
          SELECT 1 FROM (SELECT public_ip, lat, lon, source FROM locations WHERE device_id = ${deviceId}::text
                         ORDER BY collected_at DESC LIMIT 1) l
          WHERE l.public_ip IS NOT DISTINCT FROM ${str(loc.publicIp, 64)}::text
            AND l.source IS NOT DISTINCT FROM ${locSource}::text
            AND abs(l.lat - ${lat}::double precision) < 0.0002 AND abs(l.lon - ${lon}::double precision) < 0.0002)`;
    }
  });

  // Pesan dari admin yang belum pernah dikirim ke perangkat ini; agent menampilkannya ke staff.
  const messages = await claimMessages(deviceId);
  if (!messages.length) return res.status(204).end();
  return res.status(200).json({ messages });
}
