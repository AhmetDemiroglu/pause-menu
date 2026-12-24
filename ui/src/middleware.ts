import { NextRequest, NextResponse } from "next/server";
import { appReleaseMaintenanceResponse, isApiHost, isMaintenanceModeOn, maintenanceJsonResponse, maintenancePageResponse, type MaintenanceLocale } from "@/core/lib/maintenance";
import { resolveLegacyImageUrl } from "@/core/lib/legacy-image-url";
import { isOriginAllowed } from "@/core/lib/origin-auth";
import { buildLocalizedPathname, countryToLocale, defaultLocale, isLocale, localeCookieName, localeHeaderName, localeManualCookieName, normalizeLocale, parseAcceptLanguage } from "@/i18n/config";

const publicFilePattern = /\.(.*)$/;

const resolveLocale = (request: NextRequest) => {
    // Kullanıcı language switcher ile bilinçli seçim yaptıysa, cookie'yi koru
    const isManualSelection = request.cookies.get(localeManualCookieName)?.value === "1";
    if (isManualSelection) {
        const cookieLocale = normalizeLocale(request.cookies.get(localeCookieName)?.value);
        if (cookieLocale) {
            return cookieLocale;
        }
    }

    // 1. Tarayıcının dil tercihi (Accept-Language). Kullanıcının SEÇTİĞİ dil, bulunduğu
    //    ülkeden daha güçlü bir sinyaldir: VPN / seyahat / kurumsal proxy durumunda IP
    //    yanıltır, tarayıcı dili yanıltmaz.
    //    NOT: Bu kontrol eskiden coğrafi konumdan SONRA geliyordu; countryToLocale hiçbir
    //    zaman null dönmediği ve Vercel her istekte ülke header'ı gönderdiği için burası
    //    production'da hiç çalışmayan ölü koddu (Türkçe tarayıcı + TR olmayan IP -> en-US).
    const acceptLanguageLocale = parseAcceptLanguage(request.headers.get("accept-language"));
    if (acceptLanguageLocale) {
        return acceptLanguageLocale;
    }

    // 2. Accept-Language yoksa/desteklenmiyorsa coğrafi konuma düş (Vercel, Cloudflare, vb.)
    const country =
        request.headers.get("x-vercel-ip-country") ??
        request.headers.get("cf-ipcountry") ??
        request.headers.get("x-country-code");

    if (country) {
        return countryToLocale(country);
    }

    return defaultLocale;
};

/**
 * Vercel CDN'inde onbelleklenen yollar (next.config.ts headers() ile ayni desen). Set-Cookie tasiyan
 * yanit CDN'e yazilmaz, bu yollarda dil cerezi yazilmaz. Kayip yok: dil zaten URL'de, cerez yalniz
 * dil secici (manual) ile anlam kazaniyor.
 */
// Haberler de bu sinifta: yanit Set-Cookie tasimazsa Cloudflare HTML onbellek kurali eklendiginde
// dogrudan calisir (her haber sayfasi icerik olarak sabit, dil URL'de).
const cdnCachedPathPattern = /^\/(tr|en-US)\/(games\/[^/]+|news|news\/[^/]+)$/;

const withLocaleHeader = (request: NextRequest, locale: string) => {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(localeHeaderName, locale);
    return requestHeaders;
};

const maintenanceLocale = (request: NextRequest, pathname: string): MaintenanceLocale => {
    const first = pathname.split("/").filter(Boolean)[0];
    if (first && isLocale(first)) return first === "tr" ? "tr" : "en";
    return resolveLocale(request) === "tr" ? "tr" : "en";
};

/** Bakim modu (ayrinti ve kullanim: core/lib/maintenance.ts, docs/bakim-modu.md). Cevap yoksa null. */
const maintenanceResponse = (request: NextRequest, pathname: string): Response | null => {
    // api.<alan adi> bu servise tasindiysa backend kapali demektir: her istege bakim cevabi.
    if (isApiHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) {
        return pathname === "/api/app-release/check" ? appReleaseMaintenanceResponse(request.nextUrl) : maintenanceJsonResponse();
    }
    if (pathname === "/maintenance") return maintenancePageResponse(maintenanceLocale(request, pathname), 200);
    if (!isMaintenanceModeOn()) return null;
    if (pathname.startsWith("/api")) return maintenanceJsonResponse();
    return maintenancePageResponse(maintenanceLocale(request, pathname), 503);
};

export function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    // Cloudflare'i atlayan istek: hicbir is yapmadan reddet (ayrinti core/lib/origin-auth.ts).
    if (!isOriginAllowed(request.headers)) {
        return new NextResponse(null, { status: 403 });
    }

    // Kalkan gorsel optimizer'in eski adresleri: kaynaga kalici yonlendirme, sunucuda islem yok.
    if (pathname === "/_next/image") {
        const target = resolveLegacyImageUrl(request.nextUrl.searchParams);
        if (!target) return new NextResponse(null, { status: 404 });
        const redirect = NextResponse.redirect(new URL(target, request.url), 308);
        redirect.headers.set("Cache-Control", "public, max-age=2592000");
        return redirect;
    }

    // Matcher artik /_next/image, sitemap ve robots gibi noktali yollari da kilit icin yakaliyor.
    // Bunlar eskiden middleware'e hic girmiyordu; kilitten sonra eskisi gibi dokunmadan gecer.
    if (pathname.startsWith("/_next") || publicFilePattern.test(pathname)) {
        return NextResponse.next();
    }

    const maintenance = maintenanceResponse(request, pathname);
    if (maintenance) return maintenance;

    if (
        pathname.startsWith("/_next") ||
        pathname.startsWith("/api") ||
        pathname.startsWith("/images") ||
        pathname.startsWith("/og") ||
        pathname.startsWith("/download-app") ||
        pathname === "/download" ||
        publicFilePattern.test(pathname)
    ) {
        return NextResponse.next();
    }

    const pathnameLocale = pathname.split("/").filter(Boolean)[0];

    if (pathnameLocale && isLocale(pathnameLocale)) {
        // Dil, ISTEK basligina da yazilir: sunucu bilesenleri ilk ziyarette bile dogru dili gorsun
        // (cerez yalniz yanita gider; gerekce i18n/config.ts localeHeaderName).
        const response = NextResponse.next({ request: { headers: withLocaleHeader(request, pathnameLocale) } });
        if (cdnCachedPathPattern.test(pathname)) {
            return response;
        }
        response.cookies.set(localeCookieName, pathnameLocale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
        return response;
    }

    const locale = resolveLocale(request);
    const localizedPathname = buildLocalizedPathname(pathname, locale);
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = localizedPathname;

    // Kök yol + varsayılan dil: redirect yerine rewrite. 307 tam bir gidiş-dönüş demek ve
    // yavaş mobil bağlantıda Lighthouse bunu ~910 ms olarak ölçtü. Rewrite'ta URL "/" olarak
    // kalır, içerik doğrudan döner. Çift içerik riski yok: sayfanın generateMetadata'sı
    // canonical olarak zaten /en-US bildiriyor.
    // Türkçe çözümlenen ziyaretçi eskisi gibi /tr'ye yönlendirilmeye devam ediyor, çünkü
    // dilin URL'de görünmesi paylaşılabilirlik açısından önemli.
    const response =
        pathname === "/" && locale === defaultLocale
            ? NextResponse.rewrite(targetUrl, { request: { headers: withLocaleHeader(request, locale) } })
            : NextResponse.redirect(targetUrl);

    response.cookies.set(localeCookieName, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return response;
}

export const config = {
    // Yalniz derleme ciktisi (hash'li, Cloudflare'de 30 gun onbellekli) disarida. Eski gorsel adresleri,
    // sitemap'ler ve robots origin kilidinden gecsin diye noktali yollar artik dahil.
    matcher: ["/((?!_next/static).*)"],
};
