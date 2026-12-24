import imageLoader from "@/core/lib/image-loader";

/**
 * Eski gorsel optimizer adresleri (/_next/image?url=...&w=...). Optimizer 24 Ara 2026'da kalkti ama
 * Cloudflare'deki oyun sayfalari 3 gun (bayat haliyle 7 gun daha) eski HTML'i sunar, botlar da eski
 * adresleri gezer. Middleware bunlari kaynaga yonlendirir. Yalniz bilinen kaynaklar: acik yonlendirme olmasin.
 */
const IMAGE_HOSTS = new Set([
    "media.rawg.io",
    "images.igdb.com",
    "assets.pausemenu.app",
    "shared.akamai.steamstatic.com",
    "shared.cloudflare.steamstatic.com",
    "cdn.akamai.steamstatic.com",
    "cdn.cloudflare.steamstatic.com",
    "lh3.googleusercontent.com",
    "api.dicebear.com",
    "i.pravatar.cc",
]);
const LOCAL_FILE = /^\/(?:_next\/static\/media|assets)\/[\w./-]+$/;
const DEFAULT_WIDTH = 640;

/** Kaynagin adresi. Site ici dosyada "/" ile baslar; taninmayan kaynakta null. */
export function resolveLegacyImageUrl(params: URLSearchParams): string | null {
    const source = params.get("url");
    if (!source) return null;
    if (LOCAL_FILE.test(source)) return source.includes("..") ? null : source;

    let parsed: URL;
    try {
        parsed = new URL(source);
    } catch {
        return null;
    }
    if (parsed.protocol !== "https:" || parsed.port || parsed.username || !IMAGE_HOSTS.has(parsed.hostname)) return null;

    return imageLoader({ src: parsed.href, width: Number(params.get("w")) || DEFAULT_WIDTH });
}
