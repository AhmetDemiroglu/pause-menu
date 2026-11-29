import games from "./cover-wall-games.json";

export interface CoverWallGame {
    slug: string;
    name: string;
    year: number | null;
    /** "igdb:<image_id>" ya da "steam:<appid>" */
    cover: string;
    /** Kapagin ortalama rengi: gorsel inene kadar yuva bu renktedir, duvar hic bos gorunmez. */
    color: string;
}

/**
 * Giris ekranindaki kayan duvarin seckisi: katalogun en populer 192 oyunu (16 sutun x 12 kapak).
 * Liste sabit dosyadir: giris ekrani API beklemez, Railway'e sorgu dusmez. Kapaklarin hepsi gozle
 * dogrulandi (katalogdaki coverImage yatay ekran goruntusu oldugu icin kapak olarak kullanilamiyor).
 * Yeni oyun eklerken slug katalogda var mi ve kapak dogru oyun mu diye bak; toplam 192 kalmali.
 */
export const coverWallGames: CoverWallGame[] = games;

export const COVER_WALL_COLUMNS = 16;

/**
 * Kapak adresi. IGDB kapagi zaten kucuk (264 px genislik, ~25 KB) ve dogrudan kendi CDN'inden iner.
 * Steam kutusu 300x450 ve 55-80 KB oldugu icin optimizer'dan tek genislikte gecer (~14 KB, Cloudflare'de
 * 30 gun onbellekli).
 */
export function coverUrl(cover: string): string {
    const [source, id] = cover.split(":");
    if (source === "igdb") return `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.webp`;
    const steam = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
    return `/_next/image?url=${encodeURIComponent(steam)}&w=256&q=75`;
}

/** Oyun karti penceresindeki buyuk kapak. */
export function coverUrlLarge(cover: string): string {
    const [source, id] = cover.split(":");
    if (source === "igdb") return `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${id}.webp`;
    return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
}
