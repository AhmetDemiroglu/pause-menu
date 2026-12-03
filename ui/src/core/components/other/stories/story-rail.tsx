"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { getStoryFeed, recordStoryViews } from "@/api/story/story.api";
import { useAuth } from "@/core/hooks/use-auth";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { getRingImageUrl } from "@/core/lib/get-image-url";
import { storyBadge, storyOrderRings, storyRingSeen, storySanitizeRings } from "@/core/lib/story-logic";
import { cn } from "@/core/lib/utils";
import brandMark from "@core/assets/brand-mark.png";
import type { StoryFeed, StoryRing } from "@/models/story/story.model";
import { StoryViewer } from "./story-viewer";

const BRAND_MARK = brandMark.src;
const FLUSH_MS = 700;

interface OpenViewer {
    rings: StoryRing[];
    startRing: number;
    seen: ReadonlySet<number>;
}

/**
 * Ana sayfadaki hikaye sirasi. Hikaye yoksa HICBIR SEY cizmez, yer de ayirmaz.
 *
 * initialFeed sunucudan anonim gelir (kayma olmasin diye ilk HTML'de). Giris yapmis kullanicida
 * istemci sorgusu TUM listeyi degistirir: izlenenler ve "yalniz adminler" modundaki daireler
 * yalniz oradan gelir. Misafir ve botlar ek istek atmaz.
 */
export default function StoryRail({ initialFeed }: { initialFeed: StoryFeed | null }) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const { isAuthenticated } = useAuth();
    const [localSeen, setLocalSeen] = useState<ReadonlySet<number>>(() => new Set());
    const [viewer, setViewer] = useState<OpenViewer | null>(null);
    const pending = useRef<Set<number>>(new Set());
    const flushTimer = useRef(0);
    // Sunucu saati farki yalniz TAZE yanittan olculur: ilk HTML'deki yanit onbellekten gelir, saati eskidir.
    const [offsetMs, setOffsetMs] = useState(0);

    const { data: viewerFeed } = useQuery({
        queryKey: ["stories", locale],
        queryFn: async () => {
            const feed = await getStoryFeed();
            const offset = Date.parse(feed.serverTime) - Date.now();
            setOffsetMs(Number.isFinite(offset) && Math.abs(offset) > 2000 ? offset : 0);
            return feed;
        },
        enabled: isAuthenticated,
        staleTime: 60_000,
        retry: false,
        // Web, backend'den once yayina girerse uc 404 doner: sira bos kalir, bildirim cikmaz.
        meta: { suppressGlobalToast: true },
    });

    const feed = isAuthenticated && viewerFeed ? viewerFeed : initialFeed;

    const seen = useMemo(() => {
        const ids = new Set<number>(feed?.seenIds ?? []);
        localSeen.forEach((id) => ids.add(id));
        return ids;
    }, [feed?.seenIds, localSeen]);

    const rings = useMemo(() => storySanitizeRings(feed?.rings), [feed?.rings]);
    // Izlenmeyen daireler one gecer, ama izlerken DEGIL: izleyici acikken sira acilis anindaki
    // izlenenlerle donar, kapaninca guncel izlenenlerle yeniden kurulur.
    const frozenSeen = viewer?.seen;
    const ordered = useMemo(() => storyOrderRings(rings, frozenSeen ?? seen), [rings, frozenSeen, seen]);

    // Rozet ("23 gun") yanittaki sunucu saatiyle hesaplanir: sunucu ve istemci ayni metni cizer.
    const referenceMs = feed ? Date.parse(feed.serverTime) : 0;

    const flush = useCallback(() => {
        window.clearTimeout(flushTimer.current);
        if (pending.current.size === 0) return;
        const ids = [...pending.current];
        pending.current.clear();
        void recordStoryViews(ids);
    }, []);

    const handleSeen = useCallback(
        (id: number) => {
            setLocalSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
            if (!isAuthenticated) return;
            pending.current.add(id);
            // Hizli gecilen hikayeler tek istekte toplanir.
            window.clearTimeout(flushTimer.current);
            flushTimer.current = window.setTimeout(flush, FLUSH_MS);
        },
        [flush, isAuthenticated],
    );

    useEffect(() => () => flush(), [flush]);

    const open = (index: number) => setViewer({ rings: ordered, startRing: index, seen });
    const scroller = useRef<HTMLDivElement>(null);
    const close = useCallback(() => {
        flush();
        setViewer(null);
        // Sira yeniden kurulur; izlenmeyenler basta, liste de basa doner.
        scroller.current?.scrollTo({ left: 0 });
    }, [flush]);

    const [edges, setEdges] = useState({ start: false, end: false });
    const measure = useCallback(() => {
        const element = scroller.current;
        if (!element) return;
        setEdges({
            start: element.scrollLeft > 4,
            end: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
        });
    }, []);

    useEffect(() => {
        measure();
        const element = scroller.current;
        if (!element) return;
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [measure, ordered.length]);

    const scrollBy = (direction: 1 | -1) => scroller.current?.scrollBy({ left: direction * 320, behavior: "smooth" });

    if (ordered.length === 0) return null;

    return (
        <section aria-label={t("stories.railLabel")} className="relative mb-4">
            <div ref={scroller} onScroll={measure} className="no-scrollbar -mx-1 flex snap-x gap-3.5 overflow-x-auto px-1 pt-1 pb-2">
                {ordered.map((ring, index) => (
                    <StoryRingButton key={ring.id} ring={ring} seen={storyRingSeen(ring, seen)} referenceMs={referenceMs} onOpen={() => open(index)} />
                ))}
            </div>

            {edges.start ? (
                <button
                    type="button"
                    onClick={() => scrollBy(-1)}
                    aria-label={t("stories.previous")}
                    className="bg-background/90 absolute top-[38px] left-0 hidden -translate-y-1/2 rounded-full border p-1 shadow-md md:block"
                >
                    <ChevronLeft className="size-4" />
                </button>
            ) : null}
            {edges.end ? (
                <button
                    type="button"
                    onClick={() => scrollBy(1)}
                    aria-label={t("stories.next")}
                    className="bg-background/90 absolute top-[38px] right-0 hidden -translate-y-1/2 rounded-full border p-1 shadow-md md:block"
                >
                    <ChevronRight className="size-4" />
                </button>
            ) : null}

            {viewer ? (
                <StoryViewer rings={viewer.rings} startRing={viewer.startRing} seenIds={viewer.seen} offsetMs={offsetMs} onSeen={handleSeen} onClose={close} />
            ) : null}
        </section>
    );
}

function StoryRingButton({ ring, seen, referenceMs, onOpen }: { ring: StoryRing; seen: boolean; referenceMs: number; onOpen: () => void }) {
    const t = useI18n();
    const image = ring.imageUrl ? (getRingImageUrl(ring.imageUrl) ?? ring.imageUrl) : BRAND_MARK;
    const title = ring.title ?? "Pause Menu";

    const target = ring.targetUtc ? Date.parse(ring.targetUtc) : Number.NaN;
    const badge = Number.isNaN(target) ? null : storyBadge(target, referenceMs);
    const badgeText = badge
        ? badge.unit === "done"
            ? t("stories.badge.done")
            : t(`stories.badge.${badge.unit}`, { count: badge.value })
        : // Kesin tarih yok, yalniz yil belli: rozet "2027".
          ring.releaseYear
          ? String(ring.releaseYear)
          : null;

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label={t("stories.openRing", { title })}
            title={title}
            className="group relative shrink-0 snap-start rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E88] focus-visible:ring-offset-2"
        >
            <span className="relative block size-[68px] overflow-hidden rounded-full p-[3px] transition-transform duration-200 group-hover:scale-[1.05] group-active:scale-95">
                <span aria-hidden="true" className={cn("absolute -inset-2 rounded-full", seen ? "bg-foreground/15" : "story-ring-glow")} />
                <span className="bg-background relative block size-full rounded-full p-[2px]">
                    <img
                        src={image}
                        alt=""
                        width={58}
                        height={58}
                        draggable={false}
                        className={cn("size-full rounded-full object-cover", !ring.imageUrl && "bg-[#14101F] object-contain p-2")}
                    />
                </span>
            </span>
            {badgeText ? (
                <span className="ring-background absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-[#14101F] px-1.5 py-px text-[10px] leading-4 font-semibold whitespace-nowrap text-white ring-2">
                    {badgeText}
                </span>
            ) : null}
        </button>
    );
}
