/**
 * Hikayelerin saf mantigi: geri sayim hesabi, sunucu listesinin suzulmesi, daire sirasi.
 *
 * Bu dosya web ve mobilde BAYT BAYT AYNI durur (ui/src/core/lib/story-logic.ts ve
 * mobile-ui/src/utils/story-logic.ts). ui/tests/stories.test.mjs kaymayi yakalar. Bu yuzden
 * import yok, DOM yok, React yok; tipler de burada.
 */

export type StoryCountdownUnit = "years" | "months" | "days" | "hours" | "minutes" | "seconds";

export interface StoryCountdownPart {
    unit: StoryCountdownUnit;
    value: number;
}

export interface StoryCountdownState {
    /** Hedef gecti. parts bos gelir, istemci "cikti" halini cizer. */
    done: boolean;
    parts: StoryCountdownPart[];
}

export interface StoryBadge {
    unit: "days" | "hours" | "minutes" | "done";
    value: number;
}

export interface StoryLogicItem {
    id: number;
    kind: string;
    mediaType: string;
    mediaUrl: string;
}

export interface StoryLogicRing<TItem extends StoryLogicItem = StoryLogicItem> {
    id: string;
    items: TItem[];
}

export const STORY_ITEM_KINDS = ["countdown", "free"];
export const STORY_MEDIA_TYPES = ["image"];
export const STORY_COUNTDOWN_STYLES = ["glass", "neon", "minimal"];
export const STORY_COUNTDOWN_ACCENTS = ["pink", "orange", "purple", "white"];

/** Sahne 9:16; sayac olculeri bu genislige gore tasarlandi. */
export const STORY_STAGE_WIDTH = 1080;
export const STORY_STAGE_HEIGHT = 1920;

/** Takvim hesabi Turkiye saatinde yapilir (sunucudaki gun siniri kuraliyla ayni). */
const CALENDAR_OFFSET_MS = 3 * 60 * 60 * 1000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Aya gun tasmasini keser: 31 Ocak + 1 ay = 28/29 Subat. */
function addMonths(ms: number, months: number): number {
    const date = new Date(ms);
    const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
    const year = Math.floor(total / 12);
    const month = total - year * 12;
    const day = Math.min(date.getUTCDate(), daysInMonth(year, month));
    return Date.UTC(year, month, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds());
}

/**
 * Kalan sure: yil, ay, gun, saat, dakika, saniye.
 *
 * Bastaki sifir birimler ATILIR (yil bittiyse yil yok, ay da bittiyse ay yok). Ilk dolu birimden
 * sonrakiler 0 olsa da kalir: aradaki birim silinseydi sayac her dakika basinda ziplardi.
 * Saniye yukari yuvarlanir, boylece "0 saniye" hic gorunmez; hedefte dogrudan done olur.
 */
export function storyCountdown(targetMs: number, nowMs: number): StoryCountdownState {
    const remainingSeconds = Math.ceil((targetMs - nowMs) / SECOND);
    if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return { done: true, parts: [] };

    const end = targetMs + CALENDAR_OFFSET_MS;
    const start = end - remainingSeconds * SECOND;

    const startDate = new Date(start);
    const endDate = new Date(end);
    let months = (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + (endDate.getUTCMonth() - startDate.getUTCMonth());
    if (addMonths(start, months) > end) months -= 1;

    let rest = end - addMonths(start, months);
    const days = Math.floor(rest / DAY);
    rest -= days * DAY;
    const hours = Math.floor(rest / HOUR);
    rest -= hours * HOUR;
    const minutes = Math.floor(rest / MINUTE);
    rest -= minutes * MINUTE;
    const seconds = Math.floor(rest / SECOND);

    const all: StoryCountdownPart[] = [
        { unit: "years", value: Math.floor(months / 12) },
        { unit: "months", value: months % 12 },
        { unit: "days", value: days },
        { unit: "hours", value: hours },
        { unit: "minutes", value: minutes },
        { unit: "seconds", value: seconds },
    ];

    const first = all.findIndex((part) => part.value > 0);
    return { done: false, parts: all.slice(first < 0 ? all.length - 1 : first) };
}

/** Rakam kutulari iki haneli; tek haneli deger basa sifir alir. */
export function storyPad(value: number): string {
    return value < 10 ? `0${value}` : String(value);
}

/** Dairenin altindaki kisa rozet: "23 gun", "5 sa", "40 dk". */
export function storyBadge(targetMs: number, nowMs: number): StoryBadge {
    const remaining = targetMs - nowMs;
    if (!Number.isFinite(remaining) || remaining <= 0) return { unit: "done", value: 0 };
    if (remaining >= DAY) return { unit: "days", value: Math.floor(remaining / DAY) };
    if (remaining >= HOUR) return { unit: "hours", value: Math.floor(remaining / HOUR) };
    return { unit: "minutes", value: Math.max(1, Math.floor(remaining / MINUTE)) };
}

export function storyCountdownStyle(style: string | null | undefined): string {
    return style && STORY_COUNTDOWN_STYLES.includes(style) ? style : STORY_COUNTDOWN_STYLES[0];
}

export function storyCountdownAccent(accent: string | null | undefined): string {
    return accent && STORY_COUNTDOWN_ACCENTS.includes(accent) ? accent : STORY_COUNTDOWN_ACCENTS[0];
}

/**
 * Sunucu listesini bu surumun cizebilecegine indirir. Taninmayan tur ya da medya ATLANIR:
 * sahadaki eski surum, sonradan eklenen videoyu gorsel diye cizmeye calismasin. Bos kalan daire duser.
 */
export function storySanitizeRings<TItem extends StoryLogicItem, TRing extends StoryLogicRing<TItem>>(rings: TRing[] | null | undefined): TRing[] {
    if (!Array.isArray(rings)) return [];

    const result: TRing[] = [];
    for (const ring of rings) {
        if (!ring || typeof ring.id !== "string" || !Array.isArray(ring.items)) continue;
        const items = ring.items.filter(
            (item) =>
                !!item &&
                typeof item.id === "number" &&
                STORY_ITEM_KINDS.includes(item.kind) &&
                STORY_MEDIA_TYPES.includes(item.mediaType) &&
                typeof item.mediaUrl === "string" &&
                item.mediaUrl.length > 0,
        );
        if (items.length > 0) result.push({ ...ring, items });
    }
    return result;
}

export function storyRingSeen(ring: StoryLogicRing, seenIds: ReadonlySet<number>): boolean {
    return ring.items.every((item) => seenIds.has(item.id));
}

/** Izlenmemis daireler once; kendi iclerinde sunucu sirasi korunur. */
export function storyOrderRings<TRing extends StoryLogicRing>(rings: TRing[], seenIds: ReadonlySet<number>): TRing[] {
    const unseen = rings.filter((ring) => !storyRingSeen(ring, seenIds));
    const seen = rings.filter((ring) => storyRingSeen(ring, seenIds));
    return [...unseen, ...seen];
}

/** Daire acilinca ilk izlenmemis hikayeden baslar; hepsi izlendiyse bastan. */
export function storyStartIndex(ring: StoryLogicRing, seenIds: ReadonlySet<number>): number {
    const index = ring.items.findIndex((item) => !seenIds.has(item.id));
    return index < 0 ? 0 : index;
}
