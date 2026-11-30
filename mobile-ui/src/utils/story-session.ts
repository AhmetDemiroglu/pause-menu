import { useSyncExternalStore } from 'react';

/**
 * Bu oturumda izlenen hikayeler ve sunucu saati farki. Ana sayfadaki sira ile izleyici ekrani
 * ayri rotalar; ikisi bu kucuk depo uzerinden haberlesir (izlenen daire sirada hemen soner).
 */
let seen: ReadonlySet<number> = new Set();
let offsetMs = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function markStorySeen(id: number): void {
  if (seen.has(id)) return;
  seen = new Set(seen).add(id);
  emit();
}

export function getStorySeen(): ReadonlySet<number> {
  return seen;
}

export function useStorySeen(): ReadonlySet<number> {
  return useSyncExternalStore(subscribe, getStorySeen, getStorySeen);
}

/** Cihaz saati kayiksa geri sayim da kayar; fark taze yanittaki sunucu saatinden olculur. */
export function setStoryServerTime(serverTime: string): void {
  const offset = Date.parse(serverTime) - Date.now();
  offsetMs = Number.isFinite(offset) && Math.abs(offset) > 2000 ? offset : 0;
}

export function getStoryOffsetMs(): number {
  return offsetMs;
}

/** Sira ve izleyici ayni sorguyu paylasir. */
export const STORY_QUERY_KEY = ['stories'] as const;
