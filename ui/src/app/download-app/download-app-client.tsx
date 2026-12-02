"use client";

import { useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";
import { Play } from "lucide-react";
import CoverWall from "@core/components/other/cover-wall/cover-wall";
import { APP_STORE_URL, GOOGLE_PLAY_URL } from "@/core/lib/store-links";
import { AppleLogo, StoreButton } from "@/core/components/other/public/store-buttons";
import { startVisit, trackDownloadEvent } from "@/core/lib/download-analytics";
import { metaPixelCustom } from "@/core/lib/meta-pixel";
import { BrandScriptLogo } from "@core/components/base/brand-script-logo";

/**
 * Standalone, shareable landing page (pausemenu.app/download-app).
 * Detects the visitor's OS and auto-redirects to the matching store after a
 * short, clearly-announced countdown; otherwise shows both store buttons. Lives
 * outside the locale routing (see middleware bypass) so the URL stays clean for
 * Instagram / social bios.
 *
 * The page shows both languages at once (English as the primary line and Turkish
 * as a smaller subtitle beneath it) because the screen is only on-view for a few
 * seconds before redirecting, so a language switch would never be used. The shared
 * OG/Twitter card is wired up server-side in page.tsx.
 */

/**
 * 1,5 sn (2 Eki 2026, Ahmet): 5 sn'de reklamdan gelen mobil ziyaretcinin yarisindan fazlasi
 * geri sayim bitmeden cikiyordu. Sayac 2'den baslar, 1'i gosterir, 1,5 sn'de yonlendirir;
 * yonlendirme ekrani yine bir an gorunur. Adim 500 ms: sayac ve ilerleme cubugu ayni ritimde.
 */
const AUTO_REDIRECT_MS = 1500;
const TICK_MS = 500;

/** Kartin arkasi koyulasir, kenarda kapaklar acik kalir; ust ve alt kenar imza ve kart icin kararir. */
const WALL_VEIL: React.CSSProperties = {
    background: [
        "radial-gradient(46% 60% at 50% 50%, rgba(11, 8, 18, 0.86) 0%, rgba(11, 8, 18, 0.55) 55%, rgba(11, 8, 18, 0.24) 100%)",
        "linear-gradient(to bottom, rgba(11, 8, 18, 0.55), transparent 22%, transparent 74%, rgba(11, 8, 18, 0.75))",
    ].join(", "),
};

export default function DownloadAppClient() {
    // Kapaklarin cogu buradan iner; baglanti HTML okunurken kurulur.
    preconnect("https://images.igdb.com");
    const [target, setTarget] = useState<string | null>(null);
    const [remainingMs, setRemainingMs] = useState(AUTO_REDIRECT_MS);
    const [cancelled, setCancelled] = useState(false);
    // React 19 StrictMode dev'de effect'leri iki kez calistirir; guard olmadan
    // her ziyaret iki page_view yazardi.
    const viewTrackedRef = useRef(false);

    // Detect OS once, on the client, to pick the auto-redirect target.
    useEffect(() => {
        const ua = navigator.userAgent || "";
        const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const isAndroid = /Android/.test(ua);

        if (isIOS && APP_STORE_URL) {
            setTarget(APP_STORE_URL);
        } else if (isAndroid && GOOGLE_PLAY_URL) {
            setTarget(GOOGLE_PLAY_URL);
        }

        if (!viewTrackedRef.current) {
            viewTrackedRef.current = true;
            startVisit();
            trackDownloadEvent("page_view");
        }
    }, []);

    // Countdown + redirect when a matching store exists for this device.
    useEffect(() => {
        if (!target || cancelled) return;
        if (remainingMs <= 0) {
            // Beacon navigasyondan HEMEN once, senkron gonderilir. true donerse
            // tarayici istegi kuyruga aldi ve sayfa kapansa da yasar; kullaniciyi
            // bekletmenin anlami yok. Yalnizca yedek yola dusuldugunde kisa sigorta.
            const storeTarget = target === GOOGLE_PLAY_URL ? "google_play" : "app_store";
            metaPixelCustom("StoreRedirect", { target: storeTarget, method: "auto" });
            const delivered = trackDownloadEvent("auto_redirect", { target: storeTarget });
            if (delivered) {
                window.location.href = target;
            } else {
                setTimeout(() => {
                    window.location.href = target;
                }, 250);
            }
            return;
        }
        const id = setTimeout(() => setRemainingMs((ms) => ms - TICK_MS), TICK_MS);
        return () => clearTimeout(id);
    }, [target, remainingMs, cancelled]);

    const storeName = target === GOOGLE_PLAY_URL ? "Google Play" : "App Store";
    const isRedirecting = !!target && !cancelled;
    const progress = Math.max(0, Math.min(1, remainingMs / AUTO_REDIRECT_MS));
    // 1500 -> 2, 1000 -> 1, 500 -> 1: sayac 2'den baslar.
    const n = Math.max(Math.ceil(remainingMs / 1000), 0);

    return (
        <main className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-[#0b0812] px-4 py-6 text-white">
            {/* Giris ekranindaki kayan kapak duvari, yalniz gorsel: hover ve oyun karti yok. */}
            <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
                <CoverWall decorative />
                <div className="absolute inset-0" style={WALL_VEIL} />
            </div>

            {/* Yuzey giris kartinin cami: kayan kapaklarin ustunde soluk satirlar da okunur. */}
            <div className="relative z-10 w-full max-w-sm rounded-3xl border border-white/10 bg-[rgba(17,12,27,0.86)] p-6 text-center shadow-2xl backdrop-blur-[22px] backdrop-saturate-125 sm:p-8">
                <h1 className="flex justify-center">
                    <BrandScriptLogo tone="dark" priority className="h-20 sm:h-24" />
                </h1>

                {/* Bilingual tagline: English primary, Turkish subtitle */}
                <p className="mx-auto mt-3 max-w-xs text-[15px] font-medium leading-snug text-white/85">
                    The social platform for gamers: discover, rate, build lists and connect.
                </p>
                <p className="mx-auto mt-1.5 max-w-xs text-xs leading-snug text-white/45">
                    Oyuncuların sosyal platformu: keşfet, puanla, liste oluştur ve topluluğa katıl.
                </p>

                {/* Redirect notice + countdown (only when a matching store exists for this device) */}
                {isRedirecting ? (
                    <div className="mt-6 rounded-2xl border border-orange-400/20 bg-orange-400/[0.06] px-4 py-3.5 text-left">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p className="text-sm font-semibold text-white">Taking you to the {storeName}…</p>
                                <p className="mt-0.5 text-xs text-white/55">Seni {storeName}&apos;a yönlendiriyoruz…</p>
                            </div>
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-base font-bold tabular-nums text-orange-300">
                                {n}
                            </div>
                        </div>
                        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-orange-400 to-violet-400 transition-[width] duration-500 ease-linear"
                                style={{ width: `${progress * 100}%` }}
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                trackDownloadEvent("redirect_cancel", { secondsLeft: n });
                                setCancelled(true);
                            }}
                            className="mt-2.5 text-xs font-medium text-white/45 underline-offset-4 transition-colors hover:text-white/70 hover:underline"
                        >
                            Cancel · İptal et
                        </button>
                    </div>
                ) : null}

                <div className="mt-6 flex flex-col gap-3">
                    <StoreButton
                        icon={<AppleLogo className="h-5 w-5" />}
                        label="App Store"
                        href={APP_STORE_URL}
                        onClick={() => {
                            metaPixelCustom("StoreRedirect", { target: "app_store", method: "click" });
                            trackDownloadEvent("store_click", { target: "app_store", secondsLeft: n });
                        }}
                    />
                    {GOOGLE_PLAY_URL ? (
                        <StoreButton
                            icon={<Play className="h-5 w-5" />}
                            label="Google Play"
                            href={GOOGLE_PLAY_URL}
                            onClick={() => {
                                metaPixelCustom("StoreRedirect", { target: "google_play", method: "click" });
                                trackDownloadEvent("store_click", { target: "google_play", secondsLeft: n });
                            }}
                        />
                    ) : (
                        <StoreButton icon={<Play className="h-5 w-5" />} label="Google Play" soon="Soon" />
                    )}
                </div>

                {!isRedirecting ? (
                    <>
                        <p className="mt-5 text-xs font-medium text-white/60">
                            {GOOGLE_PLAY_URL ? "Choose your store" : "The Android version is coming soon to Google Play."}
                        </p>
                        <p className="mt-1 text-xs text-white/40">
                            {GOOGLE_PLAY_URL ? "Mağazanı seç" : "Android sürümü çok yakında Google Play'de."}
                        </p>
                    </>
                ) : null}

                <a
                    href="https://pausemenu.app"
                    onClick={() => trackDownloadEvent("web_click", { target: "web" })}
                    className="mt-4 inline-block text-xs font-medium text-orange-400 underline-offset-4 transition-colors hover:text-orange-300 hover:underline"
                >
                    Open the web version · Web sürümünü aç
                </a>
            </div>

            {/* Stüdyo imzası */}
            <a
                href="https://www.septimuslab.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-10 mt-6 opacity-80 transition-opacity hover:opacity-100"
            >
                {/* eslint-disable-next-line @next/next/no-img-element -- küçük statik SVG imza, optimizasyon gerekmez */}
                <img src="/septimuslab/septimuslab-imza-koyu-zemin.svg" alt="by SeptimusLab" width={164} height={21} className="h-5 w-auto" />
            </a>
        </main>
    );
}
