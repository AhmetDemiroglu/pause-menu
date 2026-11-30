import { useSyncExternalStore } from 'react';

/**
 * Bu oturumda izlenen hikayeler ve sunucu saati farki. Ana sayfadaki sira ile izleyici ekrani
 * ayri rotalar; ikisi bu kucuk depo uzerinden haberlesir (izlenen daire sirada hemen soner).
 */
let seen: ReadonlySet<number> = new Set();
/** Siralamada kullanilan izlenenler: yalniz izleyici kapaninca guncellenir (commitStoryOrder). */
let orderSeen: ReadonlySet<number> = seen;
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

/**
 * Izleyici kapanirken cagrilir: izlenen daireler sirada arkaya gecer. Izlerken cagrilmaz,
 * yoksa daireler kaydirma sirasinda yer degistirir.
 */
export function commitStoryOrder(): void {
  if (orderSeen === seen) return;
  orderSeen = seen;
  emit();
}

export function getStoryOrderSeen(): ReadonlySet<number> {
  return orderSeen;
}

export function useStoryOrderSeen(): ReadonlySet<number> {
  return useSyncExternalStore(subscribe, getStoryOrderSeen, getStoryOrderSeen);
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
