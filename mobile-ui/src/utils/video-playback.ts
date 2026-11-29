import { AppState } from 'react-native';

/**
 * Hangi videonun oynayacagina karar veren tek yer (web'deki video-playback ile ayni kural):
 *
 * - Video ekrana TAM girince baslar, yaridan cogu cikinca durur.
 * - Ayni anda tek video oynar; birden fazla aday varsa ekranin ortasina yakin olan.
 * - Ekran degisince, uygulama arka plana gecince ve tam ekran izleyici acikken durur.
 *
 * Ayni gonderi birden fazla yerde bagli olabilir (akis sekmeleri, altta kalan ekran); karar bu yuzden
 * listeye degil buraya ait.
 */
export interface Visibility {
  /** Tamami ekranda (ya da ekrandan uzunsa ekrani kapliyor). */
  fully: boolean;
  /** En az yarisi ekranda. */
  half: boolean;
  /** Bir kismi ekranda: oynatici hazirlanabilir. */
  near: boolean;
  /** Ekran ortasina uzaklik (px). */
  distance: number;
}

const HIDDEN: Visibility = { fully: false, half: false, near: false, distance: Number.MAX_VALUE };

interface Entry extends Visibility {
  onActive: (active: boolean) => void;
  onNear: (near: boolean) => void;
}

const entries = new Map<number, Entry>();
let activeId: number | null = null;
let suspended = 0;
let nextId = 1;

/** Kalinan saniye: akis, detay ve tam ekran arasinda video bastan baslamaz. */
export const lastPosition = new Map<string, number>();

function activate(id: number | null) {
  if (activeId === id) return;
  if (activeId !== null) entries.get(activeId)?.onActive(false);
  activeId = id;
  if (id !== null) entries.get(id)?.onActive(true);
}

function evaluate() {
  if (suspended > 0 || AppState.currentState !== 'active') {
    activate(null);
    return;
  }

  if (activeId !== null) {
    const current = entries.get(activeId);
    if (!current || !(current.half || current.fully)) activate(null);
    else if (current.fully) return;
  }

  let best: number | null = null;
  let bestDistance = Number.MAX_VALUE;
  for (const [id, entry] of entries) {
    if (!entry.fully || entry.distance >= bestDistance) continue;
    best = id;
    bestDistance = entry.distance;
  }
  if (best !== null) activate(best);
}

AppState.addEventListener('change', evaluate);

export function registerVideo(callbacks: Pick<Entry, 'onActive' | 'onNear'>): { id: number; release: () => void } {
  const id = nextId++;
  entries.set(id, { ...HIDDEN, ...callbacks });
  return {
    id,
    release: () => {
      entries.delete(id);
      if (activeId === id) activeId = null;
      evaluate();
    },
  };
}

export function reportVisibility(id: number, visibility: Visibility = HIDDEN): void {
  const entry = entries.get(id);
  if (!entry) return;
  const wasNear = entry.near;
  Object.assign(entry, visibility);
  if (wasNear !== entry.near) entry.onNear(entry.near);
  evaluate();
}

/** Tam ekran izleyici acikken akis durur. Donen fonksiyon geri acar. */
export function suspendPlayback(): () => void {
  suspended += 1;
  evaluate();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    suspended -= 1;
    evaluate();
  };
}
