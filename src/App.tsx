import { useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured } from './lib/supabase'
import { ensureDeviceSubscription } from './lib/push'
import { AppDataProvider } from './hooks/AppDataProvider'
import { useRubberBand } from './hooks/useRubberBand'
import { useAppData } from './hooks/useAppData'
import { GroceriesView } from './components/GroceriesView'
import { PlannerView } from './components/PlannerView'
import { RecipesView } from './components/RecipesView'
import { SettingsView } from './components/SettingsView'
import { SuppliesView } from './components/SuppliesView'
import { PinGate } from './components/PinGate'
import { TabSkeleton } from './components/Skeletons'
import { TopBar, type Tab } from './components/nav'

export default function App() {
  if (!isSupabaseConfigured) return <SetupScreen />
  return (
    <PinGate>
      <AppDataProvider>
        <Shell />
      </AppDataProvider>
    </PinGate>
  )
}

function initialTab(): Tab {
  try {
    const tab = new URLSearchParams(window.location.search).get('tab')
    if (tab === 'groceries' || tab === 'planner' || tab === 'recipes' || tab === 'settings' || tab === 'supplies') return tab
  } catch {
    // ignore unparseable URLs
  }
  return 'groceries'
}

function Shell() {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [showToday, setShowToday] = useState(true)
  const { loading, error } = useAppData()
  const shellRef = useRef<HTMLDivElement>(null)
  useRubberBand(shellRef)

  useEffect(() => {
    if (window.location.search) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    void ensureDeviceSubscription()
  }, [])

  function selectTab(next: Tab) {
    setTab(next)
    window.scrollTo(0, 0)
  }

  return (
    <div ref={shellRef} className="min-h-screen bg-page text-ink">
      <TopBar active={tab} onSelect={selectTab} />
      <main
        id="section-content"
        role={tab === 'settings' ? undefined : 'tabpanel'}
        aria-labelledby={tab}
        tabIndex={0}
        className="mx-auto max-w-7xl px-4 py-6 md:px-6 md:py-8 lg:px-11 lg:py-10"
      >
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400">
            {error}
          </div>
        )}
        {loading ? (
          <div key={`loading-${tab}`} className="animate-view-in">
            <TabSkeleton tab={tab} />
          </div>
        ) : (
          <div key={tab} className="animate-view-in">
            {tab === 'groceries' && (
              <GroceriesView onOpenSettings={() => selectTab('settings')} />
            )}
            {tab === 'planner' && <PlannerView showToday={showToday} onToggleToday={() => setShowToday(!showToday)} />}
            {tab === 'recipes' && <RecipesView />}
            {tab === 'supplies' && <SuppliesView />}
            {tab === 'settings' && <SettingsView />}
          </div>
        )}
      </main>
    </div>
  )
}

function SetupScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-soft p-6">
      <div className="w-full max-w-xl rounded-2xl border border-line bg-page p-8 shadow-sm">
        <h1 className="text-xl font-bold text-emerald-700 dark:text-emerald-400">
          Grocery Planner
        </h1>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          Connect your Supabase project
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>
            In your Supabase project, open the <b>SQL Editor</b>, paste the
            contents of <code className="rounded bg-soft px-1 dark:text-slate-200">supabase/schema.sql</code>{' '}
            from this project, and run it.
          </li>
          <li>
            Copy your <b>Project URL</b> and <b>publishable key</b> (starts with{' '}
            <code className="rounded bg-soft px-1 dark:text-slate-200">sb_publishable_</code>).
            Get them from the <b>Connect</b> button in the dashboard.
          </li>
          <li>
            Fill them into <code className="rounded bg-soft px-1 dark:text-slate-200">.env.local</code>:
            <pre className="mt-2 overflow-x-auto rounded-lg bg-ink p-3 text-xs text-slate-100 dark:bg-soft">
{`VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`}
            </pre>
          </li>
          <li>Restart the dev server and reload this page.</li>
        </ol>
      </div>
    </div>
  )
}
