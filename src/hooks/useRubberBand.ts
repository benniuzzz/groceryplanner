import { useEffect } from 'react'
import type { RefObject } from 'react'

// Rubber-band overscroll for the page bottom, mobile only (Yancong,
// 2026-12-27, an experiment). Android Chrome gives a PWA no elastic
// overscroll of its own, so this is hand-rolled: once the document is
// scrolled to the very bottom, further upward finger movement translates
// the app root with diminishing resistance instead of doing nothing, and
// releasing the touch springs it back with a slight overshoot.
//
// Deliberately narrow: it never calls preventDefault (normal scrolling and
// pull-to-refresh at the top are untouched), it only engages on pages that
// actually scroll, and it stands down while a modal is open (modals are
// portaled to <body>, so a `.fixed` direct child of body means one is up).
const MAX_OFFSET = 100
const RESISTANCE_SPAN = 140
const SNAP_BACK = 'transform 0.55s cubic-bezier(0.22, 1.4, 0.36, 1)'

const resist = (pull: number) =>
  MAX_OFFSET * (1 - Math.exp(-pull / RESISTANCE_SPAN))

export function useRubberBand(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el || !window.matchMedia('(pointer: coarse)').matches) return

    let touchId: number | null = null
    let lastY = 0
    let pull = 0
    let snapTimer: number | undefined

    const scrollable = () =>
      document.documentElement.scrollHeight > window.innerHeight + 1
    const atBottom = () =>
      window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - 1
    const modalOpen = () => document.body.querySelector(':scope > .fixed')

    const apply = () => {
      el.style.transform =
        pull > 0 ? `translateY(${-resist(pull)}px)` : ''
    }

    const onTouchStart = (e: TouchEvent) => {
      if (touchId !== null || e.touches.length !== 1) return
      if (!scrollable() || modalOpen()) return
      window.clearTimeout(snapTimer)
      el.style.transition = ''
      // Re-grabbing mid-snap-back: seed the pull from wherever the root
      // currently sits so the band continues from there instead of jumping.
      const ty = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42
      pull = ty < 0 ? -RESISTANCE_SPAN * Math.log(1 + ty / MAX_OFFSET) : 0
      touchId = e.touches[0].identifier
      lastY = e.touches[0].clientY
    }

    const onTouchMove = (e: TouchEvent) => {
      if (touchId === null) return
      const touch = Array.from(e.touches).find(
        (t) => t.identifier === touchId,
      )
      if (!touch) return
      const dy = lastY - touch.clientY
      lastY = touch.clientY
      if (pull > 0 || (dy > 0 && atBottom())) {
        pull = Math.max(0, pull + dy)
        apply()
      }
    }

    const onTouchEnd = (e: TouchEvent) => {
      if (touchId === null) return
      if (
        Array.from(e.changedTouches).some((t) => t.identifier === touchId)
      ) {
        touchId = null
        if (pull > 0) {
          pull = 0
          el.style.transition = SNAP_BACK
          el.style.transform = ''
          snapTimer = window.setTimeout(() => {
            el.style.transition = ''
          }, 600)
        }
      }
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.clearTimeout(snapTimer)
      el.style.transform = ''
      el.style.transition = ''
    }
  }, [ref])
}
