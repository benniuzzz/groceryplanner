import { Fragment, type ReactNode } from 'react'
import type { Tab } from './nav'

// Content-shaped placeholders for the initial data load, one per tab, so the
// page holds roughly its final layout instead of a bare "Loading…" line.
// The whole skeleton pulses as one (and only when motion is allowed); the
// Shell fades it out by fading the real view in over the same wrapper.

function Bar({ className = '' }: { className?: string }) {
  return <div className={`rounded-md bg-slate-200/80 dark:bg-slate-700/60 ${className}`} />
}

function TitleBar() {
  return <Bar className="h-[26px] w-44 md:h-8" />
}

function Panel({ children }: { children: ReactNode }) {
  return <section className="grocery-panel bg-page p-3.5 sm:p-4 xl:px-[22px]">{children}</section>
}

function PanelHeading() {
  return (
    <div className="flex min-h-9 items-center justify-between gap-2">
      <Bar className="h-5 w-28" />
      <Bar className="h-6 w-16 rounded-lg" />
    </div>
  )
}

function ListRow({ widths }: { widths: string[] }) {
  return (
    <div className="flex items-center gap-3 border-t border-line py-3.5">
      <div className="min-w-0 flex-1 space-y-2">
        {widths.map((w, i) => (
          <Bar key={i} className={`h-3.5 ${w}`} />
        ))}
      </div>
      <Bar className="size-8 shrink-0 rounded-lg" />
    </div>
  )
}

function GroceriesSkeleton() {
  return (
    <div className="space-y-5 lg:space-y-6">
      <TitleBar />
      <div className="grid items-start gap-5 min-[960px]:grid-cols-[minmax(0,0.86fr)_minmax(0,1.27fr)] lg:gap-6">
        <Panel>
          <PanelHeading />
          <div className="mt-1">
            <ListRow widths={['w-3/5', 'w-2/5']} />
            <ListRow widths={['w-1/2']} />
            <ListRow widths={['w-2/3', 'w-1/3']} />
            <ListRow widths={['w-1/2']} />
          </div>
        </Panel>
        <Panel>
          <PanelHeading />
          <div className="mt-1">
            <ListRow widths={['w-2/5']} />
            <ListRow widths={['w-3/5']} />
            <ListRow widths={['w-1/2']} />
            <ListRow widths={['w-2/5']} />
            <ListRow widths={['w-3/5']} />
          </div>
        </Panel>
      </div>
    </div>
  )
}

function PlannerSkeleton() {
  return (
    <div className="space-y-5 lg:space-y-6">
      <TitleBar />
      <Panel>
        <PanelHeading />
        <div className="mt-2 space-y-2.5">
          <Bar className="h-11 w-full rounded-lg" />
          <Bar className="h-11 w-full rounded-lg" />
        </div>
      </Panel>
      <Panel>
        <div className="grid grid-cols-[46px_repeat(7,minmax(0,1fr))] gap-2 md:grid-cols-[56px_repeat(7,minmax(0,1fr))]">
          <div />
          {Array.from({ length: 7 }, (_, i) => (
            <Bar key={i} className="h-4 w-full" />
          ))}
          {Array.from({ length: 3 }, (_, r) => (
            <Fragment key={r}>
              <Bar className="h-16 w-8" />
              {Array.from({ length: 7 }, (_, c) => (
                <Bar key={c} className="h-16 w-full rounded-lg" />
              ))}
            </Fragment>
          ))}
        </div>
      </Panel>
    </div>
  )
}

function RecipesSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <TitleBar />
        <Bar className="ml-auto h-9 w-[48vw] max-w-64 rounded-lg sm:w-64" />
      </div>
      <div className="flex items-center gap-2">
        <Bar className="h-7 w-20 rounded-full" />
        <Bar className="h-7 w-24 rounded-full" />
        <Bar className="h-7 w-16 rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 rounded-2xl border border-line p-5">
            <Bar className="size-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <Bar className="h-4 w-3/4" />
              <Bar className="h-3.5 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function SuppliesSkeleton() {
  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeading />
        <div className="mt-1">
          <ListRow widths={['w-1/2']} />
          <ListRow widths={['w-2/5']} />
          <ListRow widths={['w-3/5']} />
        </div>
      </Panel>
      <Panel>
        <PanelHeading />
        <div className="mt-3 space-y-5">
          {[0, 1].map((g) => (
            <div key={g}>
              <Bar className="h-8 w-full rounded-lg" />
              <div className="mt-1">
                <ListRow widths={['w-1/2', 'w-1/3']} />
                <ListRow widths={['w-2/5']} />
                <ListRow widths={['w-3/5', 'w-1/4']} />
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  )
}

function SettingsSkeleton() {
  return (
    <div className="space-y-8">
      <TitleBar />
      {[0, 1, 2].map((s) => (
        <section key={s} className="space-y-3">
          <Bar className="h-5 w-36" />
          <Bar className="h-3.5 w-2/3" />
          <Bar className="h-3.5 w-1/2" />
          <div className="flex gap-2 pt-1">
            <Bar className="h-9 w-24 rounded-lg" />
            <Bar className="h-9 w-24 rounded-lg" />
          </div>
        </section>
      ))}
    </div>
  )
}

export function TabSkeleton({ tab }: { tab: Tab }) {
  return (
    <div role="status" className="motion-safe:animate-pulse">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true">
        {tab === 'groceries' && <GroceriesSkeleton />}
        {tab === 'planner' && <PlannerSkeleton />}
        {tab === 'recipes' && <RecipesSkeleton />}
        {tab === 'supplies' && <SuppliesSkeleton />}
        {tab === 'settings' && <SettingsSkeleton />}
      </div>
    </div>
  )
}
