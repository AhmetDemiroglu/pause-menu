import { createStoryDoc, parseStoryDoc, type StoryDoc } from "@/core/lib/story-render";
import type { StoryAdmin, StoryGame, StoryItem, StoryKind, StoryRing, StorySave } from "@/models/story/story.model";

/** Duzenleyicinin tuttugu durum. Sunucuya StorySave olarak gider (toSaveDto). */
export interface StoryEditorState {
    kind: StoryKind;
    doc: StoryDoc;
    game: StoryGame | null;
    /** "yyyy-MM-dd" ya da bos. */
    manualDate: string;
    /** "HH:mm" ya da bos (00:00). Turkiye saati. */
    releaseTime: string;
    keepHours: number;
    countdown: {
        x: number;
        y: number;
        scale: number;
        rotation: number;
        style: string;
        accent: string;
        showLabel: boolean;
    };
    linkToGame: boolean;
    linkUrl: string;
    linkLabel: string;
    durationSeconds: number;
    language: "all" | "tr" | "en";
    /** Yuklenmis ozgun arka planin adresi (kaynak "upload" iken). */
    backgroundUrl: string | null;
}

export const STORY_LIFETIMES = [6, 12, 24, 48, 72, 168];
export const STORY_KEEP_HOURS = [0, 6, 24, 48];
export const DEFAULT_LIFETIME_HOURS = 48;

export function createEditorState(kind: StoryKind): StoryEditorState {
    return {
        kind,
        doc: createStoryDoc(),
        game: null,
        manualDate: "",
        releaseTime: "",
        keepHours: 0,
        countdown: { x: 0.5, y: 0.62, scale: 1, rotation: 0, style: "glass", accent: "pink", showLabel: true },
        linkToGame: kind === "countdown",
        linkUrl: "",
        linkLabel: "",
        durationSeconds: 20,
        language: "all",
        backgroundUrl: null,
    };
}

export function editorStateFromStory(story: StoryAdmin): StoryEditorState {
    return {
        kind: story.kind,
        doc: parseStoryDoc(story.layersJson),
        game: story.game ?? null,
        manualDate: story.manualReleaseDate ?? "",
        releaseTime: story.releaseTime ?? "",
        keepHours: story.keepAfterReleaseHours,
        countdown: {
            x: story.countdownX,
            y: story.countdownY,
            scale: story.countdownScale,
            rotation: story.countdownRotation,
            style: story.countdownStyle,
            accent: story.countdownAccent,
            showLabel: story.countdownShowLabel,
        },
        linkToGame: story.linkToGame,
        linkUrl: story.linkUrl ?? "",
        linkLabel: story.linkLabel ?? "",
        durationSeconds: story.durationSeconds,
        language: story.language === "tr" || story.language === "en" ? story.language : "all",
        backgroundUrl: story.backgroundUrl ?? null,
    };
}

export function toSaveDto(state: StoryEditorState, mediaUrl: string, backgroundUrl: string | null): StorySave {
    return {
        kind: state.kind,
        gameId: state.kind === "countdown" ? (state.game?.id ?? null) : null,
        manualReleaseDate: state.kind === "countdown" && state.manualDate ? state.manualDate : null,
        releaseTime: state.kind === "countdown" && state.releaseTime ? state.releaseTime : null,
        keepAfterReleaseHours: state.kind === "countdown" ? state.keepHours : 0,
        mediaUrl,
        backgroundUrl,
        ringImageUrl: null,
        layersJson: JSON.stringify(state.doc),
        countdownX: state.countdown.x,
        countdownY: state.countdown.y,
        countdownScale: state.countdown.scale,
        countdownRotation: state.countdown.rotation,
        countdownStyle: state.countdown.style,
        countdownAccent: state.countdown.accent,
        countdownShowLabel: state.countdown.showLabel,
        linkUrl: state.linkToGame && state.kind === "countdown" ? null : state.linkUrl.trim() || null,
        linkLabel: state.linkLabel.trim() || null,
        linkToGame: state.kind === "countdown" && state.linkToGame,
        durationSeconds: state.durationSeconds,
        language: state.language === "all" ? null : state.language,
    };
}

const FULL_DATE = /^\d{4}-\d{2}-\d{2}/;

/** Sistemde tam tarih var mi (backend GameRelease.TryParseFullDate ile ayni kural). */
export function hasSystemDate(game: StoryGame | null): boolean {
    return !!game?.released && FULL_DATE.test(game.released);
}

/**
 * Geri sayim hedefi, onizleme icin (backend StoryRelease.TargetUtc ile ayni): sistem tarihi varsa o,
 * yoksa elle girilen; saat Turkiye saati (UTC+3), bos ise 00:00.
 */
export function previewTargetUtc(game: StoryGame | null, manualDate: string, releaseTime: string): string | null {
    const date = hasSystemDate(game) ? game!.released!.slice(0, 10) : FULL_DATE.test(manualDate) ? manualDate.slice(0, 10) : null;
    if (!date) return null;
    const time = /^\d{2}:\d{2}$/.test(releaseTime) ? releaseTime : "00:00";
    const parsed = Date.parse(`${date}T${time}:00+03:00`);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

/** Admin kaydindan izleyicinin anlayacagi tek dairelik liste (onizleme icin). */
export function previewRing(story: {
    id: number;
    kind: StoryKind;
    mediaUrl: string;
    durationSeconds: number;
    publishedAt?: string | null;
    title: string;
    imageUrl?: string | null;
    targetUtc?: string | null;
    countdown: StoryEditorState["countdown"];
    link: StoryItem["link"];
}): StoryRing {
    return {
        id: `preview-${story.id}`,
        kind: story.kind === "countdown" ? "game" : "official",
        title: story.title,
        imageUrl: story.imageUrl ?? null,
        targetUtc: story.targetUtc ?? null,
        items: [
            {
                id: story.id,
                kind: story.kind,
                mediaType: "image",
                mediaUrl: story.mediaUrl,
                durationSeconds: story.durationSeconds,
                publishedAt: story.publishedAt ?? new Date().toISOString(),
                countdown: story.kind === "countdown" && story.targetUtc ? { targetUtc: story.targetUtc, ...story.countdown } : null,
                link: story.link ?? null,
            },
        ],
    };
}

export function previewLink(state: Pick<StoryEditorState, "kind" | "linkToGame" | "linkUrl" | "linkLabel" | "game">): StoryItem["link"] {
    if (state.kind === "countdown" && state.linkToGame && state.game) {
        return { kind: "game", url: `/games/${state.game.slug}`, label: state.linkLabel.trim() || null };
    }
    const url = state.linkUrl.trim();
    if (!url) return null;
    return { kind: url.startsWith("/") ? "internal" : "external", url, label: state.linkLabel.trim() || null };
}

export function previewRingFromAdmin(story: StoryAdmin): StoryRing | null {
    if (!story.mediaUrl) return null;
    return previewRing({
        id: story.id,
        kind: story.kind,
        mediaUrl: story.mediaUrl,
        durationSeconds: story.durationSeconds,
        publishedAt: story.publishedAt,
        title: story.game?.name ?? "Pause Menu",
        imageUrl: story.kind === "countdown" ? (story.ringImageUrl ?? story.game?.backgroundImage ?? story.game?.coverImage ?? null) : null,
        targetUtc: story.targetUtc,
        countdown: {
            x: story.countdownX,
            y: story.countdownY,
            scale: story.countdownScale,
            rotation: story.countdownRotation,
            style: story.countdownStyle,
            accent: story.countdownAccent,
            showLabel: story.countdownShowLabel,
        },
        link: previewLink({
            kind: story.kind,
            linkToGame: story.linkToGame,
            linkUrl: story.linkUrl ?? "",
            linkLabel: story.linkLabel ?? "",
            game: story.game ?? null,
        }),
    });
}
