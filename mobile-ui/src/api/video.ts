import * as FileSystem from 'expo-file-system/legacy';

import { axiosInstance } from './client';
import type { PostVideo } from '../models/post';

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
  axiosInstance.get<VideoConfig>('/media/video-config').then((r) => r.data);

export const createVideoUpload = (dto: { sizeBytes: number; durationMs: number }): Promise<VideoUploadTicket> =>
  axiosInstance.post<VideoUploadTicket>('/posts/videos', dto).then((r) => r.data);

/** Sunucu dosyanin basligini depodan okur; genel 15 sn zaman asimi yetmeyebilir. */
export const completeVideoUpload = (id: number, posterUrl: string | null): Promise<ReadyVideo> =>
  axiosInstance
    .post<ReadyVideo>(`/posts/videos/${id}/complete`, { posterUrl }, { timeout: 60_000 })
    .then((r) => r.data);

export const cancelVideoUpload = (id: number): Promise<void> =>
  axiosInstance.delete(`/posts/videos/${id}`).then(() => undefined);

/** Dosya API'den gecmez: imzali adrese dogrudan depoya yazilir. */
export function putVideoFile(
  ticket: VideoUploadTicket,
  fileUri: string,
  onProgress: (ratio: number) => void,
): { promise: Promise<void>; cancel: () => void } {
  const task = FileSystem.createUploadTask(
    ticket.uploadUrl,
    fileUri,
    {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: ticket.headers,
    },
    ({ totalBytesSent, totalBytesExpectedToSend }) => {
      if (totalBytesExpectedToSend > 0) onProgress(Math.min(1, totalBytesSent / totalBytesExpectedToSend));
    },
  );
  const promise = task.uploadAsync().then((result) => {
    if (!result || result.status < 200 || result.status >= 300) throw new Error(`upload ${result?.status ?? 'cancelled'}`);
  });
  return { promise, cancel: () => void task.cancelAsync().catch(() => undefined) };
}

export const deleteLocalFile = (uri: string): void => {
  void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
};
