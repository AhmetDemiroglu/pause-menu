import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    // Match Vercel's build behavior: skip ESLint during `next build` (Vercel already disables it).
    // Type-checking still runs, so local `next build` now catches type errors instead of failing
    // on pre-existing lint errors first (which previously masked real type errors from Vercel).
    eslint: {
        ignoreDuringBuilds: true,
    },
    // X-Powered-By: Next.js basligi tarayicilara surum ipucu verir, bir ise yaramaz.
    poweredByHeader: false,
    /**
     * Metadata (title, canonical, hreflang, robots) her zaman <head> icinde, tek seferde gelsin.
     * Next 15'in varsayilani metadata'yi govdenin sonuna akitiyordu; Googlebot, GPTBot, ClaudeBot,
     * PerplexityBot varsayilan listede olmadigi icin ham HTML'de canonical <body> icinde kaliyordu
     * (Google govdedeki canonical'i yok sayar). Oyun sayfalari Cloudflare'de 3 gun onbellekli oldugu
     * icin ilk gelen ziyaretci kopyayi belirliyordu. Maliyeti: metadata verisi gelene kadar ilk bayt
     * bekler; sayfa ayni veriyi zaten bekledigi icin fark yok.
     */
    htmlLimitedBots: /.*/,
    experimental: {
        /**
         * Diske onbellek YAZMA (gorsel optimizer'in .next/cache/images'i ve fetch onbelleginin
         * .next/cache/fetch-cache'i). Ikisinin de boyut siniri ve temizligi yok; kapta yazilan her
         * dosya sayfa onbellegi olarak RAM'e sayiliyor ve Railway RAM'i GB-ay basina faturaliyor.
         * 12 Ara 2026: konut proxy'li bir kazici 2 saatte ~80 bin benzersiz /_next/image istedi,
         * onbellek ~2,3 GB buyudu, web servisi 1,2 GB'tan 5,3 GB'a cikip deploy'a kadar orada kaldi
         * (gunde ~1,8 $). Yerel Linux kabinde dogrulandi: surec bellegi sabit, artis tamamen dosya
         * onbellegi; klasor silinince bellek aninda dusuyor.
         * Gorsel optimizer 24 Ara 2026'da tamamen kalkti (images.loader), bayrak fetch onbellegi icin
         * duruyor. Fetch onbellegi bellekte kalir (cacheMaxMemorySize, varsayilan 50 MB LRU); derlemede uretilen
         * statik sayfalar diskten okunmaya devam eder. Next 15.4.11'de image-optimizer.js set() ve
         * file-system-cache.js set() bu bayrak kapaliyken hic yazmiyor.
         */
        isrFlushToDisk: false,
    },
    /**
     * Oyun detayi Vercel CDN'inde onbellekli. Kok layout headers() okudugu icin sayfa her istekte
     * sunucuda ciziliyor (ISR yok); ~92 bin oyun URL'sini gezen botlar Hobby'nin aylik 4 CPU saatini
     * iki gunde bitirdi (30 Eyl 2026). Vercel-CDN-Cache-Control, Next'in "private, no-store"
     * Cache-Control'unden once gelir ve tarayiciya gitmez. 3 gun taze, sonra 7 gun eskisi sunulurken
     * arkada yenilenir: bir URL en fazla 3 gunde bir cizilir, tum botlar ayni kopyayi alir.
     * Kosul: yanitta Set-Cookie olmamali (middleware bu yolda dil cerezi yazmaz, cdnCachedPathPattern).
     * Istemci initialData'yi bayat sayip veriyi tazeler (game-detail-view, review-list).
     */
    async headers() {
        return [
            {
                source: "/:locale(tr|en-US)/games/:id",
                headers: [{ key: "Vercel-CDN-Cache-Control", value: "s-maxage=259200, stale-while-revalidate=604800" }],
            },
        ];
    },
    webpack(config) {
        config.module.rules.push({
            test: /\.svg$/,
            use: ["@svgr/webpack"],
        });
        return config;
    },
    images: {
        /**
         * Gorsel optimizer KAPALI: gorseller Railway'de islenmez, kaynagin CDN'inden iner (nedeni ve
         * kurallar core/lib/image-loader.ts). Eski /_next/image adreslerini middleware kaynaga
         * yonlendirir (core/lib/legacy-image-url.ts); redirects() /_next altinda calismiyor.
         */
        loader: "custom",
        loaderFile: "./src/core/lib/image-loader.ts",
        deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    },
    devIndicators: false,
};

export default nextConfig;
