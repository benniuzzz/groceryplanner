// Send the daily to-buy reminder web push to every registered device.
//
// Triggered every 15 minutes by the pg_cron job installed via
// supabase/schema.sql; claim_daily_to_buy() decides inside this function
// whether a send is actually due (timezone-aware, once per day, only while
// something is unbought). The Settings view's "Send test" button calls the
// same endpoint with { force: true }.
//
// Reliability contract (the meal-plan version this replaces got all three
// wrong): sends go out at high urgency with a 12-hour TTL so the push can
// wake a dozing phone but never lands a day late; the day is stamped sent
// (mark_to_buy_sent) only after at least one device accepted the push, so
// a failed attempt is retried by a later cron tick; and every attempt is
// recorded in push_send_log so failures are visible in Settings instead of
// looking exactly like successes.
//
// Required secrets (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  - npx web-push generate-vapid-keys
//   VAPID_SUBJECT                        - contact mailto:, e.g. mailto:you@example.com
//   PUSH_ALLOWED_KEY                     - your publishable key; callers must
//                                          send it as the Authorization bearer
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

interface GroceryItem {
  name: string
  quantity: number
  unit: string
}

interface SupplyItem {
  name: string
  brand: string | null
  category: string
}

interface ClaimResult {
  send: boolean
  reason?: string
  date?: string
  weekday?: string
  groceries?: GroceryItem[]
  supplies?: SupplyItem[]
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// Item lines shown in the notification body; anything beyond this is
// summarised as "+N more" — the full list is one tap away in the app.
const MAX_ITEM_LINES = 10

function formatQuantity(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 100) / 100)
}

function buildBody(
  claim: ClaimResult,
  force: boolean,
): { title: string; body: string } {
  const [y, m, d] = (claim.date ?? '').split('-').map(Number)
  const month = MONTHS[(m ?? 1) - 1] ?? ''
  const title = `To buy \u00B7 ${claim.weekday ?? ''} ${d} ${month}`
  void y

  const groceries = claim.groceries ?? []
  const supplies = claim.supplies ?? []
  if (groceries.length === 0 && supplies.length === 0) {
    return {
      title,
      body: force
        ? 'Test notification \u2014 nothing is on your to-buy list right now.'
        : 'Nothing to buy.',
    }
  }

  const lines: string[] = []
  let shown = 0
  const total = groceries.length + supplies.length
  if (groceries.length > 0) {
    lines.push(`Groceries (${groceries.length})`)
    for (const g of groceries) {
      if (shown >= MAX_ITEM_LINES) break
      lines.push(`\u2022 ${g.name} \u2014 ${formatQuantity(g.quantity)} ${g.unit}`)
      shown += 1
    }
  }
  if (supplies.length > 0) {
    lines.push(`Supplies (${supplies.length})`)
    for (const s of supplies) {
      if (shown >= MAX_ITEM_LINES) break
      lines.push(`\u2022 ${s.name}${s.brand ? ` (${s.brand})` : ''}`)
      shown += 1
    }
  }
  if (total > shown) lines.push(`+${total - shown} more`)

  return { title, body: lines.join('\n') }
}

function allowed(req: Request): boolean {
  const key = Deno.env.get('PUSH_ALLOWED_KEY')
  if (!key) return false
  const auth = req.headers.get('authorization') ?? ''
  return auth === `Bearer ${key}` || auth === key
}

Deno.serve(async (req: Request) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, apikey',
    'access-control-allow-methods': 'POST, OPTIONS',
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'POST only' }), {
      status: 405,
      headers: { ...cors, 'content-type': 'application/json' },
    })
  }
  if (!allowed(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...cors, 'content-type': 'application/json' },
    })
  }

  let force = false
  try {
    const text = await req.text()
    force = text ? (JSON.parse(text).force === true) : false
  } catch {
    // treat unparseable bodies as a normal (non-forced) trigger
  }
  const trigger = force ? 'test' : 'schedule'

  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
  )

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
  )

  // Best-effort: a failed log write must never fail the send itself.
  const logAttempt = async (
    sent: number,
    expired: number,
    error: string | null,
  ): Promise<void> => {
    const { error: logError } = await supabase
      .from('push_send_log')
      .insert({ trigger, sent, expired, error })
    if (logError) console.error('failed to write push_send_log', logError.message)
  }

  const { data: claimed, error: claimError } = await supabase.rpc(
    'claim_daily_to_buy',
    { p_force: force },
  )
  if (claimError) {
    await logAttempt(0, 0, `claim failed: ${claimError.message}`)
    return new Response(
      JSON.stringify({ error: `claim failed: ${claimError.message}` }),
      { status: 500, headers: { ...cors, 'content-type': 'application/json' } },
    )
  }

  const claim = claimed as ClaimResult
  if (!claim.send) {
    return new Response(JSON.stringify({ sent: 0, skipped: claim.reason }), {
      headers: { ...cors, 'content-type': 'application/json' },
    })
  }

  const { data: subs, error: subsError } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
  if (subsError) {
    await logAttempt(0, 0, `subscription fetch failed: ${subsError.message}`)
    return new Response(
      JSON.stringify({ error: `subscription fetch failed: ${subsError.message}` }),
      { status: 500, headers: { ...cors, 'content-type': 'application/json' } },
    )
  }

  const { title, body } = buildBody(claim, force)
  let sent = 0
  const expired: string[] = []
  const alive: string[] = []
  let firstError: string | null = null

  await Promise.all(
    (subs ?? []).map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({ title, body }),
          { urgency: 'high', TTL: 43200 },
        )
        sent += 1
        alive.push(sub.endpoint)
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) expired.push(sub.endpoint)
        else {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : String(err)
          }
          console.error('push failed', sub.endpoint, err)
        }
      }
    }),
  )

  // A device that receives pushes but rarely opens the app still looks fresh
  // to run_maintenance(), which would otherwise reap it after its quiet period.
  if (alive.length > 0) {
    const { error: touchError } = await supabase
      .from('push_subscriptions')
      .update({ last_seen_at: new Date().toISOString() })
      .in('endpoint', alive)
    if (touchError) console.error('failed to touch subscriptions', touchError.message)
  }

  if (expired.length > 0) {
    await supabase.from('push_subscriptions').delete().in('endpoint', expired)
  }

  // Claim-after-send: only a delivered scheduled reminder consumes the day.
  // Test sends never do (the old function's force semantics, kept).
  if (sent > 0 && !force) {
    const { error: markError } = await supabase.rpc('mark_to_buy_sent')
    if (markError) console.error('failed to mark day sent', markError.message)
  }

  let attemptError: string | null = null
  if ((subs ?? []).length === 0) attemptError = 'no registered devices'
  else if (sent === 0) {
    attemptError = `all ${(subs ?? []).length} sends failed${firstError ? `: ${firstError}` : ''}`
  }
  await logAttempt(sent, expired.length, attemptError)

  return new Response(
    JSON.stringify({ sent, expired: expired.length, title, body }),
    { headers: { ...cors, 'content-type': 'application/json' } },
  )
})
