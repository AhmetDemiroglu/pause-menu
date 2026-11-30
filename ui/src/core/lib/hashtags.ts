/**
 * Gonderi metnindeki "#konu" etiketi: desen ve karsilastirma anahtari.
 *
 * TEK KAYNAK sunucu: backend/GGHub.Core/Specifications/HashtagTokens.cs. Bu dosyanin mobil kopyasi
 * (mobile-ui/src/utils/hashtags.ts) ile ayni kalmali; ui/tests/hashtags.test.mjs ucunu karsilastirir.
 *
 * Lookbehind BILEREK yok (Hermes). Onceki karakter grup 1 ile yakalanir ve aynen geri basilir.
 */
export const HASHTAG_PATTERN_SOURCE = "(^|[^\\p{L}\\p{N}_#&/])#([\\p{L}\\p{N}_]{2,30})";

/**
 * Yazarken caret'in solundaki yarim etiket ("#", "#so"): oneri kutusunu acar. "@" de dislanir:
 * "@#DRIVE" gibi "#" ile baslayan bir oyun adi aranirken etiket onerisi araya girmesin.
 */
export const ACTIVE_HASHTAG_PATTERN_SOURCE = "(^|[^\\p{L}\\p{N}_#&/@])#([\\p{L}\\p{N}_]{0,30})$";

/** Sunucu gonderi basina en fazla bu kadar etiketi saklar; fazlasi duz metin kalir. */
export const HASHTAG_MAX_PER_POST = 5;

const VALID_BODY = /^[\p{L}\p{Nd}_]{2,30}$/u;
const HAS_LETTER = /\p{L}/u;

/**
 * Karsilastirma anahtari. Turkce tuzagi: "İ", "I" ve "ı" once "i" yapilir ki "#İstanbul",
 * "#istanbul" ve "#ISTANBUL" tek konu olsun.
 */
export function hashtagKey(raw: string): string {
    return raw
        .trim()
        .replace(/^#+/, "")
        .normalize("NFC")
        .replace(/[İIı]/g, "i")
        .replace(/̇/g, "")
        .toLowerCase();
}

/** 2-30 karakter, harf/rakam/"_", en az bir harf ("#2026" etiket degildir). */
export function isValidHashtagBody(body: string): boolean {
    return VALID_BODY.test(body) && HAS_LETTER.test(body);
}

export type HashtagSegment =
    | { kind: "text"; value: string }
    | { kind: "hashtag"; value: string; key: string };

/**
 * Duz metni etiket ve metin parcalarina ayirir. `seen` gonderi genelinde paylasilir: sunucunun
 * sakladigi ilk HASHTAG_MAX_PER_POST farkli etiket boyanir, fazlasi duz metin kalir (bos sayfaya
 * baglanti verilmez).
 */
export function splitHashtags(text: string, seen: Set<string> = new Set()): HashtagSegment[] {
    const pattern = new RegExp(HASHTAG_PATTERN_SOURCE, "gu");
    const segments: HashtagSegment[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
        const [full, preceding, body] = match;
        if (!isValidHashtagBody(body)) continue;

        const key = hashtagKey(body);
        if (!seen.has(key)) {
            if (seen.size >= HASHTAG_MAX_PER_POST) continue;
            seen.add(key);
        }

        const before = `${text.slice(lastIndex, match.index)}${preceding}`;
        if (before) segments.push({ kind: "text", value: before });
        segments.push({ kind: "hashtag", value: `#${body}`, key });
        lastIndex = match.index + full.length;
    }

    const rest = text.slice(lastIndex);
    if (rest) segments.push({ kind: "text", value: rest });
    return segments;
}

/** Metindeki etiket anahtarlari (tekil, en fazla HASHTAG_MAX_PER_POST). */
export function parseHashtags(text: string): string[] {
    const seen = new Set<string>();
    splitHashtags(text, seen);
    return [...seen];
}
