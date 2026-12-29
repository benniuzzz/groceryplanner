import { useCallback, useRef, useState } from 'react'
import * as api from '../lib/api'
import type { Purchase } from '../lib/types'

const PAGE_SIZE = 200

export type PurchaseHistoryPhase = 'idle' | 'loading' | 'ready' | 'error'

export interface PurchaseHistory {
  rows: Purchase[]
  phase: PurchaseHistoryPhase
  loadingMore: boolean
  hasMore: boolean
  error: string | null
  /** Load the last 6 months. No-ops once loaded; retries after an error. */
  start: () => void
  /** Page in the next chunk of older history (scroll handler). */
  loadMore: () => void
  /** Reset to the first window after a mutation (buy, clear). */
  reload: () => void
}

function sixMonthsAgo(): Date {
  const d = new Date()
  d.setMonth(d.getMonth() - 6)
  return d
}

// Purchase history is kept out of the app's initial data load on purpose:
// the table grows forever, so the history panel owns its own lifecycle —
// nothing is fetched until the panel is first opened, the first fetch
// covers only the last 6 months, and older history pages in on scroll.
export function usePurchaseHistory(): PurchaseHistory {
  const [rows, setRows] = useState<Purchase[]>([])
  const [phase, setPhaseState] = useState<PurchaseHistoryPhase>('idle')
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const phaseRef = useRef(phase)
  const setPhase = (p: PurchaseHistoryPhase) => {
    phaseRef.current = p
    setPhaseState(p)
  }
  const cursorRef = useRef<api.PurchaseCursor | null>(null)
  const busyRef = useRef(false)

  const loadWindow = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setPhase('loading')
    setError(null)
    cursorRef.current = null
    try {
      const cutoff = sixMonthsAgo()
      const firstPage = await api.fetchPurchasesPage(null, PAGE_SIZE)
      let all = firstPage
      let page = firstPage
      // Keep paging until the loaded rows reach back past the cutoff (or
      // the history runs out), so the first open shows the whole 6-month
      // window without fetching anything older than it.
      let guard = 0
      while (
        page.length === PAGE_SIZE &&
        all.length > 0 &&
        new Date(all[all.length - 1].purchased_at) >= cutoff &&
        guard < 20
      ) {
        guard += 1
        const last = all[all.length - 1]
        page = await api.fetchPurchasesPage(
          { purchasedAt: last.purchased_at, id: last.id },
          PAGE_SIZE,
        )
        all = [...all, ...page]
      }
      if (all.length > 0) {
        const last = all[all.length - 1]
        cursorRef.current = { purchasedAt: last.purchased_at, id: last.id }
      }
      setRows(all)
      setHasMore(page.length === PAGE_SIZE)
      setPhase('ready')
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Failed to load purchase history',
      )
      setPhase('error')
    } finally {
      busyRef.current = false
    }
  }, [])

  const start = useCallback(() => {
    if (phaseRef.current === 'idle' || phaseRef.current === 'error') {
      void loadWindow()
    }
  }, [loadWindow])

  const reload = useCallback(() => {
    if (phaseRef.current !== 'idle') void loadWindow()
  }, [loadWindow])

  const loadMore = useCallback(async () => {
    if (busyRef.current || phaseRef.current !== 'ready') return
    const cursor = cursorRef.current
    if (!cursor) return
    busyRef.current = true
    setLoadingMore(true)
    try {
      const page = await api.fetchPurchasesPage(cursor, PAGE_SIZE)
      if (page.length > 0) {
        const last = page[page.length - 1]
        cursorRef.current = { purchasedAt: last.purchased_at, id: last.id }
        setRows((prev) => [...prev, ...page])
      }
      setHasMore(page.length === PAGE_SIZE)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Failed to load older purchases',
      )
    } finally {
      busyRef.current = false
      setLoadingMore(false)
    }
  }, [])

  return {
    rows,
    phase,
    loadingMore,
    hasMore,
    error,
    start,
    loadMore,
    reload,
  }
}
