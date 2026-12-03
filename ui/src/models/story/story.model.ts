/** Hikayeler (backend StoryDtos.cs). Daireleri sunucu kurar; istemci gruplama kurali bilmez. */

export type StoryRingKind = "official" | "game" | (string & {});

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
    /** game ve internal uygulama ici yoldur, external yeni sekmede acilir. */
    kind: "game" | "internal" | "external" | (string & {});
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
    /** countdown ile ikisi birden dolu gelmez. */
    countdownPending?: StoryPendingCountdown | null;
    link?: StoryLink | null;
}

export interface StoryRing {
    id: string;
    kind: StoryRingKind;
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

// ------------------------------------------------------------------ admin

export type StoryKind = "countdown" | "free";
export type StoryState = "draft" | "scheduled" | "live" | "archived";
export type StoryVisibility = "off" | "admins" | "everyone";

export interface StoryGame {
    id: number;
    slug: string;
    name: string;
    released?: string | null;
    backgroundImage?: string | null;
    coverImage?: string | null;
}

export interface StoryAdmin {
    id: number;
    kind: StoryKind;
    state: StoryState;
    archiveReason?: "expired" | "released" | "unpublished" | "noDate" | null;
    mediaUrl?: string | null;
    backgroundUrl?: string | null;
    ringImageUrl?: string | null;
    layersJson?: string | null;
    game?: StoryGame | null;
    manualReleaseDate?: string | null;
    releaseTime?: string | null;
    usesSystemDate: boolean;
    targetUtc?: string | null;
    datePending: boolean;
    tentativeYear?: number | null;
    countdownHidden: boolean;
    unconfirmedRelease?: string | null;
    keepAfterReleaseHours: number;
    countdownX: number;
    countdownY: number;
    countdownScale: number;
    countdownRotation: number;
    countdownStyle: string;
    countdownAccent: string;
    countdownShowLabel: boolean;
    linkUrl?: string | null;
    linkLabel?: string | null;
    linkToGame: boolean;
    durationSeconds: number;
    language?: string | null;
    publishedAt?: string | null;
    expiresAt?: string | null;
    createdAt: string;
    updatedAt: string;
    viewCount: number;
}

export interface StoryAdminList {
    items: StoryAdmin[];
    totalCount: number;
    liveCount: number;
    scheduledCount: number;
    draftCount: number;
    archivedCount: number;
}

export interface StorySave {
    kind: StoryKind;
    gameId?: number | null;
    manualReleaseDate?: string | null;
    releaseTime?: string | null;
    keepAfterReleaseHours: number;
    mediaUrl?: string | null;
    backgroundUrl?: string | null;
    ringImageUrl?: string | null;
    layersJson?: string | null;
    countdownX: number;
    countdownY: number;
    countdownScale: number;
    countdownRotation: number;
    countdownStyle: string;
    countdownAccent: string;
    countdownShowLabel: boolean;
    countdownHidden: boolean;
    unconfirmedRelease?: string | null;
    linkUrl?: string | null;
    linkLabel?: string | null;
    linkToGame: boolean;
    durationSeconds: number;
    language?: string | null;
}

export interface StoryPublish {
    publishAt?: string | null;
    lifetimeHours?: number | null;
    expiresAt?: string | null;
}

export interface StoryViewer {
    userId: number;
    username: string;
    firstName?: string | null;
    profileImageUrl?: string | null;
    firstViewedAt: string;
    lastViewedAt: string;
}

export interface StoryViewerList {
    items: StoryViewer[];
    totalCount: number;
}

export interface StorySettings {
    visibility: StoryVisibility;
}

export interface StoryImageUpload {
    url: string;
    width: number;
    height: number;
}
