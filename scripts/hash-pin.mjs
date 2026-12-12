#!/usr/bin/env node
// Builds the PIN check value for VITE_APP_PIN_HASH. The PIN is read from
// the APP_PIN environment variable (GitHub Actions secret in CI) or
// stdin, never from an argument, and is never printed.
//
// Output format: iterations:saltBase64:ivBase64:ciphertextBase64
// The ciphertext is a known constant encrypted with AES-GCM under a key
// derived from the PIN (PBKDF2-HMAC-SHA256). Devices store the derived
// key after a correct entry and unlock by decrypting this constant, so
// copying bundle values into localStorage cannot bypass the gate. The
// salt and IV are fixed so the value is stable across builds: changing
// the PIN changes the ciphertext and re-locks every device.
import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { readFileSync } from 'node:fs'

const ITERATIONS = 600_000
const SALT = 'groceryplanner-pin-v1'
const IV = Buffer.from('groceryplanner-iv-v1').subarray(0, 12)
const PLAINTEXT = 'groceryplanner-unlocked-v1'

let pin = process.env.APP_PIN
if (!pin) pin = readFileSync(0, 'utf8').trim()
if (!/^\d{6}$/.test(pin ?? '')) {
  console.error('APP_PIN must be exactly 6 digits')
  process.exit(1)
}
const key = pbkdf2Sync(pin, SALT, ITERATIONS, 32, 'sha256')
const cipher = createCipheriv('aes-256-gcm', key, IV)
const ciphertext = Buffer.concat([
  cipher.update(PLAINTEXT, 'utf8'),
  cipher.final(),
  cipher.getAuthTag(),
])
console.log(
  [
    ITERATIONS,
    Buffer.from(SALT).toString('base64'),
    IV.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':'),
)
