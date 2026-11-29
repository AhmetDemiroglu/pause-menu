"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Maximize, Minimize, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";

import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import { pauseByUser, playByUser, registerVideo } from "@/core/lib/video/video-playback";
import { isSoundOn, reportSoundBlocked, setSound, useSoundOn } from "@/core/lib/video/video-sound";
import type { PostVideo } from "@/models/post/post.model";

/** Akista en dik 4:5, en genis 1.91:1 (Instagram ile ayni). Tasan kisim kirpilir, tam ekranda butunu gorunur. */
const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;
const HINT_MS = 3000;

/** Ayni video baska yerde (detay sayfasi, akisa donus) kaldigi yerden surer. */
const lastPosition = new Map<string, number>();

const formatTime = (seconds: number): string => {
    const total = Math.max(0, Math.round(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

interface FullscreenVideo extends HTMLVideoElement {
    /** iPhone Safari yalniz <video> ogesini tam ekran yapabilir. */
    webkitEnterFullscreen?: () => void;
}

interface PostVideoPlayerProps {
    video: PostVideo;
    className?: string;
}

/**
 * Gonderi videosu. Ne zaman oynayacagina video-playback, sesine video-sound karar verir; bu bilesen yalniz
 * cizer ve dokunuslari iletir.
 */
export function PostVideoPlayer({ video, className }: PostVideoPlayerProps) {
    const t = useI18n();
    const soundOn = useSoundOn();

    const rootRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const barRef = useRef<HTMLSpanElement>(null);
    const wantsPlay = useRef(false);

    const [playing, setPlaying] = useState(false);
    const [started, setStarted] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [failed, setFailed] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [remaining, setRemaining] = useState(video.durationMs / 1000);
    const [showTime, setShowTime] = useState(true);
    const [pulse, setPulse] = useState<"play" | "pause" | null>(null);
    const [scrubbing, setScrubbing] = useState(false);

    const total = video.durationMs / 1000;
    const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, video.width / Math.max(1, video.height)));

    const start = useCallback(() => {
        const element = videoRef.current;
        if (!element) return;
        wantsPlay.current = true;
        element.muted = !isSoundOn();
        element.play().catch((error: DOMException) => {
            if (!wantsPlay.current || error.name === "AbortError") return;
            if (error.name === "NotAllowedError" && !element.muted) {
                // Tarayici dokunussuz sesli oynatmaya izin vermiyor: sessiz basla, tercih degismez.
                reportSoundBlocked();
                element.muted = true;
                element.play().catch(() => undefined);
            }
        });
    }, []);

    const stop = useCallback(() => {
        wantsPlay.current = false;
        videoRef.current?.pause();
    }, []);

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        return registerVideo({
            element: root,
            play: start,
            pause: stop,
            isFullscreen: () => document.fullscreenElement === root,
        });
    }, [start, stop]);

    // Ses tercihi degisince (bu ya da baska bir videoda) aninda uygulanir.
    useEffect(() => {
        const element = videoRef.current;
        if (!element) return;
        element.muted = !soundOn;
        if (soundOn && wantsPlay.current && element.paused) element.play().catch(() => undefined);
    }, [soundOn]);

    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
        document.addEventListener("fullscreenchange", onChange);
        return () => document.removeEventListener("fullscreenchange", onChange);
    }, []);

    // Ilerleme cizgisi kare kare, React cizimi olmadan. timeupdate saniyede 4 kez geldigi icin cizgi atlardi.
    useEffect(() => {
        if (!playing) return;
        let frame = 0;
        let shown = -1;
        const tick = () => {
            const element = videoRef.current;
            if (element) {
                const length = element.duration || total;
                if (barRef.current) barRef.current.style.transform = `scaleX(${length ? element.currentTime / length : 0})`;
                const left = Math.max(0, Math.round(length - element.currentTime));
                if (left !== shown) {
                    shown = left;
                    setRemaining(left);
                }
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [playing, total]);

    // Sure etiketi oynarken birkac saniye sonra cekilir; durunca geri gelir.
    useEffect(() => {
        setShowTime(true);
        if (!playing) return;
        const timer = setTimeout(() => setShowTime(false), HINT_MS);
        return () => clearTimeout(timer);
    }, [playing]);

    useEffect(() => {
        if (!pulse) return;
        const timer = setTimeout(() => setPulse(null), 450);
        return () => clearTimeout(timer);
    }, [pulse]);

    const toggle = () => {
        const root = rootRef.current;
        const element = videoRef.current;
        if (!root || !element) return;
        if (failed) {
            setFailed(false);
            element.load();
            playByUser(root);
        } else if (element.paused) {
            setPulse("play");
            playByUser(root);
        } else {
            setPulse("pause");
            pauseByUser(root);
        }
    };

    const seekTo = (seconds: number) => {
        const element = videoRef.current;
        if (!element) return;
        const length = element.duration || total;
        element.currentTime = Math.min(Math.max(0, seconds), Math.max(0, length - 0.05));
        if (barRef.current) barRef.current.style.transform = `scaleX(${length ? element.currentTime / length : 0})`;
        setRemaining(length - element.currentTime);
    };

    const toggleFullscreen = () => {
        const root = rootRef.current;
        const element = videoRef.current as FullscreenVideo | null;
        if (!root || !element) return;
        if (document.fullscreenElement) void document.exitFullscreen();
        else if (root.requestFullscreen) void root.requestFullscreen().catch(() => element.webkitEnterFullscreen?.());
        else element.webkitEnterFullscreen?.();
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const element = videoRef.current;
        const handled: Record<string, () => void> = {
            k: toggle,
            m: () => setSound(!soundOn),
            f: toggleFullscreen,
            ArrowLeft: () => element && seekTo(element.currentTime - 5),
            ArrowRight: () => element && seekTo(element.currentTime + 5),
        };
        const action = handled[event.key.length === 1 ? event.key.toLowerCase() : event.key];
        if (!action) return;
        event.preventDefault();
        event.stopPropagation();
        action();
    };

    const scrub = (event: React.PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        seekTo(((event.clientX - rect.left) / rect.width) * (videoRef.current?.duration || total));
    };

    const roundButton =
        "pointer-events-auto flex size-8 cursor-pointer items-center justify-center rounded-full bg-black/50 text-white ring-1 ring-white/15 backdrop-blur-md transition-[background-color,transform] duration-200 hover:bg-black/70 active:scale-90 outline-none focus-visible:ring-2 focus-visible:ring-white";

    return (
        <div
            ref={rootRef}
            onKeyDown={onKeyDown}
            // Karta tiklayinca detaya gidilir; oynaticiya dokunmak karta ulasmaz. Kartin "button icinde mi"
            // denetimi yetmiyor: ses simgesi tiklama surerken degistigi icin hedef DOM'dan kopuyor.
            onClick={(event) => event.stopPropagation()}
            className={cn(
                "group/video relative isolate mt-3 overflow-hidden rounded-xl border border-border/50 bg-black",
                fullscreen && "flex items-center justify-center rounded-none border-0",
                className,
            )}
            // Yukseklik tavani: her ekranda ust cubugun altina TAM sigar ki "tam girince basla" kurali islesin.
            style={fullscreen ? undefined : { aspectRatio: ratio, width: `min(100%, calc(min(64dvh, 34rem) * ${ratio}))` }}
        >
            <video
                ref={videoRef}
                src={video.url}
                playsInline
                loop
                muted
                preload="none"
                disablePictureInPicture
                className={cn("absolute inset-0 size-full", fullscreen ? "object-contain" : "object-cover")}
                onPlay={() => setPlaying(true)}
                onPause={() => {
                    setPlaying(false);
                    if (videoRef.current) lastPosition.set(video.url, videoRef.current.currentTime);
                }}
                onPlaying={() => {
                    setStarted(true);
                    setWaiting(false);
                }}
                onWaiting={() => setWaiting(true)}
                onCanPlay={() => setWaiting(false)}
                onLoadedMetadata={() => {
                    const at = lastPosition.get(video.url);
                    if (at && videoRef.current && at < (videoRef.current.duration || total) - 0.5) videoRef.current.currentTime = at;
                }}
                onError={() => {
                    if (!videoRef.current?.error) return;
                    setFailed(true);
                    setWaiting(false);
                    setPlaying(false);
                }}
            />

            {/* Kapak ilk kare cizilene kadar durur; poster ozniteligi kare degisiminde siyah ciziyordu. */}
            {video.posterUrl ? (
                <img
                    src={video.posterUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className={cn(
                        "pointer-events-none absolute inset-0 size-full transition-opacity duration-300",
                        fullscreen ? "object-contain" : "object-cover",
                        started && "opacity-0",
                    )}
                />
            ) : null}

            <button
                type="button"
                onClick={toggle}
                aria-label={t(failed ? "posts.video.retry" : playing ? "posts.video.pause" : "posts.video.play")}
                className="absolute inset-0 z-1 flex cursor-pointer items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
            >
                {failed ? (
                    <span className="flex flex-col items-center gap-2 rounded-2xl bg-black/60 px-4 py-3 text-xs font-medium text-white backdrop-blur-md">
                        <RotateCcw className="size-5" />
                        {t("posts.video.loadError")}
                    </span>
                ) : pulse ? (
                    <span key={pulse} className="post-video-pulse flex size-16 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md">
                        {pulse === "play" ? <Play className="size-7 translate-x-0.5 fill-current" /> : <Pause className="size-7 fill-current" />}
                    </span>
                ) : waiting && playing ? (
                    <Loader2 className="size-9 animate-spin text-white/90 drop-shadow" />
                ) : !playing ? (
                    <span className="flex size-16 items-center justify-center rounded-full bg-black/50 text-white ring-1 ring-white/20 backdrop-blur-md transition-transform duration-200 group-hover/video:scale-105">
                        <Play className="size-7 translate-x-0.5 fill-current" />
                    </span>
                ) : null}
            </button>

            {/* Alt kisim: sure solda, ses (Instagram'daki yerinde) sag kosede, altinda ilerleme cizgisi. */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-2">
                <div
                    aria-hidden
                    className={cn(
                        "absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent transition-opacity duration-300 group-hover/video:opacity-100",
                        playing && !scrubbing ? "opacity-0" : "opacity-100",
                    )}
                />
                <div className="relative flex items-end justify-between px-3 pb-3">
                    <span
                        className={cn(
                            "rounded-full bg-black/50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white ring-1 ring-white/15 backdrop-blur-md transition-opacity duration-300 group-hover/video:opacity-100",
                            showTime || scrubbing ? "opacity-100" : "opacity-0",
                        )}
                    >
                        {formatTime(remaining)}
                    </span>
                    <span className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={toggleFullscreen}
                            aria-label={t(fullscreen ? "posts.video.exitFullscreen" : "posts.video.fullscreen")}
                            className={cn(roundButton, "opacity-0 transition-opacity focus-visible:opacity-100 group-hover/video:opacity-100 [@media(hover:none)]:opacity-100")}
                        >
                            {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
                        </button>
                        <button
                            type="button"
                            data-sound-toggle
                            // Ses engelliyse (tercih acik, tarayici reddetti) soundOn false'tur: dokunus sesi acar.
                            onClick={() => setSound(!soundOn)}
                            aria-pressed={soundOn}
                            aria-label={t(soundOn ? "posts.video.mute" : "posts.video.unmute")}
                            className={roundButton}
                        >
                            {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                        </button>
                    </span>
                </div>
                <div
                    role="slider"
                    tabIndex={0}
                    aria-label={t("posts.video.seek")}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(total)}
                    aria-valuenow={Math.round(total - remaining)}
                    onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setScrubbing(true);
                        scrub(event);
                    }}
                    onPointerMove={(event) => {
                        if (scrubbing) scrub(event);
                    }}
                    onPointerUp={() => setScrubbing(false)}
                    onPointerCancel={() => setScrubbing(false)}
                    className="group/seek pointer-events-auto relative -mt-2 flex h-3 cursor-pointer touch-none items-end outline-none"
                >
                    <span
                        className={cn(
                            "block h-[3px] w-full bg-white/30 transition-[height] duration-150 group-hover/seek:h-1.5 group-focus-visible/seek:h-1.5",
                            scrubbing && "h-1.5",
                        )}
                    >
                        <span ref={barRef} className="block h-full origin-left bg-primary" style={{ transform: "scaleX(0)" }} />
                    </span>
                </div>
            </div>
        </div>
    );
}
