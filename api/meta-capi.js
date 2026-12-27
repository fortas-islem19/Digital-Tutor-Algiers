// Meta Conversions API: sends the same Purchase event as the browser pixel, from the server.
// The browser and server events share event_id, so Meta counts the purchase once.
// Needs META_ACCESS_TOKEN in the Vercel project's environment variables (never in the code).
import { createHash } from 'node:crypto'

const PIXEL_ID = process.env.META_PIXEL_ID || '1160769403338035'
const GRAPH = 'https://graph.facebook.com/v21.0'
const ALLOWED_EVENTS = new Set(['Purchase', 'Lead'])

const sha = (v) => (v ? createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex') : undefined)
// Algerian numbers: 0661234567 -> 213661234567
const phoneDigits = (p) => {
  const d = String(p || '').replace(/\D/g, '')
  if (!d) return ''
  if (d.startsWith('213')) return d
  return d.startsWith('0') ? `213${d.slice(1)}` : d
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false })
  const token = process.env.META_ACCESS_TOKEN
  if (!token) return res.status(200).json({ ok: false, skipped: 'no token' })

  let b = req.body
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b)
    } catch {
      b = {}
    }
  }
  b = b || {}
  if (!ALLOWED_EVENTS.has(b.event_name) || !b.event_id) return res.status(400).json({ ok: false })

  const [fn, ...rest] = String(b.name || '').trim().split(/\s+/)
  const user_data = {
    em: b.email ? [sha(b.email)] : undefined,
    ph: b.phone ? [sha(phoneDigits(b.phone))] : undefined,
    fn: fn ? [sha(fn)] : undefined,
    ln: rest.length ? [sha(rest.join(' '))] : undefined,
    country: [sha('dz')],
    fbp: b.fbp || undefined,
    fbc: b.fbc || undefined,
    client_ip_address: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || undefined,
    client_user_agent: req.headers['user-agent'] || undefined,
  }

  const event = {
    event_name: b.event_name,
    event_time: Math.floor(Date.now() / 1000),
    event_id: String(b.event_id).slice(0, 100),
    action_source: 'website',
    event_source_url: b.url || undefined,
    user_data,
    custom_data: b.custom_data || undefined,
  }

  try {
    const r = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [event] }),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) console.error('Meta CAPI error', r.status, out?.error?.message)
    return res.status(200).json({ ok: r.ok, received: out?.events_received })
  } catch (e) {
    console.error('Meta CAPI fetch failed', e?.message)
    return res.status(200).json({ ok: false })
  }
}
