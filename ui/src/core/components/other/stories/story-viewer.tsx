"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { enUS, tr } from "date-fns/locale";
import { ArrowUpRight, ChevronLeft, ChevronRight, Gamepad2, Pause, X } from "lucide-react";

import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { APP_SCROLL_ID } from "@/core/components/base/topbar-motion";
import { GlassCapsule } from "@/core/components/base/glass-capsule";
import { getRingImageUrl } from "@/core/lib/get-image-url";
import { storyStartIndex } from "@/core/lib/story-logic";
import { cn } from "@/core/lib/utils";
import brandMark from "@core/assets/brand-mark.png";
import { buildLocalizedPathname } from "@/i18n/config";
import type { StoryItem, StoryRing } from "@/models/story/story.model";
import { StoryCountdownView } from "./story-countdown";

const HOLD_MS = 180;
const SWIPE_CLOSE_PX = 90;
const SWIPE_RING_PX = 60;
const TURN_MS = 460;
/** Sahnenin sol ucte biri "onceki", gerisi "sonraki". */
const PREV_ZONE = 0.3;
const BRAND_MARK = brandMark.src;
/** Oklar sahnenin hemen disinda durur. Sahne genisligi = yukseklik x 9/16 (masaustunde yukseklik 100dvh - 3rem). */
const ARROW_OFFSET = "max(1rem, calc(50% - min(100dvh - 3rem, 100vw * 16 / 9) * 0.28125 - 4rem))";

interface StoryViewerProps {
    rings: StoryRing[];
    startRing: number;
    /** Acilis anindaki izlenenler: her dairede ilk izlenmemis hikayeden baslanir. */
    seenIds: ReadonlySet<number>;
    /** Sunucu saati ile cihaz saati arasindaki fark (geri sayim icin). */
    offsetMs?: number;
    /** Hikaye ekrana geldi. Onizlemede cagrilmaz. */
    onSeen?: (id: number) => void;
    onClose: () => void;
    /** Admin onizlemesi: izlenme yazilmaz. */
    preview?: boolean;
}

interface Turn {
    to: number;
    dir: "next" | "prev";
}

/**
 * Tam ekran hikaye izleyici.
 *
 * shadcn Dialog kullanilmiyor: kendi kutusunu dayatiyor. Dogrudan body'ye portal + fixed katman
 * (post-image-lightbox ile ayni gerekce). Kaydirma kilidi <main>'e konur: sayfa body'de degil
 * orada kayiyor.
 *
 * Sure CSS animasyonuyla akar (hero'daki ilerleme cubugu deseni): duraklatma animation-play-state,
 * bitis onAnimationEnd. Daireler arasi gecis iki yuzu olan bir kupun donmesidir; azaltilmis
 * harekette dogrudan gecilir.
 */
export function StoryViewer({ rings, startRing, seenIds, offsetMs = 0, onSeen, onClose, preview = false }: StoryViewerProps) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const router = useRouter();
    const [mounted, setMounted] = useState(false);
    const [ringIndex, setRingIndex] = useState(startRing);
    const [itemIndex, setItemIndex] = useState(() => (rings[startRing] ? storyStartIndex(rings[startRing], seenIds) : 0));
    const [cycle, setCycle] = useState(0);
    const [turn, setTurn] = useState<Turn | null>(null);
    const [holding, setHolding] = useState(false);
    const [userPaused, setUserPaused] = useState(false);
    const [hidden, setHidden] = useState(false);
    const [loaded, setLoaded] = useState<Record<number, boolean>>({});
    const rootRef = useRef<HTMLDivElement>(null);
    const pointer = useRef<{ x: number; y: number; time: number; timer: number; held: boolean } | null>(null);
    const startIndexOf = useCallback((index: number) => (rings[index] ? storyStartIndex(rings[index], seenIds) : 0), [rings, seenIds]);

    useEffect(() => setMounted(true), []);

    const ring = rings[ringIndex];
    const item: StoryItem | undefined = ring?.items[itemIndex];
    const incoming = turn ? rings[turn.to] : null;
    const incomingItem = turn && incoming ? incoming.items[startIndexOf(turn.to)] : null;

    const goRing = useCallback(
        (to: number, dir: Turn["dir"]) => {
            if (to < 0 || to >= rings.length) return false;
            const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (reduced) {
                setRingIndex(to);
                setItemIndex(startIndexOf(to));
                setCycle((value) => value + 1);
            } else {
                setTurn({ to, dir });
            }
            return true;
        },
        [rings.length, startIndexOf],
    );

    const next = useCallback(() => {
        if (turn || !ring) return;
        if (itemIndex < ring.items.length - 1) {
            setItemIndex(itemIndex + 1);
            setCycle((value) => value + 1);
        } else if (!goRing(ringIndex + 1, "next")) {
            onClose();
        }
    }, [goRing, itemIndex, onClose, ring, ringIndex, turn]);

    const prev = useCallback(() => {
        if (turn || !ring) return;
        if (itemIndex > 0) {
            setItemIndex(itemIndex - 1);
            setCycle((value) => value + 1);
        } else if (!goRing(ringIndex - 1, "prev")) {
            // Ilk dairenin ilk hikayesi: bastan oynat.
            setCycle((value) => value + 1);
        }
    }, [goRing, itemIndex, ring, ringIndex, turn]);

    // Kup donusu bitince hedef daire asil daire olur.
    useEffect(() => {
        if (!turn) return;
        const timer = window.setTimeout(() => {
            setRingIndex(turn.to);
            setItemIndex(startIndexOf(turn.to));
            setCycle((value) => value + 1);
            setTurn(null);
        }, TURN_MS);
        return () => window.clearTimeout(timer);
    }, [startIndexOf, turn]);

    // Klavye, kaydirma kilidi, odak, sekme gorunurlugu.
    useEffect(() => {
        const previousFocus = document.activeElement as HTMLElement | null;
        const scroller = document.getElementById(APP_SCROLL_ID);
        const previousScroll = scroller?.style.overflow ?? "";
        const previousBody = document.body.style.overflow;
        if (scroller) scroller.style.overflow = "hidden";
        document.body.style.overflow = "hidden";
        rootRef.current?.focus({ preventScroll: true });

        const onVisibility = () => setHidden(document.hidden);
        onVisibility();
        document.addEventListener("visibilitychange", onVisibility);

        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            if (scroller) scroller.style.overflow = previousScroll;
            document.body.style.overflow = previousBody;
            previousFocus?.focus?.({ preventScroll: true });
        };
    }, [mounted]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
            else if (event.key === "ArrowRight") next();
            else if (event.key === "ArrowLeft") prev();
            else if (event.key === " " || event.code === "Space") {
                event.preventDefault();
                setUserPaused((value) => !value);
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [next, onClose, prev]);

    // Ekrana gelen hikaye izlendi sayilir. Gorsel inmeden sayilmaz: bos kare izlenme degildir.
    const itemId = item?.id;
    const itemLoaded = itemId != null && loaded[itemId] === true;
    useEffect(() => {
        if (preview || turn || itemId == null || !itemLoaded) return;
        onSeen?.(itemId);
    }, [itemId, itemLoaded, onSeen, preview, turn]);

    // Siradaki gorsel onden istenir: gecis aninda bos kare gorunmesin.
    useEffect(() => {
        if (!ring) return;
        const upcoming = ring.items[itemIndex + 1] ?? rings[ringIndex + 1]?.items[startIndexOf(ringIndex + 1)];
        if (!upcoming) return;
        const image = new window.Image();
        image.src = upcoming.mediaUrl;
    }, [itemIndex, ring, ringIndex, rings, startIndexOf]);

    const markLoaded = useCallback((id: number) => setLoaded((value) => (value[id] ? value : { ...value, [id]: true })), []);

    const openLink = useCallback(
        (target: StoryItem) => {
            const link = target.link;
            if (!link) return;
            if (link.kind === "external") {
                window.open(link.url, "_blank", "noopener,noreferrer");
                return;
            }
            onClose();
            router.push(buildLocalizedPathname(link.url, locale));
        },
        [locale, onClose, router],
    );

    // ------------------------------------------------------------------ dokunma

    const releasePointer = () => {
        const state = pointer.current;
        if (!state) return null;
        window.clearTimeout(state.timer);
        pointer.current = null;
        setHolding(false);
        return state;
    };

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || turn) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const state = { x: event.clientX, y: event.clientY, time: performance.now(), timer: 0, held: false };
        state.timer = window.setTimeout(() => {
            state.held = true;
            setHolding(true);
        }, HOLD_MS);
        pointer.current = state;
    };

    const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = releasePointer();
        if (!state) return;
        const dx = event.clientX - state.x;
        const dy = event.clientY - state.y;

        if (dy > SWIPE_CLOSE_PX && Math.abs(dy) > Math.abs(dx)) {
            onClose();
            return;
        }
        if (Math.abs(dx) > SWIPE_RING_PX && Math.abs(dx) > Math.abs(dy)) {
            const moved = dx < 0 ? goRing(ringIndex + 1, "next") : goRing(ringIndex - 1, "prev");
            if (!moved && dx < 0) onClose();
            return;
        }
        // Basili tutma duraklatmadir, birakinca kaldigi yerden surer.
        if (state.held) return;

        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX - box.left < box.width * PREV_ZONE) prev();
        else next();
    };

    const header = useMemo(() => {
        if (!item) return "";
        return formatDistanceToNowStrict(new Date(item.publishedAt), { locale: locale === "tr" ? tr : enUS });
    }, [item, locale]);

    if (!mounted || !ring || !item) return null;

    const paused = holding || userPaused || hidden || turn !== null || !itemLoaded;

    const overlay = (
        <div
            ref={rootRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("stories.viewerLabel")}
            tabIndex={-1}
            // "dark": izleyici her temada koyu; cam dugme koyu tema degerlerini kullanir.
            className="dark fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#0b0912] outline-none"
            // Portal DOM'da body'de ama React olaylari React agacindan yukari cikar; kesilmezse
            // izleyicideki tiklama arkadaki sayfanin isleyicilerine de duser.
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
        >
            {/* Arkada ayni gorselin bulanigi: sahne 9:16 kalir, kenarlar bos gorunmez. */}
            <img src={item.mediaUrl} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full scale-125 object-cover opacity-45 blur-3xl" />
            <div className="pointer-events-none absolute inset-0 bg-black/45" />

            <button
                type="button"
                onClick={prev}
                aria-label={t("stories.previous")}
                style={{ left: ARROW_OFFSET }}
                className="absolute top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white/12 p-2.5 text-white transition-colors hover:bg-white/25 md:block"
            >
                <ChevronLeft className="size-6" />
            </button>
            <button
                type="button"
                onClick={next}
                aria-label={t("stories.next")}
                style={{ right: ARROW_OFFSET }}
                className="absolute top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white/12 p-2.5 text-white transition-colors hover:bg-white/25 md:block"
            >
                <ChevronRight className="size-6" />
            </button>

            <div
                className="story-stage story-viewer-in relative aspect-[9/16] h-[min(100dvh,calc(100vw*16/9))] md:h-[min(calc(100dvh-3rem),calc(100vw*16/9))]"
                style={{ perspective: "1600px" }}
            >
                <div className="story-cube absolute inset-0" data-turn={turn?.dir}>
                    <StoryFace
                        key={ring.id}
                        role="current"
                        ring={ring}
                        item={item}
                        itemIndex={itemIndex}
                        cycle={cycle}
                        paused={paused}
                        chromeHidden={holding}
                        showPauseBadge={userPaused}
                        offsetMs={offsetMs}
                        age={header}
                        interactive={!turn}
                        onLoaded={markLoaded}
                        onEnded={next}
                        onClose={onClose}
                        onOpenLink={openLink}
                        onPointerDown={onPointerDown}
                        onPointerUp={onPointerUp}
                        onPointerCancel={releasePointer}
                    />
                    {turn && incoming && incomingItem ? (
                        <StoryFace
                            key={incoming.id}
                            role="incoming"
                            ring={incoming}
                            item={incomingItem}
                            itemIndex={startIndexOf(turn.to)}
                            cycle={-1}
                            paused
                            chromeHidden={false}
                            showPauseBadge={false}
                            offsetMs={offsetMs}
                            age=""
                            interactive={false}
                            onLoaded={markLoaded}
                            onEnded={next}
                            onClose={onClose}
                            onOpenLink={openLink}
                        />
                    ) : null}
                </div>
            </div>
        </div>
    );

    return createPortal(overlay, document.body);
}

interface StoryFaceProps {
    role: "current" | "incoming";
    ring: StoryRing;
    item: StoryItem;
    itemIndex: number;
    cycle: number;
    paused: boolean;
    chromeHidden: boolean;
    showPauseBadge: boolean;
    offsetMs: number;
    age: string;
    interactive: boolean;
    onLoaded: (id: number) => void;
    onEnded: () => void;
    onClose: () => void;
    onOpenLink: (item: StoryItem) => void;
    onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerUp?: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerCancel?: () => void;
}

function StoryFace({
    role,
    ring,
    item,
    itemIndex,
    cycle,
    paused,
    chromeHidden,
    showPauseBadge,
    offsetMs,
    age,
    interactive,
    onLoaded,
    onEnded,
    onClose,
    onOpenLink,
    onPointerDown,
    onPointerUp,
    onPointerCancel,
}: StoryFaceProps) {
    const t = useI18n();
    const avatar = ring.imageUrl ? (getRingImageUrl(ring.imageUrl) ?? ring.imageUrl) : BRAND_MARK;
    const linkLabel = item.link?.label || (item.link?.kind === "game" ? t("stories.linkGame") : t("stories.linkOpen"));

    return (
        <div className="story-face absolute inset-0 overflow-hidden bg-[#14101F] md:rounded-3xl" data-role={role}>
            <img
                key={item.id}
                src={item.mediaUrl}
                alt={ring.title ?? ""}
                draggable={false}
                decoding="async"
                onLoad={() => onLoaded(item.id)}
                // Gorsel inmezse sure yine aksin: izleyici bozuk karede takili kalmasin.
                onError={() => onLoaded(item.id)}
                className="absolute inset-0 size-full object-cover"
            />

            {item.countdown ? (
                <StoryCountdownView key={`countdown-${item.id}`} layout={item.countdown} offsetMs={offsetMs} />
            ) : item.countdownPending ? (
                <StoryCountdownView
                    key={`pending-${item.id}`}
                    layout={{ ...item.countdownPending, targetUtc: null, pending: { year: item.countdownPending.year ?? null } }}
                />
            ) : null}

            {/* Dokunma katmani: tik, basili tutma, kaydirma. Ust seritteki ve alttaki dugmeler bunun ustunde. */}
            <div
                className="absolute inset-0 touch-none"
                onPointerDown={interactive ? onPointerDown : undefined}
                onPointerUp={interactive ? onPointerUp : undefined}
                onPointerCancel={interactive ? onPointerCancel : undefined}
            />

            <div
                className={cn(
                    "pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 via-black/25 to-transparent px-3 pt-3 pb-10 transition-opacity duration-200",
                    chromeHidden && "opacity-0",
                )}
            >
                <div className="flex gap-1">
                    {ring.items.map((entry, index) => (
                        <span key={entry.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
                            {index < itemIndex ? <span className="block size-full bg-white" /> : null}
                            {index === itemIndex && cycle >= 0 ? (
                                <span
                                    key={`${entry.id}-${cycle}`}
                                    className="story-progress-fill block size-full bg-white"
                                    data-paused={paused}
                                    style={{ ["--story-duration" as string]: `${Math.max(1, item.durationSeconds)}s` }}
                                    onAnimationEnd={onEnded}
                                />
                            ) : null}
                        </span>
                    ))}
                </div>

                <div className="mt-3 flex items-center gap-2.5">
                    <img src={avatar} alt="" className="size-8 shrink-0 rounded-full border border-white/40 bg-[#14101F] object-cover" />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white drop-shadow">{ring.title ?? "Pause Menu"}</p>
                        {age ? <p className="text-xs text-white/75 drop-shadow">{age}</p> : null}
                    </div>
                    {showPauseBadge ? <Pause className="size-4 text-white" aria-label={t("stories.paused")} /> : null}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t("common.close")}
                        className="pointer-events-auto rounded-full p-1.5 text-white transition-colors hover:bg-white/20"
                    >
                        <X className="size-5" />
                    </button>
                </div>
            </div>

            {item.link ? (
                <div className={cn("absolute inset-x-0 bottom-[5%] flex justify-center px-6 transition-opacity duration-200", chromeHidden && "opacity-0")}>
                    <button type="button" onClick={() => onOpenLink(item)} className="max-w-full rounded-full transition-transform hover:scale-[1.03] active:scale-95">
                        {/* Mercek kapali: 40 px'lik kapsulun yuvarlak ucu arkadaki fotografi yildiz gibi bukuyordu. */}
                        <GlassCapsule tone="dense" lens={false} className="rounded-full px-5 py-2.5 text-sm font-semibold text-white">
                            {/* Cam kapsul icerigi kendi katmanina sarar; satir duzeni icteki span'da. */}
                            <span className="flex items-center gap-2">
                                {item.link.kind === "game" ? <Gamepad2 className="size-4 shrink-0" /> : <ArrowUpRight className="size-4 shrink-0" />}
                                <span className="truncate">{linkLabel}</span>
                            </span>
                        </GlassCapsule>
                    </button>
                </div>
            ) : null}
        </div>
    );
}
