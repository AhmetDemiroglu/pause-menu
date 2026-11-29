import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

/**
 * Gonderi videosunun cihazda hazirlanmasi: kirpma, 720p H.264 + AAC'ye cevirme, kare cikarma.
 * iOS: AVFoundation. Android: Media3 Transformer (expo-video'nun kullandigi media3 ile ayni surum).
 * Cikti yeniden paketlenir; konum ve cihaz bilgisi dosyaya tasinmaz.
 */
export interface VideoInfo {
  durationMs: number;
  /** Dondurme uygulanmis olcu. */
  width: number;
  height: number;
}

export interface CompressOptions {
  startMs: number;
  endMs: number;
  maxEdge: number;
  videoBitrate: number;
  audioBitrate: number;
  maxFps: number;
}

export interface CompressedVideo extends VideoInfo {
  uri: string;
  sizeBytes: number;
}

interface PostVideoNativeModule {
  inspect(uri: string): Promise<VideoInfo>;
  frames(uri: string, timesMs: number[], maxEdge: number): Promise<string[]>;
  compress(id: string, uri: string, options: CompressOptions): Promise<CompressedVideo>;
  cancel(id: string): void;
  addListener(event: 'onProgress', listener: (event: { id: string; progress: number }) => void): EventSubscription;
}

const native = requireOptionalNativeModule<PostVideoNativeModule>('PostVideo');

/** Eski bir yerel derlemede modul yoktur; video dugmesi o durumda cizilmez. */
export const isPostVideoAvailable = native != null;

const module = (): PostVideoNativeModule => {
  if (!native) throw new Error('PostVideo native module is missing');
  return native;
};

export const inspectVideo = (uri: string): Promise<VideoInfo> => module().inspect(uri);

/** Verilen anlardaki kareler (JPEG dosya adresleri). Okunamayan kare listeden cikar. */
export const readFrames = (uri: string, timesMs: number[], maxEdge: number): Promise<string[]> =>
  module().frames(uri, timesMs, maxEdge);

let nextId = 1;

export function compressVideo(
  uri: string,
  options: CompressOptions,
  onProgress: (ratio: number) => void,
): { promise: Promise<CompressedVideo>; cancel: () => void } {
  const id = `c${nextId++}`;
  const target = module();
  const subscription = target.addListener('onProgress', (event) => {
    if (event.id === id) onProgress(event.progress);
  });
  const promise = target.compress(id, uri, options).finally(() => subscription.remove());
  return { promise, cancel: () => target.cancel(id) };
}
