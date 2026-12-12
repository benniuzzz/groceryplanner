import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { isPinConfigured, isUnlocked, recordFailure, verifyPin } from '../lib/pin'

const PIN_LENGTH = 6

export function PinGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<boolean | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const checking = useRef(false)

  const waitSeconds = Math.max(0, Math.ceil((waitUntil - now) / 1000))

  useEffect(() => {
    void isUnlocked().then(setUnlocked)
  }, [])

  useEffect(() => {
    if (waitUntil <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [waitUntil])

  if (!isPinConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
        <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">PIN not configured</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            This build has no PIN hash. Set the <code>APP_PIN</code> GitHub Actions secret
            (or <code>VITE_APP_PIN_HASH</code> in <code>.env.local</code>) and rebuild.
          </p>
        </div>
      </div>
    )
  }

  if (unlocked === null) {
    return <div className="min-h-screen bg-slate-50 dark:bg-slate-950" />
  }
  if (unlocked) return <>{children}</>

  const submit = async (value: string) => {
    if (checking.current || Date.now() < waitUntil) return
    checking.current = true
    try {
      if (await verifyPin(value)) {
        setUnlocked(true)
      } else {
        const wait = recordFailure()
        setPin('')
        setError(wait > 0 ? 'Wrong PIN. Wait before trying again.' : 'Wrong PIN.')
        if (wait > 0) {
          setWaitUntil(Date.now() + wait)
          setNow(Date.now())
        }
      }
    } finally {
      checking.current = false
    }
  }

  const press = (digit: string) => {
    if (waitSeconds > 0 || pin.length >= PIN_LENGTH) return
    const next = pin + digit
    setPin(next)
    setError('')
    if (next.length === PIN_LENGTH) void submit(next)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-xs rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-center text-lg font-semibold text-slate-900 dark:text-slate-100">
          Enter PIN
        </h1>
        <div className="mt-5 flex justify-center gap-2" aria-label={`${pin.length} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <span
              key={i}
              className={`h-3 w-3 rounded-full border ${
                i < pin.length
                  ? 'border-emerald-600 bg-emerald-600'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            />
          ))}
        </div>
        <p className="mt-3 min-h-5 text-center text-sm text-red-600 dark:text-red-400">
          {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : error}
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={waitSeconds > 0}
              onClick={() => press(digit)}
              className="rounded-xl bg-slate-100 py-3 text-lg font-medium text-slate-900 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {digit}
            </button>
          ))}
          <span />
          <button
            type="button"
            disabled={waitSeconds > 0}
            onClick={() => press('0')}
            className="rounded-xl bg-slate-100 py-3 text-lg font-medium text-slate-900 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            0
          </button>
          <button
            type="button"
            disabled={waitSeconds > 0 || pin.length === 0}
            onClick={() => setPin(pin.slice(0, -1))}
            aria-label="Delete last digit"
            className="rounded-xl py-3 text-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            ⌫
          </button>
        </div>
      </div>
    </div>
  )
}
