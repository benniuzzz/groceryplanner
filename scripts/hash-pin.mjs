#!/usr/bin/env node
// Hashes the app PIN for VITE_APP_PIN_HASH. The PIN is read from the
// APP_PIN environment variable (GitHub Actions secret in CI) or stdin,
// never from an argument, and is never printed. Output format:
//   iterations:saltBase64:hashBase64   (PBKDF2-HMAC-SHA256)
// The salt is fixed so the hash is stable across builds: changing the
// PIN changes the hash, which re-locks devices that had unlocked.
import { pbkdf2Sync } from 'node:crypto'
import { readFileSync } from 'node:fs'

const ITERATIONS = 600_000
const SALT = 'groceryplanner-pin-v1'

let pin = process.env.APP_PIN
if (!pin) pin = readFileSync(0, 'utf8').trim()
if (!/^\d{6}$/.test(pin ?? '')) {
  console.error('APP_PIN must be exactly 6 digits')
  process.exit(1)
}
const hash = pbkdf2Sync(pin, SALT, ITERATIONS, 32, 'sha256')
console.log(
  `${ITERATIONS}:${Buffer.from(SALT).toString('base64')}:${hash.toString('base64')}`,
)
