import { BookOpen, CalendarDays, Moon, Settings, ShoppingBasket, SprayCan, Sun } from 'lucide-react'
import { useTheme } from '../hooks/useTheme'

const NAV_ITEMS = [
  { id: 'groceries', label: 'Groceries', icon: ShoppingBasket },
  { id: 'planner', label: 'Meal Planner', icon: CalendarDays },
  { id: 'recipes', label: 'Recipes', icon: BookOpen },
  { id: 'supplies', label: 'Supplies', icon: SprayCan },
] as const

export type Tab = (typeof NAV_ITEMS)[number]['id'] | 'settings'

export function TopBar({ active, onSelect }: {
  active: Tab
  onSelect: (tab: Tab) => void
}) {
  const { theme, toggleTheme } = useTheme()
  const themeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <header className="sticky top-0 z-30 bg-[#daeae3] text-[#354f47] dark:bg-[#102b24] dark:text-[#c3d6cf]">
      <div className="top-bar">
        <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#0b5945] lg:gap-3 lg:text-xl dark:text-emerald-50">
          <img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" className="size-8 lg:size-9" />
          Grocery Planner
        </h1>
        <nav role="tablist" aria-label="Sections" className="section-tabs">
          {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => (
            <button
              key={id}
              id={id}
              role="tab"
              aria-selected={active === id}
              aria-controls="section-content"
              tabIndex={active === id || (active === 'settings' && index === 0) ? 0 : -1}
              onClick={() => onSelect(id)}
              onKeyDown={(event) => {
                const count = NAV_ITEMS.length
                let next = index
                switch (event.key) {
                  case 'ArrowLeft': next = (index + count - 1) % count; break
                  case 'ArrowRight': next = (index + 1) % count; break
                  case 'Home': next = 0; break
                  case 'End': next = count - 1; break
                  default: return
                }
                event.preventDefault()
                const target = NAV_ITEMS[next].id
                document.getElementById(target)?.focus()
                onSelect(target)
              }}
            >
              <Icon className="size-[14px] max-[350px]:hidden md:size-5" />
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex gap-1">
          <button className="bar-action" onClick={toggleTheme} title={themeLabel} aria-label={themeLabel}>
            {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
          </button>
          <button
            className="bar-action"
            id="settings"
            title="Settings"
            aria-label="Settings"
            aria-pressed={active === 'settings'}
            onClick={() => onSelect('settings')}
          >
            <Settings size={21} />
          </button>
        </div>
      </div>
    </header>
  )
}

export function SectionHeading({ title }: { title: string }) {
  const today = new Date()
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="page-title">{title}</h2>
      <span className="flex items-center gap-2 text-sm font-medium text-muted max-[350px]:hidden max-sm:text-xs">
        <CalendarDays size={17} className="max-[390px]:hidden" />
        <span className="hidden md:inline">{today.toLocaleDateString(undefined, { dateStyle: 'full' })}</span>
        <span className="md:hidden">
          {today.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
        </span>
      </span>
    </div>
  )
}
