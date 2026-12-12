// Client-side PIN gate. The PIN itself is never in source or the bundle.
// The build injects VITE_APP_PIN_HASH (from the APP_PIN GitHub Actions
// secret via scripts/hash-pin.mjs): a known constant encrypted with a
// key derived from the PIN (PBKDF2-HMAC-SHA256, 600k iterations, then
// AES-GCM), format "iterations:saltB64:ivB64:ciphertextB64".
//
// On correct entry the device stores the derived key, never the PIN.
// Later loads unlock only if that key decrypts the bundled constant, so
// copying values out of the public bundle into localStorage does not
// bypass the gate. Changing the PIN changes the ciphertext, so stored
// keys stop working and every device re-locks.
//
// This is a deterrent for casual visitors, not data security: Supabase
// access is still governed by RLS policies.

const PIN_CHECK = import.meta.env.VITE_APP_PIN_HASH
const UNLOCK_KEY = 'pin-unlock-key'
const LEGACY_UNLOCK_KEY = 'pin-unlocked'
const FAIL_KEY = 'pin-failures'
const CHECK_PLAINTEXT = 'groceryplanner-unlocked-v1'

export const isPinConfigured = Boolean(PIN_CHECK)

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function parseCheck() {
  if (!PIN_CHECK) return null
  const [iterationsRaw, saltB64, ivB64, ciphertextB64] = PIN_CHECK.split(':')
  const iterations = Number(iterationsRaw)
  if (!iterations || !saltB64 || !ivB64 || !ciphertextB64) return null
  return {
    iterations,
    salt: base64ToBytes(saltB64),
    iv: base64ToBytes(ivB64),
    ciphertext: base64ToBytes(ciphertextB64),
  }
}

async function deriveKeyBytes(pin: string, salt: Uint8Array, iterations: number) {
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

async function decryptsCheck(keyBytes: Uint8Array): Promise<boolean> {
  const check = parseCheck()
  if (!check || keyBytes.length !== 32) return false
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes as BufferSource,
      'AES-GCM',
      false,
      ['decrypt'],
    )
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: check.iv as BufferSource },
      key,
      check.ciphertext as BufferSource,
    )
    return new TextDecoder().decode(plaintext) === CHECK_PLAINTEXT
  } catch {
    return false
  }
}

// Verifies the PIN and, on success, stores the derived unlock key.
export async function verifyPin(pin: string): Promise<boolean> {
  const check = parseCheck()
  if (!check) return false
  const keyBytes = await deriveKeyBytes(pin, check.salt, check.iterations)
  if (!(await decryptsCheck(keyBytes))) return false
  try {
    localStorage.setItem(UNLOCK_KEY, bytesToBase64(keyBytes))
    localStorage.removeItem(LEGACY_UNLOCK_KEY)
    localStorage.removeItem(FAIL_KEY)
  } catch {
    // ignore storage failures (e.g. blocked storage)
  }
  return true
}

export async function isUnlocked(): Promise<boolean> {
  try {
    localStorage.removeItem(LEGACY_UNLOCK_KEY)
    const stored = localStorage.getItem(UNLOCK_KEY)
    if (!stored) return false
    return decryptsCheck(base64ToBytes(stored))
  } catch {
    return false
  }
}

export function lock() {
  try {
    localStorage.removeItem(UNLOCK_KEY)
    localStorage.removeItem(LEGACY_UNLOCK_KEY)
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
