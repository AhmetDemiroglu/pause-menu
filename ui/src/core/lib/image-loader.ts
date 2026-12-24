/**
 * next/image yukleyicisi: gorsel Railway'de yeniden islenmez, dogrudan kaynagin CDN'inden iner.
 *
 * Neden: /_next/image Aralik 2026'da web isteklerinin ucte birinden fazlasiydi ve %90'i Meta'nin
 * tarayicilarindan geliyordu. Her islem sharp ile sunucu bellegi ve CPU'su yakiyor, yerel olcumde
 * gorsel yukunden sonra bellek geri inmiyordu (sayfa yukunden sonra iniyor). Kaynaklar kucuk
 * boyutu zaten bedava sunuyor:
 * - RAWG: /media/resize/{200|420|640|1280|1920}/-/
 * - IGDB: boyut adreste (t_cover_big, t_screenshot_big), .webp uzantisi destekleniyor
 * - Steam header.jpg, R2 ve yerel dosyalar: oldugu gibi
 */
const RAWG_IMAGE = /^https:\/\/media\.rawg\.io\/media\/(?:resize\/(\d+)\/-\/)?((?!crop\/|resize\/).+)$/;
const RAWG_WIDTHS = [200, 420, 640, 1280, 1920];
const IGDB_JPG = /^(https:\/\/images\.igdb\.com\/igdb\/image\/upload\/.+)\.jpg$/;

export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
    const rawg = RAWG_IMAGE.exec(src);
    if (rawg) {
        const fitting = RAWG_WIDTHS.find((candidate) => candidate >= width) ?? 1920;
        // Kaynak zaten kucultulmus verildiyse (getGameImageUrl) o genislik ust sinirdir.
        const target = rawg[1] ? Math.min(fitting, Number(rawg[1])) : fitting;
        return `https://media.rawg.io/media/resize/${target}/-/${rawg[2]}`;
    }

    return src.replace(IGDB_JPG, "$1.webp");
}
