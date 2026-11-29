import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import type { AxiosError } from 'axios';

import { compressVideo, inspectVideo, isPostVideoAvailable, readFrames } from '@/modules/post-video';
import { uploadPostImage } from '@/src/api/post';
import {
  cancelVideoUpload,
  completeVideoUpload,
  createVideoUpload,
  deleteLocalFile,
  getVideoConfig,
  putVideoFile,
} from '@/src/api/video';
import { useToast } from '@/src/components/common/Toast';
import { VideoTrimModal } from '@/src/components/posts/VideoTrimModal';
import { BorderRadius, FontSize, Spacing } from '@/src/constants/theme';
import { useAuth } from '@/src/hooks/use-auth';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import * as haptics from '@/src/utils/haptics';
import { suspendPlayback } from '@/src/utils/video-playback';

const MAX_EDGE = 1280;
const VIDEO_BITRATE = 2_500_000;
const AUDIO_BITRATE = 128_000;
const MAX_FPS = 30;
/** 30,2 sn'lik dosya icin kirpma ekrani acilmasin. */
const TRIM_TOLERANCE_MS = 250;

type Draft =
  | { phase: 'trim'; uri: string; durationMs: number; ratio: number }
  // Hazirlanirken yalniz kare gosterilir: orijinali oynatmak cozucuyu sikistirmayla paylasirdi.
  | { phase: 'preparing'; thumb: string | null; ratio: number; progress: number }
  | { phase: 'uploading' | 'finishing'; uri: string; ratio: number; progress: number }
  | { phase: 'ready'; uri: string; ratio: number; videoId: number };

/** Bir denemenin iptali: sikistirma, yukleme ve sunucudaki rezerv birlikte birakilir. */
interface Job {
  cancelled: boolean;
  stop: (() => void) | null;
  uploadId: number | null;
  file: string | null;
  thumb: string | null;
}

export function useVideoAttachment() {
  const { messages } = useLocale();
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const jobRef = useRef<Job | null>(null);
  const t = messages.posts.video;

  const { data: config, refetch } = useQuery({
    queryKey: ['video-config'],
    queryFn: getVideoConfig,
    enabled: isAuthenticated && isPostVideoAvailable,
    staleTime: 5 * 60_000,
  });

  /** Yuklenmis ama paylasilmamis dosya sunucuda birakilmaz; gunluk haktan da dusmez. */
  const discard = useCallback((keepUpload: boolean) => {
    const job = jobRef.current;
    jobRef.current = null;
    if (!job) return;
    job.cancelled = true;
    job.stop?.();
    if (!keepUpload && job.uploadId !== null) void cancelVideoUpload(job.uploadId).catch(() => undefined);
    if (job.file) deleteLocalFile(job.file);
    if (job.thumb) deleteLocalFile(job.thumb);
  }, []);

  useEffect(() => () => discard(false), [discard]);

  const remove = useCallback(() => {
    discard(false);
    setDraft(null);
  }, [discard]);

  const fail = useCallback(
    (error: unknown) => {
      const data = (error as AxiosError<{ message?: string } | string>)?.response?.data;
      const message = typeof data === 'string' ? data : data?.message;
      haptics.error();
      showToast('error', t.uploadError, message ?? t.prepareError);
      discard(false);
      setDraft(null);
    },
    [discard, showToast, t],
  );

  const run = useCallback(
    async (uri: string, range: { startMs: number; endMs: number }, ratio: number, maxBytes: number) => {
      discard(false);
      const job: Job = { cancelled: false, stop: null, uploadId: null, file: null, thumb: null };
      jobRef.current = job;
      setDraft({ phase: 'preparing', thumb: null, ratio, progress: 0 });
      const clipSeconds = Math.max(0.1, (range.endMs - range.startMs) / 1000);

      try {
        const [thumb = null] = await readFrames(uri, [range.startMs + 100], 480).catch(() => [] as string[]);
        job.thumb = thumb;
        if (job.cancelled) {
          if (thumb) deleteLocalFile(thumb);
          return;
        }

        // Donanim kodlayicisi hedef hizi asabilir; sigmazsa bir kez daha dusuk hizla denenir.
        let bitrate = Math.min(VIDEO_BITRATE, (maxBytes * 8 * 0.92) / clipSeconds - AUDIO_BITRATE);
        let output = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          setDraft({ phase: 'preparing', thumb, ratio, progress: 0 });
          const { promise, cancel } = compressVideo(
            uri,
            {
              startMs: range.startMs,
              endMs: range.endMs,
              maxEdge: MAX_EDGE,
              videoBitrate: Math.max(300_000, Math.round(bitrate)),
              audioBitrate: AUDIO_BITRATE,
              maxFps: MAX_FPS,
            },
            (progress) => {
              if (!job.cancelled) setDraft({ phase: 'preparing', thumb, ratio, progress });
            },
          );
          job.stop = cancel;
          output = await promise;
          job.stop = null;
          if (job.cancelled) {
            deleteLocalFile(output.uri);
            return;
          }
          job.file = output.uri;
          if (output.sizeBytes <= maxBytes) break;
          bitrate = bitrate * 0.9 * (maxBytes / output.sizeBytes);
          deleteLocalFile(output.uri);
          job.file = null;
          output = null;
        }
        if (!output) {
          showToast('error', t.uploadError, t.tooLarge);
          discard(false);
          setDraft(null);
          return;
        }

        const ready = output;
        const readyRatio = ready.width / Math.max(1, ready.height);
        setDraft({ phase: 'uploading', uri: ready.uri, ratio: readyRatio, progress: 0 });

        // Kapak yuklenemese de video paylasilabilir.
        const poster = readFrames(ready.uri, [Math.min(1000, ready.durationMs * 0.1)], MAX_EDGE)
          .then(async ([frame]) => {
            if (!frame) return null;
            const uploaded = await uploadPostImage(frame);
            deleteLocalFile(frame);
            return uploaded.url;
          })
          .catch(() => null);

        const ticket = await createVideoUpload({ sizeBytes: ready.sizeBytes, durationMs: Math.round(ready.durationMs) });
        if (job.cancelled) {
          void cancelVideoUpload(ticket.id).catch(() => undefined);
          return;
        }
        job.uploadId = ticket.id;

        const upload = putVideoFile(ticket, ready.uri, (progress) => {
          if (!job.cancelled) setDraft({ phase: 'uploading', uri: ready.uri, ratio: readyRatio, progress });
        });
        job.stop = upload.cancel;
        await upload.promise;
        job.stop = null;
        if (job.cancelled) return;

        setDraft({ phase: 'finishing', uri: ready.uri, ratio: readyRatio, progress: 1 });
        const done = await completeVideoUpload(ticket.id, await poster);
        if (job.cancelled) return;
        haptics.success();
        setDraft({ phase: 'ready', uri: ready.uri, ratio: readyRatio, videoId: done.id });
      } catch (error) {
        if (!job.cancelled) fail(error);
      }
    },
    [discard, fail, showToast, t],
  );

  const pick = useCallback(async () => {
    const { data: fresh } = await refetch();
    const limits = fresh ?? config;
    if (!limits?.videoEnabled) {
      showToast('error', t.disabled);
      return;
    }
    if (limits.remainingToday !== null && limits.remainingToday <= 0) {
      showToast('error', t.dailyLimit.replace('{count}', String(limits.dailyLimit)));
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;

    // Orijinal dosya istenir (Current): sistemin ara donusumu yerine tek seferde kendimiz sikistiriyoruz.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      allowsMultipleSelection: false,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      shouldDownloadFromNetwork: true,
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;

    try {
      const info = await inspectVideo(asset.uri);
      const ratio = info.width / Math.max(1, info.height);
      if (info.durationMs > limits.maxSeconds * 1000 + TRIM_TOLERANCE_MS) {
        setDraft({ phase: 'trim', uri: asset.uri, durationMs: info.durationMs, ratio });
        return;
      }
      void run(asset.uri, { startMs: 0, endMs: info.durationMs }, ratio, limits.maxBytes);
    } catch {
      showToast('error', t.uploadError, t.prepareError);
    }
  }, [config, refetch, run, showToast, t]);

  const confirmTrim = useCallback(
    (range: { startMs: number; endMs: number }) => {
      if (draft?.phase !== 'trim' || !config) return;
      void run(draft.uri, range, draft.ratio, config.maxBytes);
    },
    [config, draft, run],
  );

  return {
    draft,
    config,
    enabled: isPostVideoAvailable && !!config?.videoEnabled,
    videoId: draft?.phase === 'ready' ? draft.videoId : null,
    busy: draft !== null && draft.phase !== 'ready',
    pick,
    confirmTrim,
    remove,
    /** Gonderi olustu: dosya artik gonderinin. */
    consume: () => {
      discard(true);
      setDraft(null);
      void refetch();
    },
  };
}

interface VideoAttachmentCardProps {
  attachment: ReturnType<typeof useVideoAttachment>;
}

export function VideoAttachmentCard({ attachment }: VideoAttachmentCardProps) {
  const { messages } = useLocale();
  const { draft, config, confirmTrim, remove } = attachment;
  if (!draft || !config) return null;

  if (draft.phase === 'trim') {
    return (
      <VideoTrimModal
        uri={draft.uri}
        durationMs={draft.durationMs}
        maxSeconds={config.maxSeconds}
        onConfirm={confirmTrim}
        onCancel={remove}
      />
    );
  }

  const t = messages.posts.video;
  const ready = draft.phase === 'ready';
  const progress = ready ? 1 : draft.progress;
  const percent = String(Math.round(progress * 100));
  const label = ready
    ? t.ready
    : draft.phase === 'preparing'
      ? t.preparing.replace('{percent}', percent)
      : draft.phase === 'uploading'
        ? t.uploading.replace('{percent}', percent)
        : t.finishing;

  return (
    <PreviewCard
      uri={draft.phase === 'preparing' ? null : draft.uri}
      thumb={draft.phase === 'preparing' ? draft.thumb : null}
      ratio={draft.ratio}
      label={label}
      progress={progress}
      ready={ready}
      onRemove={remove}
    />
  );
}

interface PreviewCardProps {
  uri: string | null;
  thumb: string | null;
  ratio: number;
  label: string;
  progress: number;
  ready: boolean;
  onRemove: () => void;
}

function PreviewVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (created) => {
    created.muted = true;
    created.loop = true;
    created.play();
  });
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      fullscreenOptions={{ enable: false }}
      surfaceType="textureView"
      pointerEvents="none"
    />
  );
}

function PreviewCard({ uri, thumb, ratio, label, progress, ready, onRemove }: PreviewCardProps) {
  const { messages } = useLocale();
  const { colors } = useTheme();

  // Onizleme oynarken alttaki ekranin videosu durur.
  useEffect(() => suspendPlayback(), []);

  const clamped = Math.min(1.91, Math.max(0.6, ratio));
  const boxHeight = Math.min(240, 300 / clamped);

  return (
    <View style={[styles.card, { height: boxHeight, aspectRatio: clamped, borderColor: colors.border }]}>
      {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {uri ? <PreviewVideo key={uri} uri={uri} /> : null}
      <View style={styles.footer}>
        <View style={styles.labelRow}>
          {ready ? <Ionicons name="checkmark-circle" size={15} color="#34d399" /> : null}
          <Text style={styles.label} numberOfLines={1}>
            {label}
          </Text>
        </View>
        <View style={styles.track}>
          <View
            style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: ready ? '#34d399' : colors.primary }]}
          />
        </View>
      </View>
      <Pressable onPress={onRemove} hitSlop={10} style={styles.remove} accessibilityLabel={messages.posts.video.remove}>
        <Ionicons name="close" size={16} color="#ffffff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.sm,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    overflow: 'hidden',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: '#000000',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  label: {
    flexShrink: 1,
    color: '#ffffff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 4,
    marginTop: 6,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  fill: {
    height: 4,
    borderRadius: 2,
  },
  remove: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    padding: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
});
