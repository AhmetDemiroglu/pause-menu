"use client";

import { useEffect, useRef, useState } from "react";
import { Scissors } from "lucide-react";

import { Button } from "@/core/components/ui/button";
import { useI18n } from "@/core/contexts/locale-context";
import { readFilmstrip } from "@/core/lib/video/video-prepare";

interface VideoTrimmerProps {
    file: File;
    previewUrl: string;
    duration: number;
    maxSeconds: number;
    onConfirm: (range: { start: number; end: number }) => void;
    onCancel: () => void;
}

const MIN_CLIP = 1;
const HANDLE = 16;
const FRAMES_PER_WINDOW = 8;
const MAX_FRAMES = 40;

const formatTime = (seconds: number) => {
    const value = Math.max(0, seconds);
    return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}.${Math.floor((value % 1) * 10)}`;
};

/**
 * Uzun videodan yayinlanacak bolumu secme (mobildeki ekranla ayni). Cerceve en uzun sureyi temsil eder ve
 * yerinde durur; altindaki kare seridi kaydirilir. Tek kaydirici kullanilsaydi 10 dakikalik videoda 30 sn'lik
 * bolum birkac piksele duserdi. Tutamaclar bolumu kisaltir.
 */
export function VideoTrimmer({ file, previewUrl, duration, maxSeconds, onConfirm, onCancel }: VideoTrimmerProps) {
    const t = useI18n();
    const videoRef = useRef<HTMLVideoElement>(null);
    const stripRef = useRef<HTMLDivElement>(null);
    const [stripWidth, setStripWidth] = useState(0);
    const [offset, setOffset] = useState(0);
    const [trimIn, setTrimIn] = useState(0);
    const [trimOut, setTrimOut] = useState(maxSeconds);
    const [frames, setFrames] = useState<string[]>([]);

    const windowWidth = Math.max(1, stripWidth - HANDLE * 2);
    const pxPerSecond = windowWidth / maxSeconds;
    const start = Math.max(0, Math.min(duration - MIN_CLIP, offset + trimIn));
    const end = Math.min(duration, offset + trimOut);
    const rangeRef = useRef({ start, end });
    rangeRef.current = { start, end };

    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) return;
        const observer = new ResizeObserver(() => setStripWidth(strip.clientWidth));
        observer.observe(strip);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const count = Math.min(MAX_FRAMES, Math.max(FRAMES_PER_WINDOW, Math.ceil((duration / maxSeconds) * FRAMES_PER_WINDOW)));
        void readFilmstrip(file, count, 96, controller.signal).then((result) => {
            if (!controller.signal.aborted) setFrames(result);
        });
        return () => controller.abort();
    }, [file, duration, maxSeconds]);

    // Onizleme yalniz secilen bolumu dondurur.
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const onTime = () => {
            const { start: from, end: to } = rangeRef.current;
            if (video.currentTime >= to || video.currentTime < from - 0.3) video.currentTime = from;
        };
        video.addEventListener("timeupdate", onTime);
        return () => video.removeEventListener("timeupdate", onTime);
    }, []);

    const seek = (seconds: number) => {
        if (videoRef.current) videoRef.current.currentTime = Math.max(0, seconds);
    };

    const moveIn = (value: number) => {
        const next = Math.min(Math.max(0, value), trimOut - MIN_CLIP);
        setTrimIn(next);
        seek(offset + next);
    };
    const moveOut = (value: number) => {
        const next = Math.max(Math.min(maxSeconds, duration - offset, value), trimIn + MIN_CLIP);
        setTrimOut(next);
        seek(offset + next - 0.1);
    };

    const dragRef = useRef<{ x: number; origin: number } | null>(null);
    const handleProps = (side: "in" | "out") => {
        const value = side === "in" ? trimIn : trimOut;
        const move = side === "in" ? moveIn : moveOut;
        return {
            role: "slider",
            tabIndex: 0,
            "aria-label": t(side === "in" ? "posts.video.trimStart" : "posts.video.trimEnd"),
            "aria-valuemin": 0,
            "aria-valuemax": Math.round(duration),
            "aria-valuenow": Math.round(side === "in" ? start : end),
            "aria-valuetext": formatTime(side === "in" ? start : end),
            onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                event.currentTarget.focus();
                dragRef.current = { x: event.clientX, origin: value };
            },
            onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
                if (dragRef.current) move(dragRef.current.origin + (event.clientX - dragRef.current.x) / pxPerSecond);
            },
            onPointerUp: () => {
                dragRef.current = null;
            },
            onPointerCancel: () => {
                dragRef.current = null;
            },
            onKeyDown: (event: React.KeyboardEvent) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                move(value + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 1 : 0.1));
            },
        };
    };

    // Fareyle tutup kaydirma; dokunmatikte seridin kendi kaydirmasi calisir.
    const panRef = useRef<{ x: number; left: number } | null>(null);

    const left = HANDLE + trimIn * pxPerSecond;
    const right = HANDLE + trimOut * pxPerSecond;
    const handleClass =
        "absolute inset-y-0 z-2 flex cursor-ew-resize touch-none items-center justify-center bg-primary outline-none focus-visible:ring-4 focus-visible:ring-primary/40";

    return (
        <div className="mt-2 rounded-xl border border-border/60 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
                <Scissors className="size-4 text-primary" />
                {t("posts.video.trimTitle")}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("posts.video.trimHint", { seconds: maxSeconds })}</p>

            <div className="mt-3 overflow-hidden rounded-lg bg-black">
                <video ref={videoRef} src={previewUrl} muted autoPlay playsInline className="mx-auto max-h-[32dvh] w-full object-contain" />
            </div>

            <div ref={stripRef} className="relative mt-3 h-13 select-none overflow-hidden rounded-lg bg-muted">
                <div
                    tabIndex={0}
                    aria-label={t("posts.video.trimTitle")}
                    // Mutlak konum: genis serit, pencerenin icerik genisligine katilip onu buyutmesin.
                    className="no-scrollbar absolute inset-0 cursor-grab overflow-x-auto overscroll-x-contain outline-none active:cursor-grabbing"
                    onScroll={(event) => {
                        const next = event.currentTarget.scrollLeft / pxPerSecond;
                        setOffset(next);
                        seek(next + trimIn);
                    }}
                    onWheel={(event) => {
                        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY;
                    }}
                    onPointerDown={(event) => {
                        if (event.pointerType !== "mouse") return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        panRef.current = { x: event.clientX, left: event.currentTarget.scrollLeft };
                    }}
                    onPointerMove={(event) => {
                        if (panRef.current) event.currentTarget.scrollLeft = panRef.current.left - (event.clientX - panRef.current.x);
                    }}
                    onPointerUp={() => {
                        panRef.current = null;
                    }}
                    onPointerCancel={() => {
                        panRef.current = null;
                    }}
                >
                    <div className="flex h-full" style={{ width: duration * pxPerSecond + HANDLE * 2, paddingInline: HANDLE }}>
                        {frames.map((frame, index) => (
                            <img key={index} src={frame} alt="" draggable={false} className="pointer-events-none h-full min-w-0 flex-1 object-cover" />
                        ))}
                    </div>
                </div>

                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 bg-background/70" style={{ width: Math.max(0, left - HANDLE) }} />
                <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 bg-background/70" style={{ left: right + HANDLE }} />
                <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 border-y-[3px] border-primary"
                    style={{ left, width: Math.max(0, right - left) }}
                />
                <div {...handleProps("in")} className={`${handleClass} rounded-l-lg`} style={{ left: left - HANDLE, width: HANDLE }}>
                    <span className="h-5 w-0.5 rounded-full bg-white/85" />
                </div>
                <div {...handleProps("out")} className={`${handleClass} rounded-r-lg`} style={{ left: right, width: HANDLE }}>
                    <span className="h-5 w-0.5 rounded-full bg-white/85" />
                </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs tabular-nums text-muted-foreground">
                    {formatTime(start)} - {formatTime(end)}
                    <span className="ml-2 font-semibold text-foreground">{t("posts.video.seconds", { count: Math.round((end - start) * 10) / 10 })}</span>
                </span>
                <span className="flex gap-2">
                    <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
                        {t("common.cancel")}
                    </Button>
                    <Button type="button" size="sm" className="rounded-full" onClick={() => onConfirm({ start, end })}>
                        {t("posts.video.trimApply")}
                    </Button>
                </span>
            </div>
        </div>
    );
}
