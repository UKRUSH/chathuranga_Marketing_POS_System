import "server-only";
import type { CacheDomain } from "@/lib/cache";

/**
 * "Something changed" signals for open browser tabs, without touching the database.
 *
 * `invalidate()` (lib/cache.ts) — called by every Server Action after its change commits — calls
 * `emitDataChange`. Each open live stream (/api/notifications/stream) listens here and forwards a
 * `change` event; pages such as the dashboard refresh only then, instead of on a timer.
 *
 * In-process only: with one server instance (the Railway setup) that is every change. Changes made
 * on another instance reach tabs on this one at their next page load.
 */

type Listener = (domains: CacheDomain[]) => void;
type Hub = { listeners: Set<Listener>; lastChangeAt: number };

const g = globalThis as unknown as { __cmsChangeHub?: Hub };
const hub: Hub = (g.__cmsChangeHub ??= { listeners: new Set(), lastChangeAt: 0 });

export function emitDataChange(domains: CacheDomain[]) {
  if (!domains.length) return;
  hub.lastChangeAt = Date.now();
  for (const listener of hub.listeners) {
    try {
      listener(domains);
    } catch {
      // One broken stream must not stop the others.
    }
  }
}

/** Listen for changes; returns the unsubscribe function. */
export function onDataChange(listener: Listener): () => void {
  hub.listeners.add(listener);
  return () => hub.listeners.delete(listener);
}

/** When this process last saw a change (ms since epoch, 0 = none since it started). */
export function lastDataChangeAt() {
  return hub.lastChangeAt;
}
