import { STORY_STAGE_HEIGHT, STORY_STAGE_WIDTH } from "@/core/lib/story-logic";

/**
 * Hikaye duzenleyicisinin belge modeli ve canvas cizicisi.
 *
 * Onizleme ve yayinlanan gorsel AYNI fonksiyondan gecer (renderStoryDoc): duzenleyicide gorunen
 * neyse basilan odur. Yazilar DOM'da degil canvas'ta cizilir; DOM yalniz secim kutularini tasir.
 *
 * Olculer "sahne birimi": sahne 1080 x 1920 birim. Konumlar 0..1 (merkez noktasi), yazi boyutu
 * ve kaydirma genisligi birim cinsinden. Belge Story.LayersJson'da saklanir.
 */

export type StoryFontId = "inter" | "anton" | "shrikhand";
export type StoryTextBox = "none" | "solid" | "soft";
export type StoryTextAlign = "left" | "center" | "right";

export interface StoryTextLayer {
    id: string;
    text: string;
    x: number;
    y: number;
    /** Yazi boyutu, sahne birimi. */
    size: number;
    rotation: number;
    font: StoryFontId;
    color: string;
    align: StoryTextAlign;
    box: StoryTextBox;
    /** Satirin kirildigi genislik, sahne birimi. */
    maxWidth: number;
}

/** Hazir marka logosu. Gorsele basilir; yeri, boyutu ve acisi duzenlenebilir. */
export interface StoryLogoLayer {
    id: string;
    /** STORY_LOGO_IDS icinden. */
    logo: string;
    x: number;
    y: number;
    /** Genislik, sahne birimi. Yukseklik logonun oranindan gelir. */
    width: number;
    rotation: number;
}

export interface StoryLogoAsset {
    element: CanvasImageSource;
    width: number;
    height: number;
}

export type StoryLogoAssets = Record<string, StoryLogoAsset>;

export const STORY_LOGO_IDS = ["horizontalLight", "horizontalDark", "primaryLight", "primaryDark", "mark", "appIcon"];
export const STORY_MAX_LOGOS = 6;

export interface StoryBackground {
    /** Marka degradesi; gorsel yoksa zemin, varsa gorselin arkasi. */
    gradient: string;
    /** "upload": Story.BackgroundUrl. "game": katalog gorseli (sourceUrl). null: yalniz degrade. */
    source: "upload" | "game" | null;
    sourceUrl?: string | null;
    zoom: number;
    /** -1..1: gorselin tasan kismi icinde kaydirma. */
    offsetX: number;
    offsetY: number;
    /** 0..0.8 karartma. */
    dim: number;
}

export interface StoryDoc {
    v: 1;
    background: StoryBackground;
    texts: StoryTextLayer[];
    logos: StoryLogoLayer[];
}

export const STORY_GRADIENTS: Record<string, [string, string, string]> = {
    sunset: ["#FF2E88", "#FF8A1F", "#FFD166"],
    dusk: ["#7A1FD0", "#FF2E88", "#FF8A1F"],
    night: ["#14101F", "#3B1D6E", "#7A1FD0"],
    ink: ["#0B0912", "#14101F", "#2A2140"],
    ember: ["#2A0A1C", "#B0124F", "#FF8A1F"],
    mint: ["#0F2B2E", "#1D7A72", "#9BE7C4"],
};

export const STORY_TEXT_COLORS = ["#FFFFFF", "#14101F", "#FF2E88", "#FF8A1F", "#FFD166", "#B98CFF"];

export const STORY_FONT_WEIGHT: Record<StoryFontId, number> = { inter: 800, anton: 400, shrikhand: 400 };

const LINE_HEIGHT: Record<StoryFontId, number> = { inter: 1.2, anton: 1.22, shrikhand: 1.3 };

export function createStoryDoc(): StoryDoc {
    return {
        v: 1,
        background: { gradient: "night", source: null, sourceUrl: null, zoom: 1, offsetX: 0, offsetY: 0, dim: 0.15 },
        texts: [],
        logos: [],
    };
}

export function createLogoLayer(logo: string): StoryLogoLayer {
    // Yatay ve dikdortgen logolar genis, simgeler dar baslar.
    const width = logo.startsWith("horizontal") ? 520 : logo.startsWith("primary") ? 420 : 180;
    return { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, logo, x: 0.5, y: 0.2, width, rotation: 0 };
}

export function createTextLayer(text: string): StoryTextLayer {
    return {
        id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        text,
        x: 0.5,
        y: 0.3,
        size: 84,
        rotation: 0,
        font: "anton",
        color: "#FFFFFF",
        align: "center",
        box: "none",
        maxWidth: 900,
    };
}

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Saklanan belgeyi okur. Bozuk ya da eski bicim yeni bos belgeye duser, alanlar sinirlanir. */
export function parseStoryDoc(json: string | null | undefined): StoryDoc {
    const base = createStoryDoc();
    if (!json) return base;

    try {
        const raw = JSON.parse(json) as Partial<StoryDoc> | null;
        if (!raw || typeof raw !== "object") return base;
        const background = (raw.background ?? {}) as Partial<StoryBackground>;
        const texts = Array.isArray(raw.texts) ? raw.texts : [];
        const logos = Array.isArray(raw.logos) ? raw.logos : [];

        return {
            v: 1,
            background: {
                gradient: typeof background.gradient === "string" && background.gradient in STORY_GRADIENTS ? background.gradient : base.background.gradient,
                source: background.source === "upload" || background.source === "game" ? background.source : null,
                sourceUrl: typeof background.sourceUrl === "string" ? background.sourceUrl : null,
                zoom: clamp(background.zoom, 1, 4, 1),
                offsetX: clamp(background.offsetX, -1, 1, 0),
                offsetY: clamp(background.offsetY, -1, 1, 0),
                dim: clamp(background.dim, 0, 0.8, 0.15),
            },
            texts: texts.slice(0, 12).map((layer, index) => {
                const item = (layer ?? {}) as Partial<StoryTextLayer>;
                return {
                    id: typeof item.id === "string" && item.id ? item.id : `t${index}`,
                    text: typeof item.text === "string" ? item.text.slice(0, 400) : "",
                    x: clamp(item.x, 0, 1, 0.5),
                    y: clamp(item.y, 0, 1, 0.3),
                    size: clamp(item.size, 24, 320, 84),
                    rotation: clamp(item.rotation, -180, 180, 0),
                    font: item.font === "inter" || item.font === "shrikhand" ? item.font : "anton",
                    color: typeof item.color === "string" && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : "#FFFFFF",
                    align: item.align === "left" || item.align === "right" ? item.align : "center",
                    box: item.box === "solid" || item.box === "soft" ? item.box : "none",
                    maxWidth: clamp(item.maxWidth, 200, 1000, 900),
                };
            }),
            logos: logos
                .filter((layer) => !!layer && STORY_LOGO_IDS.includes((layer as StoryLogoLayer).logo))
                .slice(0, STORY_MAX_LOGOS)
                .map((layer, index) => {
                    const item = layer as Partial<StoryLogoLayer>;
                    return {
                        id: typeof item.id === "string" && item.id ? item.id : `l${index}`,
                        logo: item.logo as string,
                        x: clamp(item.x, 0, 1, 0.5),
                        y: clamp(item.y, 0, 1, 0.16),
                        width: clamp(item.width, 60, 1000, 300),
                        rotation: clamp(item.rotation, -180, 180, 0),
                    };
                }),
        };
    } catch {
        return base;
    }
}

export interface StoryTextMetrics {
    lines: string[];
    /** Kutu olcusu, sahne birimi (dolgu dahil). */
    width: number;
    height: number;
    lineHeight: number;
    padX: number;
    padY: number;
}

export type StoryFontFamilies = Record<StoryFontId, string>;

function fontString(layer: StoryTextLayer, families: StoryFontFamilies, px: number): string {
    return `${STORY_FONT_WEIGHT[layer.font]} ${px}px ${families[layer.font]}`;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        if (words.length === 0) {
            lines.push("");
            continue;
        }
        let current = words[0];
        for (const word of words.slice(1)) {
            if (ctx.measureText(`${current} ${word}`).width <= maxWidth) current = `${current} ${word}`;
            else {
                lines.push(current);
                current = word;
            }
        }
        lines.push(current);
    }
    return lines;
}

/** Yazi kutusunun olcusu. Hem cizim hem secim kutusu bunu kullanir; ikisi ayni kalir. */
export function measureStoryText(ctx: CanvasRenderingContext2D, layer: StoryTextLayer, families: StoryFontFamilies): StoryTextMetrics {
    ctx.save();
    // Olcum sahne biriminde yapilir (1 birim = 1 px): sonuc cizim olceginden bagimsizdir.
    ctx.font = fontString(layer, families, layer.size);
    const lines = wrapLines(ctx, layer.text || " ", layer.maxWidth);
    const widest = Math.max(1, ...lines.map((line) => ctx.measureText(line).width));
    ctx.restore();

    const lineHeight = layer.size * LINE_HEIGHT[layer.font];
    const padX = layer.box === "none" ? layer.size * 0.12 : layer.size * 0.42;
    const padY = layer.box === "none" ? layer.size * 0.08 : layer.size * 0.24;
    return {
        lines,
        width: widest + padX * 2,
        height: lines.length * lineHeight + padY * 2,
        lineHeight,
        padX,
        padY,
    };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
}

function isDark(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return r * 0.299 + g * 0.587 + b * 0.114 < 140;
}

function drawText(ctx: CanvasRenderingContext2D, layer: StoryTextLayer, families: StoryFontFamilies, k: number) {
    if (!layer.text.trim()) return;
    const metrics = measureStoryText(ctx, layer, families);

    ctx.save();
    ctx.translate(layer.x * STORY_STAGE_WIDTH * k, layer.y * STORY_STAGE_HEIGHT * k);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.scale(k, k);

    const left = -metrics.width / 2;
    const top = -metrics.height / 2;

    if (layer.box !== "none") {
        // Kutu rengi yazinin zitti: acik yazi koyu kutu, koyu yazi acik kutu.
        const dark = !isDark(layer.color);
        ctx.fillStyle = dark ? (layer.box === "solid" ? "#14101F" : "rgba(20,16,31,0.55)") : layer.box === "solid" ? "#FFFFFF" : "rgba(255,255,255,0.6)";
        roundRect(ctx, left, top, metrics.width, metrics.height, layer.size * 0.3);
        ctx.fill();
    }

    ctx.font = fontString(layer, families, layer.size);
    ctx.fillStyle = layer.color;
    ctx.textBaseline = "middle";
    ctx.textAlign = layer.align;
    if (layer.box === "none") {
        // Kutusuz yazi her zeminde okunsun.
        ctx.shadowColor = isDark(layer.color) ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.55)";
        // Golge olculeri canvas donusumunden ETKILENMEZ (piksel cinsindendir): olcek elle carpilir,
        // yoksa onizleme ile basilan gorselde golge farkli cikar.
        ctx.shadowBlur = layer.size * 0.16 * k;
        ctx.shadowOffsetY = layer.size * 0.04 * k;
    }

    const textX = layer.align === "left" ? left + metrics.padX : layer.align === "right" ? left + metrics.width - metrics.padX : 0;
    metrics.lines.forEach((line, index) => {
        ctx.fillText(line, textX, top + metrics.padY + metrics.lineHeight * (index + 0.5));
    });
    ctx.restore();
}

/**
 * Belgeyi canvas'a cizer. width hedef genislik (piksel); yukseklik 16/9 katidir.
 * Sayac ve baglanti dugmesi CIZILMEZ: onlar izleyicide canli durur.
 */
export function renderStoryDoc(
    ctx: CanvasRenderingContext2D,
    doc: StoryDoc,
    image: CanvasImageSource | null,
    imageSize: { width: number; height: number } | null,
    width: number,
    families: StoryFontFamilies,
    logoAssets: StoryLogoAssets = {},
) {
    const height = (width * STORY_STAGE_HEIGHT) / STORY_STAGE_WIDTH;
    const k = width / STORY_STAGE_WIDTH;
    ctx.clearRect(0, 0, width, height);

    const stops = STORY_GRADIENTS[doc.background.gradient] ?? STORY_GRADIENTS.night;
    const gradient = ctx.createLinearGradient(0, 0, width * 0.35, height);
    gradient.addColorStop(0, stops[0]);
    gradient.addColorStop(0.55, stops[1]);
    gradient.addColorStop(1, stops[2]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    if (image && imageSize && imageSize.width > 0 && imageSize.height > 0) {
        // Kapla + yakinlastir. Kaydirma, gorselin sahneden tasan payi icinde kalir: kenarda bosluk acilmaz.
        const scale = Math.max(width / imageSize.width, height / imageSize.height) * doc.background.zoom;
        const drawWidth = imageSize.width * scale;
        const drawHeight = imageSize.height * scale;
        const centerX = width / 2 + (doc.background.offsetX * (drawWidth - width)) / 2;
        const centerY = height / 2 + (doc.background.offsetY * (drawHeight - height)) / 2;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, centerX - drawWidth / 2, centerY - drawHeight / 2, drawWidth, drawHeight);
    }

    if (doc.background.dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${doc.background.dim})`;
        ctx.fillRect(0, 0, width, height);
    }

    for (const layer of doc.logos) {
        const asset = logoAssets[layer.logo];
        if (!asset || asset.width <= 0) continue;
        const size = storyLogoSize(layer, asset);
        ctx.save();
        ctx.translate(layer.x * STORY_STAGE_WIDTH * k, layer.y * STORY_STAGE_HEIGHT * k);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(asset.element, (-size.width / 2) * k, (-size.height / 2) * k, size.width * k, size.height * k);
        ctx.restore();
    }

    for (const layer of doc.texts) drawText(ctx, layer, families, k);
}

/** Logonun sahne birimi cinsinden olcusu (oran korunur). Cizim ve secim kutusu ayni degeri kullanir. */
export function storyLogoSize(layer: StoryLogoLayer, asset: { width: number; height: number }): { width: number; height: number } {
    return { width: layer.width, height: (layer.width * asset.height) / asset.width };
}

/**
 * Yazilarin fontlarini yukler. Fontlar harf araligina gore ayri dosyalara bolunmus: metnin GERCEK
 * harfleri verilmezse Turkce harfler (s, g, I noktali) yedek fonttan basilir.
 */
export async function loadStoryFonts(doc: StoryDoc, families: StoryFontFamilies): Promise<void> {
    if (typeof document === "undefined" || !document.fonts) return;
    await Promise.all(
        doc.texts
            .filter((layer) => layer.text.trim())
            .map((layer) => document.fonts.load(fontString(layer, families, 48), layer.text).catch(() => [])),
    );
}

/** Belgeyi 1080 x 1920 gorsele basar. WebP yoksa (eski Safari) JPEG'e duser; sunucu ikisini de alir. */
export async function bakeStoryDoc(
    doc: StoryDoc,
    image: CanvasImageSource | null,
    imageSize: { width: number; height: number } | null,
    families: StoryFontFamilies,
    logoAssets: StoryLogoAssets = {},
): Promise<Blob> {
    await loadStoryFonts(doc, families);

    const canvas = document.createElement("canvas");
    canvas.width = STORY_STAGE_WIDTH;
    canvas.height = STORY_STAGE_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    renderStoryDoc(ctx, doc, image, imageSize, STORY_STAGE_WIDTH, families, logoAssets);

    const toBlob = (type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    const webp = await toBlob("image/webp", 0.92);
    if (webp && webp.type === "image/webp") return webp;
    const jpeg = await toBlob("image/jpeg", 0.92);
    if (!jpeg) throw new Error("canvas");
    return jpeg;
}
