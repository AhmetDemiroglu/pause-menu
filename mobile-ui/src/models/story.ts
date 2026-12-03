/** Hikayeler (backend StoryDtos.cs). Daireleri sunucu kurar; istemci gruplama kurali bilmez. */

/** Sayacin sahnedeki yeri ve gorunumu. Canli sayac ve "tarih bekleniyor" plakasi ayni yere cizilir. */
export interface StoryCountdownPlacement {
  /** Merkez noktasi, 9:16 sahneye gore 0..1. */
  x: number;
  y: number;
  scale: number;
  rotation: number;
  style: string;
  accent: string;
  showLabel: boolean;
  gameName?: string | null;
}

export interface StoryCountdown extends StoryCountdownPlacement {
  /** ISO, UTC. */
  targetUtc: string;
}

/** Kesin tarih yok: sayacin yerinde "tarih bekleniyor" plakasi durur. */
export interface StoryPendingCountdown extends StoryCountdownPlacement {
  /** Yalniz yil biliniyorsa o yil. */
  year?: number | null;
}

export interface StoryLink {
  /** game ve internal uygulama ici yoldur, external tarayicida acilir. */
  kind: string;
  url: string;
  label?: string | null;
}

export interface StoryItem {
  id: number;
  kind: string;
  mediaType: string;
  mediaUrl: string;
  durationSeconds: number;
  publishedAt: string;
  countdown?: StoryCountdown | null;
  /** countdown ile ikisi birden dolu gelmez. Bu alani tanimayan eski surum sayacsiz cizer. */
  countdownPending?: StoryPendingCountdown | null;
  link?: StoryLink | null;
}

export interface StoryRing {
  id: string;
  kind: string;
  title?: string | null;
  /** Bos ise marka simgesi cizilir. */
  imageUrl?: string | null;
  targetUtc?: string | null;
  /** Kesin tarih yokken bilinen cikis yili (rozet). */
  releaseYear?: number | null;
  items: StoryItem[];
}

export interface StoryFeed {
  serverTime: string;
  rings: StoryRing[];
  seenIds: number[];
}
