/** Hikayeler (backend StoryDtos.cs). Daireleri sunucu kurar; istemci gruplama kurali bilmez. */

export interface StoryCountdown {
  /** ISO, UTC. */
  targetUtc: string;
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
  link?: StoryLink | null;
}

export interface StoryRing {
  id: string;
  kind: string;
  title?: string | null;
  /** Bos ise marka simgesi cizilir. */
  imageUrl?: string | null;
  targetUtc?: string | null;
  items: StoryItem[];
}

export interface StoryFeed {
  serverTime: string;
  rings: StoryRing[];
  seenIds: number[];
}
