import { useCallback, useEffect, useState } from 'react'
import * as api from '../lib/api'
import * as push from '../lib/push'
import { useAppData } from '../hooks/useAppData'
import type { PushSendLog, PushSettings } from '../lib/types'
import { btnDanger, btnPrimary, enterStagger } from './ui'
import { InfoTooltip } from './InfoTooltip'
import { TimePicker } from './TimePicker'

function formatAttempt(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: timezone,
    }).format(new Date(iso))
  } catch {
    return new Date(iso).toLocaleString()
  }
}

export function ToBuyReminderSection() {
  const { run, wishlist, supplies } = useAppData()
  const [settings, setSettings] = useState<PushSettings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [deviceCount, setDeviceCount] = useState<number | null>(null)
  const [lastLog, setLastLog] = useState<PushSendLog | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const deviceTimezone =
    (typeof Intl !== 'undefined' &&
      Intl.DateTimeFormat().resolvedOptions().timeZone) ||
    'UTC'
  const supported = push.pushSupported() && push.vapidConfigured()

  const reload = useCallback(async () => {
    try {
      const [s, count, log] = await Promise.all([
        api.fetchPushSettings(),
        api.countPushSubscriptions(),
        // The log table arrives with the same schema update as the rest of
        // this feature; until then a failed fetch just means "no history".
        api.fetchLatestPushSendLog().catch(() => null),
      ])
      setSettings(s)
      setTime(s.time)
      setDeviceCount(count)
      setLastLog(log)
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load reminder settings.')
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const save = async (): Promise<boolean> => {
    if (!time) {
      setError('Pick a time for the reminder.')
      return false
    }
    setError(null)
    setNotice(null)
    return run(async () => {
      await api.savePushSettings({
        enabled: settings?.enabled ?? false,
        time,
        timezone: deviceTimezone,
      })
    })
  }

  const toggleEnabled = async () => {
    if (!settings || busy) return
    const next = !settings.enabled
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (next) {
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') {
          setError('Notifications are blocked for this site. Allow them in the browser settings for this page, then try again.')
          return
        }
      }
      if (!time) {
        setError('Pick a time for the reminder.')
        return
      }
      const ok = await run(async () => {
        await api.savePushSettings({ enabled: next, time, timezone: deviceTimezone })
        if (next) {
          await push.subscribeThisDevice()
        } else {
          await push.unsubscribeThisDevice()
        }
      })
      if (ok) {
        setNotice(
          next
            ? `To-buy reminder on. This device is registered; other devices need to enable it too.`
            : 'To-buy reminder off. This device was unregistered.',
        )
        await reload()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const { sent } = await api.sendTestPush()
      setNotice(sent > 0 ? `Test sent to ${sent} device${sent === 1 ? '' : 's'}.` : 'No registered devices received the test — enable the toggle first.')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Test notification failed.')
    } finally {
      setBusy(false)
    }
  }

  // Wipes every stored endpoint, not just this browser's. Devices that were
  // uninstalled, re-installed, or had their push endpoint rotated away leave
  // rows behind that nothing else ever removes while notifications are off,
  // because then no send happens to discover they are dead.
  const resetDevices = async () => {
    if (!settings || busy) return
    if (
      !confirm(
        'Unregister every device? Pushes stop everywhere until each device turns the toggle back on.',
      )
    )
      return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const ok = await run(async () => {
        await push.unsubscribeThisDevice()
        await api.deleteAllPushSubscriptions()
        await api.savePushSettings({
          enabled: false,
          time: settings.time,
          timezone: settings.timezone,
        })
      })
      if (ok) {
        setNotice('All devices unregistered and the to-buy reminder switched off.')
        await reload()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not unregister devices.')
    } finally {
      setBusy(false)
    }
  }

  const dirty = settings !== null && time !== null && time !== settings.time
  const timeChanged = dirty
    ? 'Time changed — press Save to apply it.'
    : null

  // What the reminder would list right now, counted the same way the push
  // itself counts: groceries grouped per item, supplies flagged as needed.
  const groceryCount = new Set(wishlist.map((w) => w.allowed_item_id)).size
  const supplyCount = supplies.filter((s) => s.need).length

  if (loadError) {
    return (
      <section className="animate-fade-up">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          To-buy reminder
        </h2>
        <p className="mt-3 rounded-xl border border-dashed border-line p-4 text-sm text-slate-400 dark:text-slate-500">
          {loadError} Run the updated supabase/schema.sql to create the
          reminder tables.
        </p>
      </section>
    )
  }

  if (!settings) {
    return null
  }

  return (
    <section
      className="animate-fade-up"
      style={{ animationDelay: '200ms' }}
    >
      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
        To-buy reminder
        <InfoTooltip text="Every day at the chosen time, registered phones get a push listing what's still to buy — groceries from the To-Buy List and supplies marked as needed. Nothing is sent when the list is empty; if items are added later that day, the reminder fires then instead." />
      </h2>

      {!supported && (
        <p className="mt-3 rounded-xl border border-dashed border-line p-4 text-sm text-slate-400 dark:text-slate-500">
          This browser can't receive push notifications. Install the app to
          your home screen from Chrome/Edge on Android (or Safari on iOS) and
          try again.
        </p>
      )}

      <div className="mt-4 space-y-4" style={enterStagger(1, 40, 10)}>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            role="switch"
            aria-checked={settings.enabled}
            aria-label="Enable to-buy reminder"
            disabled={!supported || busy}
            onClick={() => void toggleEnabled()}
            className={`relative h-7 w-12 rounded-full transition-colors disabled:opacity-50 ${
              settings.enabled
                ? 'bg-emerald-600'
                : 'bg-muted/40'
            }`}
          >
            <span
              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${
                settings.enabled ? 'left-6' : 'left-1'
              }`}
            />
          </button>
          <span
            className={
              settings.enabled
                ? 'text-sm font-medium text-emerald-700 dark:text-emerald-400'
                : 'text-sm font-medium text-slate-500 dark:text-slate-400'
            }
          >
            {settings.enabled ? 'On' : 'Off'}
          </span>
        </div>

        <label className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Remind at
          </span>
          <TimePicker value={time} onChange={setTime} />
          <button
            className={`${btnPrimary} px-3 py-1.5 text-xs`}
            disabled={!timeChanged || busy}
            onClick={() => void save()}
          >
            Save time
          </button>
        </label>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Schedule timezone: <span className="font-medium">{settings.timezone}</span>
          {timeChanged && (
            <span className="ml-2 text-amber-600 dark:text-amber-400">{timeChanged}</span>
          )}
        </p>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {groceryCount === 0 && supplyCount === 0
            ? 'Unbought right now: nothing — no reminder will be sent.'
            : `Unbought right now: ${groceryCount} grocer${groceryCount === 1 ? 'y' : 'ies'} · ${supplyCount} suppl${supplyCount === 1 ? 'y' : 'ies'}.`}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className={btnPrimary}
            disabled={!supported || busy}
            onClick={() => void test()}
          >
            Send test now
          </button>
          {deviceCount !== null && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {deviceCount} registered device{deviceCount === 1 ? '' : 's'}
            </span>
          )}
          {(deviceCount ?? 0) > 0 && (
            <button
              className={btnDanger}
              disabled={busy}
              onClick={() => void resetDevices()}
            >
              Unregister all devices
            </button>
          )}
        </div>

        {lastLog === null ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No sends logged yet.
          </p>
        ) : lastLog.error ? (
          <p className="text-xs text-red-600 dark:text-red-400">
            Last {lastLog.trigger === 'test' ? 'test' : 'reminder'} ·{' '}
            {formatAttempt(lastLog.attempted_at, settings.timezone)} · failed —{' '}
            {lastLog.error}
          </p>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Last {lastLog.trigger === 'test' ? 'test' : 'reminder'} ·{' '}
            {formatAttempt(lastLog.attempted_at, settings.timezone)} · delivered
            to {lastLog.sent} device{lastLog.sent === 1 ? '' : 's'}
            {lastLog.expired > 0 &&
              ` · ${lastLog.expired} expired registration${lastLog.expired === 1 ? '' : 's'} removed`}
          </p>
        )}

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        {notice && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>
        )}
      </div>
    </section>
  )
}
