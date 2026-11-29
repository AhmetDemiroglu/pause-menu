"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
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
const FRAME_COUNT = 10;

const formatTime = (seconds: number) => {
    const value = Math.max(0, seconds);
    return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}.${Math.floor((value % 1) * 10)}`;
};

/** Uzun videodan yayinlanacak bolumu secme: kare seridi uzerinde iki tutamac, aradaki bolum donerek oynar. */
export function VideoTrimmer({ file, previewUrl, duration, maxSeconds, onConfirm, onCancel }: VideoTrimmerProps) {
    const t = useI18n();
    const videoRef = useRef<HTMLVideoElement>(null);
    const [range, setRange] = useState<[number, number]>([0, Math.min(maxSeconds, duration)]);
    const [frames, setFrames] = useState<string[]>([]);
    const rangeRef = useRef(range);
    rangeRef.current = range;

    useEffect(() => {
        const controller = new AbortController();
        void readFilmstrip(file, FRAME_COUNT, 96, controller.signal).then((result) => {
            if (!controller.signal.aborted) setFrames(result);
        });
        return () => controller.abort();
    }, [file]);

    // Onizleme yalniz secilen bolumu dondurur.
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const onTime = () => {
            const [start, end] = rangeRef.current;
            if (video.currentTime >= end || video.currentTime < start - 0.3) video.currentTime = start;
        };
        video.addEventListener("timeupdate", onTime);
        return () => video.removeEventListener("timeupdate", onTime);
    }, []);

    const handleChange = (next: number[]) => {
        let [start, end] = next;
        const movedStart = start !== range[0];
        // Bolum sinirdan uzunsa diger tutamac da kayar: kullanici pencereyi boylece butun videoda gezdirir.
        if (end - start > maxSeconds) {
            if (movedStart) end = start + maxSeconds;
            else start = end - maxSeconds;
        }
        if (end - start < MIN_CLIP) {
            if (movedStart) start = Math.max(0, end - MIN_CLIP);
            else end = Math.min(duration, start + MIN_CLIP);
        }
        setRange([start, end]);
        if (videoRef.current) videoRef.current.currentTime = movedStart ? start : Math.max(start, end - 0.1);
    };

    const step = useMemo(() => Math.min(0.1, duration / 100), [duration]);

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

            <SliderPrimitive.Root
                value={range}
                min={0}
                max={duration}
                step={step}
                onValueChange={handleChange}
                aria-label={t("posts.video.trimTitle")}
                className="relative mt-3 flex h-14 w-full touch-none select-none items-center"
            >
                <SliderPrimitive.Track className="relative flex h-12 w-full overflow-hidden rounded-lg bg-muted">
                    {frames.map((frame, index) => (
                        <img key={index} src={frame} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover opacity-40" />
                    ))}
                    <SliderPrimitive.Range className="absolute h-full border-y-[3px] border-primary bg-primary/20" />
                </SliderPrimitive.Track>
                {["start", "end"].map((name) => (
                    <SliderPrimitive.Thumb
                        key={name}
                        aria-label={t(name === "start" ? "posts.video.trimStart" : "posts.video.trimEnd")}
                        className="flex h-14 w-4 cursor-ew-resize items-center justify-center rounded-md bg-primary shadow-md outline-none transition-shadow focus-visible:ring-4 focus-visible:ring-primary/40"
                    >
                        <span className="h-5 w-0.5 rounded-full bg-white/80" />
                    </SliderPrimitive.Thumb>
                ))}
            </SliderPrimitive.Root>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs tabular-nums text-muted-foreground">
                    {formatTime(range[0])} - {formatTime(range[1])}
                    <span className="ml-2 font-semibold text-foreground">{t("posts.video.seconds", { count: Math.round((range[1] - range[0]) * 10) / 10 })}</span>
                </span>
                <span className="flex gap-2">
                    <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
                        {t("common.cancel")}
                    </Button>
                    <Button type="button" size="sm" className="rounded-full" onClick={() => onConfirm({ start: range[0], end: range[1] })}>
                        {t("posts.video.trimApply")}
                    </Button>
                </span>
            </div>
        </div>
    );
}
