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
    /** Sayac hic cizilmez; hikaye oyunla birlikte durur. */
    countdownHidden: boolean;
    /** Oyunun su anki sistem tarihi kesin degil (admin isareti). Oyun degisince sifirlanir. */
    unconfirmed: boolean;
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
        countdownHidden: false,
        unconfirmed: false,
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
        countdownHidden: story.countdownHidden,
        // Katalog tarihi degistiyse isaret artik tutmuyor (sunucudaki kuralla ayni): kutu bos gelir.
        unconfirmed: !!story.unconfirmedRelease && story.unconfirmedRelease === story.game?.released?.slice(0, 10),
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
        countdownHidden: state.kind === "countdown" && state.countdownHidden,
        unconfirmedRelease: state.kind === "countdown" && state.unconfirmed && hasSystemDate(state.game) ? state.game!.released!.slice(0, 10) : null,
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
type Dated = Pick<StoryGame, "released"> | null;

export function hasSystemDate(game: Dated): boolean {
    return !!game?.released && FULL_DATE.test(game.released);
}

/** Bugun, Turkiye saatiyle "yyyy-MM-dd" (sunucudaki gun siniri). */
function turkeyToday(): string {
    return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Gelecekteki 31 Aralik: kaynaklar yalniz yili duyurulan oyunda yilin son gununu veriyor. */
export function isYearOnlyDate(game: Dated): boolean {
    if (!hasSystemDate(game)) return false;
    const date = game!.released!.slice(0, 10);
    return date.endsWith("-12-31") && date > turkeyToday();
}

/**
 * Sistem tarihi kesin degil mi (backend StoryRelease.IsTentative ile ayni): gelecekteki 31 Aralik
 * ya da admin'in "kesin degil" isareti. Gecmisteki tarih her zaman kesin sayilir.
 */
export function isTentativeDate(game: Dated, unconfirmed: boolean): boolean {
    if (!hasSystemDate(game)) return false;
    if (game!.released!.slice(0, 10) <= turkeyToday()) return false;
    return isYearOnlyDate(game) || unconfirmed;
}

/** Kesin olmayan sistem tarihinin yili ("2027"). */
export function tentativeYear(game: Dated, unconfirmed: boolean): number | null {
    return isTentativeDate(game, unconfirmed) ? Number(game!.released!.slice(0, 4)) : null;
}

/**
 * Geri sayim hedefi, onizleme icin (backend StoryRelease.TargetUtc ile ayni): kesin sistem tarihi
 * varsa o, yoksa elle girilen; saat Turkiye saati (UTC+3), bos ise 00:00. Kesin tarih yoksa null:
 * sayacin yerinde "tarih bekleniyor" plakasi durur.
 */
export function previewTargetUtc(game: Dated, manualDate: string, releaseTime: string, unconfirmed = false): string | null {
    const system = hasSystemDate(game) && !isTentativeDate(game, unconfirmed) ? game!.released!.slice(0, 10) : null;
    const date = system ?? (FULL_DATE.test(manualDate) ? manualDate.slice(0, 10) : null);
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
    /** Kesin tarih yok: sayacin yerinde bekleme plakasi. */
    pending?: { year: number | null } | null;
    countdownHidden?: boolean;
    countdown: StoryEditorState["countdown"];
    link: StoryItem["link"];
}): StoryRing {
    const showCountdown = story.kind === "countdown" && !story.countdownHidden;
    return {
        id: `preview-${story.id}`,
        kind: story.kind === "countdown" ? "game" : "official",
        title: story.title,
        imageUrl: story.imageUrl ?? null,
        targetUtc: showCountdown ? (story.targetUtc ?? null) : null,
        releaseYear: showCountdown && !story.targetUtc ? (story.pending?.year ?? null) : null,
        items: [
            {
                id: story.id,
                kind: story.kind,
                mediaType: "image",
                mediaUrl: story.mediaUrl,
                durationSeconds: story.durationSeconds,
                publishedAt: story.publishedAt ?? new Date().toISOString(),
                countdown: showCountdown && story.targetUtc ? { targetUtc: story.targetUtc, ...story.countdown } : null,
                countdownPending: showCountdown && !story.targetUtc && story.pending ? { ...story.countdown, year: story.pending.year } : null,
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
        pending: story.kind === "countdown" && story.datePending ? { year: story.tentativeYear ?? null } : null,
        countdownHidden: story.countdownHidden,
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
