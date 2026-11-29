import { APP_SCROLL_ID } from "@/core/components/base/topbar-motion";

/**
 * Hangi videonun oynayacagina karar veren tek yer.
 *
 * - Video ekrana TAM girince baslar, yaridan cogu cikinca durur.
 * - Ayni anda tek video oynar; birden fazla aday varsa ekranin ortasina yakin olan.
 * - Elle durdurulan video, gorunumden cikip donene kadar kendiliginden baslamaz.
 * - Sekme gizlenince ve bir pencere (dialog) acikken durur.
 */
export interface PlaybackEntry {
    element: HTMLElement;
    play: () => void;
    pause: () => void;
    /** Tam ekrandayken gorunurluk olcumu anlamsizdir, video durdurulmaz. */
    isFullscreen: () => boolean;
}

interface Tracked extends PlaybackEntry {
    ratio: number;
    visibleHeight: number;
    rootHeight: number;
    center: number;
    heldByUser: boolean;
}

const START_RATIO = 0.98;
const STOP_RATIO = 0.5;
/** Ekrandan uzun video hicbir zaman tam giremez: ekranin bu kadarini kaplarsa yeterli. */
const TALL_COVERAGE = 0.92;

const entries = new Map<HTMLElement, Tracked>();
let active: Tracked | null = null;
let frame = 0;
let globalsBound = false;

/** Azaltilmis hareket ya da veri tasarrufu: kendiliginden baslamaz, dokununca oynar. */
export const autoplayAllowed = (): boolean => {
    if (typeof window === "undefined") return false;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !connection?.saveData;
};

const pageBlocked = () =>
    document.hidden || document.querySelector("[role='dialog'][data-state='open']:not([data-video-host])") !== null;

const isFullyVisible = (entry: Tracked) =>
    entry.ratio >= START_RATIO || (entry.rootHeight > 0 && entry.visibleHeight >= entry.rootHeight * TALL_COVERAGE);

function schedule() {
    if (!frame) frame = requestAnimationFrame(evaluate);
}

function activate(entry: Tracked | null) {
    if (active === entry) return;
    active?.pause();
    active = entry;
    entry?.play();
}

function evaluate() {
    frame = 0;
    if (active && active.isFullscreen()) return;

    if (pageBlocked()) {
        activate(null);
        return;
    }

    if (active) {
        const stillVisible = active.ratio >= STOP_RATIO || isFullyVisible(active);
        if (!stillVisible || !entries.has(active.element)) activate(null);
        else if (isFullyVisible(active)) return;
    }

    if (!autoplayAllowed()) return;

    let best: Tracked | null = null;
    for (const entry of entries.values()) {
        if (entry.heldByUser || !isFullyVisible(entry)) continue;
        if (!best || Math.abs(entry.center) < Math.abs(best.center)) best = entry;
    }
    if (best) activate(best);
}

interface RootObserver {
    observer: IntersectionObserver;
    count: number;
}

const observers = new Map<string, RootObserver>();

/** Ust cubuk ve yapiskan sekmeler icerigin ustunde durur: altinda kalan kisim gorunur sayilmaz. */
function topInset(): number {
    const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h")) || 56;
    const sticky = document.querySelector<HTMLElement>("[data-video-inset]");
    return Math.round(bar + (sticky ? sticky.offsetHeight + 8 : 0));
}

function acquire(element: HTMLElement): () => void {
    const scroller = document.getElementById(APP_SCROLL_ID);
    const root = scroller?.contains(element) ? scroller : null;
    const inset = root ? topInset() : 0;
    const key = `${root ? "app" : "view"}:${inset}`;

    let shared = observers.get(key);
    if (!shared) {
        const observer = new IntersectionObserver(
            (records) => {
                for (const record of records) {
                    const entry = entries.get(record.target as HTMLElement);
                    if (!entry) continue;
                    entry.ratio = record.intersectionRatio;
                    entry.visibleHeight = record.intersectionRect.height;
                    entry.rootHeight = record.rootBounds?.height ?? 0;
                    const middle = record.rootBounds ? record.rootBounds.top + record.rootBounds.height / 2 : 0;
                    entry.center = record.boundingClientRect.top + record.boundingClientRect.height / 2 - middle;
                    if (record.intersectionRatio === 0) entry.heldByUser = false;
                }
                schedule();
            },
            { root, rootMargin: `-${inset}px 0px 0px 0px`, threshold: [0, 0.25, 0.5, 0.75, 0.9, 0.95, 0.98, 1] },
        );
        shared = { observer, count: 0 };
        observers.set(key, shared);
    }

    shared.count += 1;
    shared.observer.observe(element);
    return () => {
        const current = observers.get(key);
        if (!current) return;
        current.observer.unobserve(element);
        current.count -= 1;
        if (current.count === 0) {
            current.observer.disconnect();
            observers.delete(key);
        }
    };
}

function bindGlobals() {
    if (globalsBound) return;
    globalsBound = true;
    document.addEventListener("visibilitychange", schedule);
    document.addEventListener("fullscreenchange", schedule);
    // Radix pencereleri acilip kapanirken body'ye oznitelik yazar.
    new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ["data-scroll-locked", "style"] });
}

export function registerVideo(entry: PlaybackEntry): () => void {
    bindGlobals();
    const tracked: Tracked = { ...entry, ratio: 0, visibleHeight: 0, rootHeight: 0, center: 0, heldByUser: false };
    entries.set(entry.element, tracked);
    const release = acquire(entry.element);
    return () => {
        release();
        entries.delete(entry.element);
        if (active === tracked) active = null;
        schedule();
    };
}

/** Kullanici dokundu: bu video oynar, digeri durur. */
export function playByUser(element: HTMLElement): void {
    const entry = entries.get(element);
    if (!entry) return;
    entry.heldByUser = false;
    if (active === entry) entry.play();
    else activate(entry);
}

/** Kullanici durdurdu: gorunumden cikip donene kadar kendiliginden baslamaz. */
export function pauseByUser(element: HTMLElement): void {
    const entry = entries.get(element);
    if (!entry) return;
    entry.heldByUser = true;
    if (active === entry) activate(null);
    else entry.pause();
}
