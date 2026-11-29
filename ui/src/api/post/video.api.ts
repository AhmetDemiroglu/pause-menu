import { axiosInstance } from "@core/lib/axios";
import type { PostVideo } from "@/models/post/post.model";

export interface VideoConfig {
    videoEnabled: boolean;
    maxSeconds: number;
    maxBytes: number;
    dailyLimit: number;
    /** Girissiz istekte null. */
    remainingToday: number | null;
}

export interface VideoUploadTicket {
    id: number;
    uploadUrl: string;
    /** PUT ile aynen gonderilir (imzaya girer). */
    headers: Record<string, string>;
    expiresAt: string;
}

export interface ReadyVideo extends PostVideo {
    id: number;
}

export const getVideoConfig = (): Promise<VideoConfig> =>
    axiosInstance.get<VideoConfig>("/media/video-config").then((r) => r.data);

export const createVideoUpload = (dto: { sizeBytes: number; durationMs: number }): Promise<VideoUploadTicket> =>
    axiosInstance.post<VideoUploadTicket>("/posts/videos", dto).then((r) => r.data);

/** Sunucu dosyanin basligini depodan okur; genel 15 sn zaman asimi yetmeyebilir. */
export const completeVideoUpload = (id: number, posterUrl: string | null): Promise<ReadyVideo> =>
    axiosInstance.post<ReadyVideo>(`/posts/videos/${id}/complete`, { posterUrl }, { timeout: 60_000 }).then((r) => r.data);

export const cancelVideoUpload = (id: number): Promise<void> =>
    axiosInstance.delete(`/posts/videos/${id}`).then(() => undefined);

/** Dosya API'den gecmez: imzali adrese dogrudan depoya yazilir. fetch yukleme ilerlemesi vermez, bu yuzden XHR. */
export const putVideoFile = (
    ticket: VideoUploadTicket,
    file: Blob,
    signal: AbortSignal,
    onProgress: (ratio: number) => void,
): Promise<void> =>
    new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const abort = () => xhr.abort();
        const done = (fn: () => void) => {
            signal.removeEventListener("abort", abort);
            fn();
        };

        xhr.open("PUT", ticket.uploadUrl);
        Object.entries(ticket.headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) onProgress(event.loaded / event.total);
        };
        xhr.onload = () =>
            done(() => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`))));
        xhr.onerror = () => done(() => reject(new Error("upload network")));
        xhr.onabort = () => done(() => reject(new DOMException("aborted", "AbortError")));

        if (signal.aborted) {
            reject(new DOMException("aborted", "AbortError"));
            return;
        }
        signal.addEventListener("abort", abort);
        xhr.send(file);
    });
