// Client-side PIN gate. The PIN itself is never in source or the bundle:
// the build injects only a PBKDF2 hash via VITE_APP_PIN_HASH (from the
// APP_PIN GitHub Actions secret, hashed at build time by
// scripts/hash-pin.mjs). This is a deterrent for casual visitors, not
// data security: Supabase access is still governed by RLS policies.

const PIN_HASH = import.meta.env.VITE_APP_PIN_HASH
const UNLOCK_KEY = 'pin-unlocked'
const FAIL_KEY = 'pin-failures'

export const isPinConfigured = Boolean(PIN_HASH)

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function derive(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  )
  return new Uint8Array(bits)
}

export async function verifyPin(pin: string): Promise<boolean> {
  if (!PIN_HASH) return false
  const [iterationsRaw, saltB64, hashB64] = PIN_HASH.split(':')
  const iterations = Number(iterationsRaw)
  if (!iterations || !saltB64 || !hashB64) return false
  const expected = base64ToBytes(hashB64)
  const actual = await derive(pin, base64ToBytes(saltB64), iterations)
  if (actual.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i]
  return diff === 0
}

// Unlock state is tied to the current hash, so changing the PIN
// (new secret + redeploy) re-locks every device.
export function isUnlocked(): boolean {
  if (!PIN_HASH) return false
  try {
    return localStorage.getItem(UNLOCK_KEY) === PIN_HASH
  } catch {
    return false
  }
}

export function markUnlocked() {
  try {
    localStorage.setItem(UNLOCK_KEY, PIN_HASH ?? '')
    localStorage.removeItem(FAIL_KEY)
  } catch {
    // ignore storage failures (e.g. blocked storage)
  }
}

export function lock() {
  try {
    localStorage.removeItem(UNLOCK_KEY)
  } catch {
    // ignore storage failures
  }
  window.location.reload()
}

// Escalating delay after repeated wrong PINs, persisted so a reload
// does not reset it. Returns how long to wait before the next try.
export function recordFailure(): number {
  let failures = 1
  try {
    failures = Number(localStorage.getItem(FAIL_KEY) ?? '0') + 1
    localStorage.setItem(FAIL_KEY, String(failures))
  } catch {
    // ignore storage failures
  }
  if (failures < 3) return 0
  return Math.min(30_000, 1000 * 2 ** (failures - 3))
}
