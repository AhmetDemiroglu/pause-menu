/**
 * Secilen videoyu yayinlanabilir hale getirir: H.264 + AAC, uzun kenar 1280, ~2,5 Mbps, basligi onde MP4.
 * Is kullanicinin tarayicisinda (WebCodecs) yapilir; sunucuda video islenmez.
 *
 * mediabunny YALNIZ video secilince indirilir. Dosya zaten uygunsa yeniden kodlanmaz ama yine de yeniden
 * paketlenir: telefon dosyalarindaki konum ve cihaz bilgisi herkese acik adrese tasinmasin.
 */
const MAX_EDGE = 1280;
const VIDEO_BITRATE = 2_500_000;
const AUDIO_BITRATE = 128_000;
/** Bu hizin ustundeki H.264 dosya kopyalanmaz, yeniden kodlanir. */
const COPY_MAX_BITRATE = 3_500_000;
const MAX_FPS = 30;

export type VideoPrepareErrorCode = "unsupported" | "browser" | "tooLarge";

export class VideoPrepareError extends Error {
    constructor(public readonly code: VideoPrepareErrorCode) {
        super(code);
        this.name = "VideoPrepareError";
    }
}

export interface PreparedVideo {
    blob: Blob;
    durationMs: number;
    width: number;
    height: number;
    poster: Blob | null;
}

export interface VideoInfo {
    duration: number;
    width: number;
    height: number;
}

const load = () => import("mediabunny");

async function open(file: Blob) {
    const mb = await load();
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    try {
        const video = await input.getPrimaryVideoTrack();
        if (!video) throw new VideoPrepareError("unsupported");
        return { mb, input, video };
    } catch (error) {
        input.dispose();
        throw error instanceof VideoPrepareError ? error : new VideoPrepareError("unsupported");
    }
}

export async function inspectVideo(file: Blob): Promise<VideoInfo> {
    const { input, video } = await open(file);
    try {
        return {
            duration: await input.computeDuration(),
            width: await video.getDisplayWidth(),
            height: await video.getDisplayHeight(),
        };
    } catch {
        throw new VideoPrepareError("unsupported");
    } finally {
        input.dispose();
    }
}

/** Kirpma seridi icin esit aralikli kareler. Cozulemeyen codec'te bos doner, serit duz cizilir. */
export async function readFilmstrip(file: Blob, count: number, height: number, signal: AbortSignal): Promise<string[]> {
    const { mb, input, video } = await open(file);
    try {
        if (!(await video.canDecode())) return [];
        const duration = await input.computeDuration();
        const sink = new mb.CanvasSink(video, { height, poolSize: 1 });
        const times = Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
        const frames: string[] = [];
        for await (const frame of sink.canvasesAtTimestamps(times)) {
            if (signal.aborted) return [];
            if (!frame) continue;
            const canvas = frame.canvas;
            const copy = document.createElement("canvas");
            copy.width = canvas.width;
            copy.height = canvas.height;
            copy.getContext("2d")?.drawImage(canvas as CanvasImageSource, 0, 0);
            frames.push(copy.toDataURL("image/jpeg", 0.6));
        }
        return frames;
    } catch {
        return [];
    } finally {
        input.dispose();
    }
}

/** 8 bit 4:2:0 disindaki H.264 profilleri (10 bit, 4:2:2, 4:4:4) telefonlarda oynamaz. */
const isPlayableAvcProfile = (codecString: string | null): boolean =>
    !codecString || !/^avc[13]\.(6e|7a|f4|2c)/i.test(codecString);

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

export interface PrepareOptions {
    start?: number;
    end?: number;
    maxBytes: number;
    signal: AbortSignal;
    onProgress: (ratio: number) => void;
}

export async function prepareVideo(file: Blob, options: PrepareOptions): Promise<PreparedVideo> {
    let bitrate = VIDEO_BITRATE;
    // Donanim kodlayicisi hedef hizi asabilir; sigmazsa bir kez daha dusuk hizla denenir.
    for (let attempt = 0; attempt < 2; attempt++) {
        const blob = await convert(file, options, bitrate, attempt > 0);
        if (blob.size <= options.maxBytes) {
            const info = await inspectVideo(blob);
            return {
                blob,
                durationMs: Math.round(info.duration * 1000),
                width: info.width,
                height: info.height,
                poster: await capturePoster(blob, info.duration).catch(() => null),
            };
        }
        bitrate = Math.round(bitrate * 0.9 * (options.maxBytes / blob.size));
    }
    throw new VideoPrepareError("tooLarge");
}

async function convert(file: Blob, options: PrepareOptions, bitrate: number, force: boolean): Promise<Blob> {
    const { mb, input, video } = await open(file);
    const { signal, onProgress, start, end, maxBytes } = options;
    const aborted = () => new DOMException("aborted", "AbortError");
    if (signal.aborted) {
        input.dispose();
        throw aborted();
    }

    try {
        const duration = await input.computeDuration();
        const clip = Math.max(0.1, Math.min(end ?? duration, duration) - (start ?? 0));
        const width = await video.getDisplayWidth();
        const height = await video.getDisplayHeight();
        const codec = await video.getCodec();
        const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
        const stats = await video.computePacketStats(120);
        const audio = await input.getPrimaryAudioTrack();
        const trimmed = (start ?? 0) > 0.01;

        const transcodeVideo =
            force ||
            trimmed ||
            codec !== "avc" ||
            scale < 1 ||
            stats.averageBitrate > COPY_MAX_BITRATE ||
            (stats.averageBitrate + AUDIO_BITRATE) * clip > maxBytes * 8 * 0.95 ||
            !isPlayableAvcProfile(await video.getCodecParameterString());

        // Sinira sigacak hiz: uzun klipte hedef hiz kendiliginden duser.
        const budget = (maxBytes * 8 * 0.92) / clip - AUDIO_BITRATE;
        const videoBitrate = Math.max(300_000, Math.min(bitrate, budget));
        const audioCopy = !audio || (!trimmed && (await audio.getCodec()) === "aac");

        if (transcodeVideo) {
            const targetWidth = even(width * scale);
            const targetHeight = even(height * scale);
            const canEncode =
                typeof VideoEncoder !== "undefined" &&
                (await mb.canEncodeVideo("avc", { width: targetWidth, height: targetHeight, quality: new mb.Quality({ bitrate: videoBitrate }) }));
            if (!canEncode || !(await video.canDecode())) throw new VideoPrepareError("browser");
        }
        if (!audioCopy && !(await mb.canEncodeAudio("aac"))) throw new VideoPrepareError("browser");

        const target = new mb.BufferTarget();
        const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
        const conversion = await mb.Conversion.init({
            input,
            output,
            tracks: "primary",
            showWarnings: false,
            // Baslik, konum, cihaz gibi etiketler tasinmaz.
            tags: {},
            ...(start !== undefined || end !== undefined ? { trim: { start: trimmed ? start : undefined, end } } : {}),
            video: transcodeVideo
                ? {
                      codec: "avc",
                      width: even(width * scale),
                      height: even(height * scale),
                      fit: "fill",
                      forceTranscode: true,
                      // Donme kareye islenir: bazi oynaticilar kapagi donmemis gosteriyor.
                      allowTransformationMetadata: false,
                      keyFrameInterval: 2,
                      quality: new mb.Quality({ bitrate: videoBitrate }),
                      ...(stats.averagePacketRate > MAX_FPS + 1 ? { frameRate: MAX_FPS } : {}),
                  }
                : {},
            audio: audioCopy ? {} : { codec: "aac", quality: new mb.Quality({ bitrate: AUDIO_BITRATE }), numberOfChannels: 2 },
        });

        const lost = conversion.discardedTracks.some((d) => d.track.isVideoTrack() || (d.track.isAudioTrack() && d.reason !== "max_track_count_reached"));
        if (!conversion.isValid || lost) throw new VideoPrepareError("unsupported");

        conversion.onProgress = (ratio) => onProgress(ratio);
        const cancel = () => void conversion.cancel();
        signal.addEventListener("abort", cancel);
        try {
            await conversion.execute();
        } finally {
            signal.removeEventListener("abort", cancel);
        }

        if (signal.aborted) throw aborted();
        if (!target.buffer) throw new VideoPrepareError("unsupported");
        return new Blob([target.buffer], { type: "video/mp4" });
    } catch (error) {
        if (signal.aborted) throw aborted();
        if (error instanceof VideoPrepareError) throw error;
        throw new VideoPrepareError("unsupported");
    } finally {
        input.dispose();
    }
}

/** Kapak: ciktinin basindan bir kare. Cikti her tarayicida oynayan H.264 oldugu icin <video> yeter. */
async function capturePoster(blob: Blob, duration: number): Promise<Blob | null> {
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    try {
        await new Promise<void>((resolve, reject) => {
            video.onloadeddata = () => resolve();
            video.onerror = () => reject(new Error("poster"));
            video.src = url;
        });
        await new Promise<void>((resolve, reject) => {
            video.onseeked = () => resolve();
            video.onerror = () => reject(new Error("poster"));
            video.currentTime = Math.min(1, duration * 0.1);
        });
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d")?.drawImage(video, 0, 0);
        return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    } finally {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}
