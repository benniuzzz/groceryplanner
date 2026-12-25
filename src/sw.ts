/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching'
import type { PrecacheEntry } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { NetworkFirst } from 'workbox-strategies'

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | PrecacheEntry)[]
}

cleanupOutdatedCaches()

// Network-first for navigations: when online, index.html always comes from
// the server, so a fresh deploy (which references new hashed JS/CSS) shows
// up on the next launch instead of waiting for a service-worker update
// check. Offline — or if the network takes over 3s — fall back to the
// precached shell. Assets stay cache-first via the precache below; their
// hashed filenames make them immutable, so revalidating them would only
// slow loads down. Registered before precacheAndRoute so this route wins
// for navigation requests.
const pageStrategy = new NetworkFirst({
  cacheName: 'pages',
  networkTimeoutSeconds: 3,
})
registerRoute(
  new NavigationRoute(async (params) => {
    try {
      return await pageStrategy.handle(params)
    } catch {
      const shell = await matchPrecache('index.html')
      if (shell) return shell
      throw new Error('Offline and no cached shell available')
    }
  }),
)

precacheAndRoute(self.__WB_MANIFEST)

self.skipWaiting()
clientsClaim()

const SUPPLIES_URL = new URL('./?tab=supplies', self.location.href).href
const ICON_URL = new URL('./pwa-192x192.png', self.location.href).href

self.addEventListener('push', (event) => {
  let title = 'Grocery Planner'
  let body = 'Tap to see which supplies are still to buy.'
  try {
    const payload = event.data?.json() as
      | { title?: string; body?: string }
      | undefined
    if (payload?.title) title = payload.title
    if (payload?.body) body = payload.body
  } catch {
    // keep defaults on unparseable payloads
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: ICON_URL,
      badge: ICON_URL,
      tag: 'daily-to-buy',
      data: { url: SUPPLIES_URL },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url =
    (event.notification.data as { url?: string } | undefined)?.url ?? SUPPLIES_URL
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      for (const client of clients) {
        await client.navigate(url)
        return client.focus()
      }
      return self.clients.openWindow(url)
    })(),
  )
})
