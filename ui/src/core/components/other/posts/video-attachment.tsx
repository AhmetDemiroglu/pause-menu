"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

import { uploadPostImage } from "@/api/post/post.api";
import { cancelVideoUpload, completeVideoUpload, createVideoUpload, getVideoConfig, putVideoFile } from "@/api/post/video.api";
import { VideoTrimmer } from "@/core/components/other/posts/video-trimmer";
import { useI18n } from "@/core/contexts/locale-context";
import { useAuth } from "@/core/hooks/use-auth";
import { inspectVideo, prepareVideo, VideoPrepareError } from "@/core/lib/video/video-prepare";

export const VIDEO_CONFIG_KEY = ["video-config"] as const;

/** Kirpma toleransi: 30,04 sn'lik dosya icin kirpma ekrani acilmasin. */
const TRIM_TOLERANCE = 0.25;

type Draft =
    | { phase: "trim"; file: File; previewUrl: string; duration: number }
    | { phase: "preparing" | "uploading" | "finishing"; previewUrl: string; progress: number }
    | { phase: "ready"; previewUrl: string; videoId: number };

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

export function useVideoAttachment() {
    const t = useI18n();
    const { isAuthenticated } = useAuth();
    const [draft, setDraft] = useState<Draft | null>(null);
    const controllerRef = useRef<AbortController | null>(null);
    const uploadIdRef = useRef<number | null>(null);
    const previewRef = useRef<string | null>(null);

    const { data: config, refetch: refetchConfig } = useQuery({
        queryKey: VIDEO_CONFIG_KEY,
        queryFn: getVideoConfig,
        enabled: isAuthenticated,
        staleTime: 5 * 60_000,
    });

    const setPreview = (url: string | null) => {
        if (previewRef.current && previewRef.current !== url) URL.revokeObjectURL(previewRef.current);
        previewRef.current = url;
    };

    /** Yuklenmis ama paylasilmamis dosya sunucuda birakilmaz; gunluk haktan da dusmez. */
    const reset = useCallback((keepUpload = false) => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        if (!keepUpload && uploadIdRef.current !== null) void cancelVideoUpload(uploadIdRef.current).catch(() => undefined);
        uploadIdRef.current = null;
        setPreview(null);
        setDraft(null);
    }, []);

    // Pencere paylasmadan kapandi.
    useEffect(
        () => () => {
            controllerRef.current?.abort();
            if (uploadIdRef.current !== null) void cancelVideoUpload(uploadIdRef.current).catch(() => undefined);
            if (previewRef.current) URL.revokeObjectURL(previewRef.current);
        },
        [],
    );

    const fail = useCallback(
        (error: unknown) => {
            if (isAbort(error)) return;
            let description: string | undefined;
            if (error instanceof VideoPrepareError) {
                description = t(`posts.video.error.${error.code}`);
            } else {
                const data = (error as AxiosError<{ message?: string } | string>).response?.data;
                description = typeof data === "string" ? data : data?.message;
            }
            toast.error(t("posts.video.uploadError"), { description });
            reset();
        },
        [reset, t],
    );

    const run = useCallback(
        async (file: File, previewUrl: string, range: { start?: number; end?: number }, maxBytes: number) => {
            const controller = new AbortController();
            controllerRef.current = controller;
            const { signal } = controller;
            const report = (phase: "preparing" | "uploading") => (progress: number) => {
                if (!signal.aborted) setDraft({ phase, previewUrl, progress });
            };

            try {
                report("preparing")(0);
                const prepared = await prepareVideo(file, { ...range, maxBytes, signal, onProgress: report("preparing") });

                const ticket = await createVideoUpload({ sizeBytes: prepared.blob.size, durationMs: prepared.durationMs });
                if (signal.aborted) {
                    void cancelVideoUpload(ticket.id).catch(() => undefined);
                    return;
                }
                uploadIdRef.current = ticket.id;

                // Onizleme artik gercekten yayinlanacak dosya (kirpilmis, sikistirilmis).
                const readyUrl = URL.createObjectURL(prepared.blob);
                setPreview(readyUrl);
                const uploading = (progress: number) => {
                    if (!signal.aborted) setDraft({ phase: "uploading", previewUrl: readyUrl, progress });
                };
                uploading(0);

                const poster = prepared.poster
                    ? uploadPostImage(new File([prepared.poster], "poster.jpg", { type: "image/jpeg" })).then((r) => r.url)
                    : Promise.resolve(null);
                await putVideoFile(ticket, prepared.blob, signal, uploading);
                if (!signal.aborted) setDraft({ phase: "finishing", previewUrl: readyUrl, progress: 1 });

                // Kapak yuklenemese de video paylasilabilir.
                const posterUrl = await poster.catch(() => null);
                const ready = await completeVideoUpload(ticket.id, posterUrl);
                if (signal.aborted) return;
                setDraft({ phase: "ready", previewUrl: readyUrl, videoId: ready.id });
            } catch (error) {
                if (!signal.aborted) fail(error);
            }
        },
        [fail],
    );

    const pick = useCallback(
        async (file: File) => {
            reset();
            const { data: fresh } = await refetchConfig();
            const limits = fresh ?? config;
            if (!limits?.videoEnabled) {
                toast.error(t("posts.video.disabled"));
                return;
            }
            if (limits.remainingToday !== null && limits.remainingToday <= 0) {
                toast.error(t("posts.video.dailyLimit", { count: limits.dailyLimit }));
                return;
            }

            const previewUrl = URL.createObjectURL(file);
            setPreview(previewUrl);
            setDraft({ phase: "preparing", previewUrl, progress: 0 });
            try {
                const info = await inspectVideo(file);
                if (info.duration > limits.maxSeconds + TRIM_TOLERANCE) {
                    setDraft({ phase: "trim", file, previewUrl, duration: info.duration });
                    return;
                }
            } catch (error) {
                fail(error);
                return;
            }
            void run(file, previewUrl, {}, limits.maxBytes);
        },
        [config, fail, refetchConfig, reset, run, t],
    );

    const confirmTrim = useCallback(
        (range: { start: number; end: number }) => {
            if (draft?.phase !== "trim" || !config) return;
            void run(draft.file, draft.previewUrl, range, config.maxBytes);
        },
        [config, draft, run],
    );

    return {
        draft,
        config,
        enabled: !!config?.videoEnabled,
        videoId: draft?.phase === "ready" ? draft.videoId : null,
        busy: draft !== null && draft.phase !== "ready",
        pick,
        confirmTrim,
        remove: () => reset(),
        /** Gonderi olustu: dosya artik gonderinin. */
        consume: () => {
            reset(true);
            void refetchConfig();
        },
    };
}

interface VideoAttachmentCardProps {
    attachment: ReturnType<typeof useVideoAttachment>;
}

export function VideoAttachmentCard({ attachment }: VideoAttachmentCardProps) {
    const t = useI18n();
    const { draft, config, confirmTrim, remove } = attachment;
    if (!draft || !config) return null;

    if (draft.phase === "trim") {
        return (
            <VideoTrimmer
                file={draft.file}
                previewUrl={draft.previewUrl}
                duration={draft.duration}
                maxSeconds={config.maxSeconds}
                onConfirm={confirmTrim}
                onCancel={remove}
            />
        );
    }

    const ready = draft.phase === "ready";
    const progress = ready ? 1 : draft.progress;
    const percent = Math.round(progress * 100);
    const label = ready
        ? t("posts.video.ready")
        : draft.phase === "preparing"
          ? t("posts.video.preparing", { percent })
          : draft.phase === "uploading"
            ? t("posts.video.uploading", { percent })
            : t("posts.video.finishing");

    return (
        <div className="relative mt-2 w-fit max-w-full overflow-hidden rounded-xl border border-border/60 bg-black">
            <video src={draft.previewUrl} muted loop autoPlay playsInline className="max-h-[36dvh] max-w-full" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-3 pb-2.5 pt-8" role="status" aria-live="polite">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    {ready ? <Check className="size-3.5 text-emerald-400" /> : null}
                    {label}
                </span>
                <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/25">
                    <span
                        className={`block h-full origin-left rounded-full transition-transform duration-200 ${ready ? "bg-emerald-400" : "bg-primary"}`}
                        style={{ transform: `scaleX(${progress})` }}
                    />
                </span>
            </div>
            <button
                type="button"
                onClick={remove}
                aria-label={t("posts.video.remove")}
                className="absolute right-2 top-2 flex size-7 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/80"
            >
                <X className="size-4" />
            </button>
        </div>
    );
}
