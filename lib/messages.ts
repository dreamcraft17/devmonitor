import { db } from './db';

/** Ambil pesan yang belum pernah dikirim ke perangkat ini (sekaligus menandainya terkirim). */
export async function claimMessages(deviceId: string) {
  const rows = await db()`
    WITH c AS (
      INSERT INTO message_deliveries (message_id, device_id)
      SELECT m.id, ${deviceId}::text FROM messages m
      WHERE m.expires_at > now() AND (m.device_id IS NULL OR m.device_id = ${deviceId}::text)
      ON CONFLICT DO NOTHING RETURNING message_id)
    SELECT m.id, m.text, m.created_at FROM messages m JOIN c ON c.message_id = m.id ORDER BY m.id`;
  return rows.map((m) => ({ id: Number(m.id), text: m.text as string, createdAt: new Date(m.created_at).toISOString() }));
}

/**
 * Bangunkan agent lewat Supabase Realtime (broadcast). Isi sinyal sengaja kosong: pesan sebenarnya
 * diambil agent lewat /api/inbox dengan API key, jadi anon key yang bocor tidak bisa memalsukan pesan.
 */
export async function pingAgents(deviceId: string | null): Promise<boolean> {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: 'devmon', event: 'ping', payload: { deviceId }, private: false }] }),
      signal: AbortSignal.timeout(4000),
    });
    return r.ok;
  } catch { return false; }
}

/** Sesi "lihat layar" yang masih aktif untuk perangkat ini (belum dihentikan admin). */
export async function activeScreen(deviceId: string) {
  const [r] = await db()`
    SELECT id, token, expires_at, mode FROM screen_sessions
    WHERE device_id = ${deviceId} AND stopped_at IS NULL
    ORDER BY id DESC LIMIT 1`;
  if (!r) return null;
  // Sertakan Realtime credentials supaya agent Mac/Windows bisa broadcast frame
  // meski appsettings lokal belum di-inject DM_REALTIME_*.
  const realtimeUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const realtimeKey = process.env.SUPABASE_ANON_KEY || '';
  return {
    sessionId: Number(r.id),
    topic: `screen-${r.token}`,
    expiresAt: new Date(r.expires_at).toISOString(),
    mode: r.mode === 'thumb' ? 'thumb' : 'full',
    ...(realtimeUrl && realtimeKey ? { realtimeUrl, realtimeKey } : {}),
  };
}
