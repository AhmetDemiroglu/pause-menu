"use client";

import { useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";
import CoverWall from "@core/components/other/cover-wall/cover-wall";
import { IntroLogo } from "@core/components/base/intro/intro-logo";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import "@core/components/base/intro/intro.css";
import "./auth-stage.css";

/** Acilis sekme basina bir kez oynar: giris <-> kayit <-> ana sayfa gecislerinde tekrar etmez. */
let introPlayed = false;

/** Harfler oturduktan sonra logonun okunmasi icin durus. */
const HOLD_MS = 120;

/** Logonun karta ucusu. */
const FLIGHT_MS = 680;

/** Kart bu kadar bekletilirse (yavas ag) logo ucmadan soner, acilis girisi kilitlemez. */
const TARGET_TIMEOUT_MS = 3000;

/** Donusumlerden (kartin giris animasyonu) etkilenmeyen, sahneye gore konum. */
function layoutBox(node: HTMLElement) {
    let x = 0;
    let y = 0;
    for (let el: HTMLElement | null = node; el; el = el.offsetParent as HTMLElement | null) {
        x += el.offsetLeft;
        y += el.offsetTop;
    }
    return { x, y, width: node.offsetWidth, height: node.offsetHeight };
}

/**
 * Giris, kayit ve sifre ekranlarinin ortak sahnesi: kayan oyun kapaklari, ortada kart. Sahne her zaman
 * koyudur (kapaklar koyu zeminde okunur); `dark` sinifi yalniz bu agactaki renk belirteclerini degistirir.
 *
 * Acilis: logo siyah ekranda kurulur (CSS, ilk boyada baslar), sonra karttaki yerine ucar ve karti orada
 * bulur. Ucus CSS suresine degil, iki kosula baglidir: logo kurulmus olacak ve kart sahneye gelmis olacak.
 * Kart sunucudan akisla geldigi icin hidrasyon aninda henuz yerinde olmayabiliyor; tek seferlik olcum
 * bosa dusuyor, logo ucmadan sonup kart aniden beliriyordu.
 */
export function AuthStage({ children }: { children: React.ReactNode }) {
    // Kapaklarin cogu buradan iner; baglanti HTML okunurken kurulur.
    preconnect("https://images.igdb.com");
    const t = useI18n();
    const stageRef = useRef<HTMLDivElement>(null);
    const [intro, setIntro] = useState(() => !introPlayed);
    // Perde kalkiyor: duvar akmaya, kart gelmeye baslar.
    const [revealed, setRevealed] = useState(() => introPlayed);
    // Sayfa on cizimde ya da arka sekmede: acilis gorunene kadar ilk karede bekler.
    const [held, setHeld] = useState(false);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage || !intro) return;
        introPlayed = true;

        let cancelled = false;
        const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
        const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const finish = () => {
            if (cancelled) return;
            setRevealed(true);
            setIntro(false);
        };

        const play = async () => {
            setHeld(false);
            // held sinifi kalktiktan sonra animasyonlar yeniden kurulsun.
            await frame();
            await frame();
            const overlay = stage.querySelector<HTMLElement>(".ai");
            const logo = stage.querySelector<HTMLElement>(".ai-logo");
            if (!overlay || !logo || cancelled) return finish();

            // Yalniz logonun kurulusu (il-*): emniyet animasyonu 6 sn surer, beklenmez.
            const assembling = overlay.getAnimations({ subtree: true }).filter((animation) => (animation as CSSAnimation).animationName?.startsWith("il-"));
            await Promise.all(assembling.map((animation) => animation.finished.catch(() => undefined)));
            await wait(HOLD_MS);

            const deadline = performance.now() + TARGET_TIMEOUT_MS;
            let target = stage.querySelector<HTMLElement>("[data-intro-target]");
            while (!target && !cancelled && performance.now() < deadline) {
                await wait(50);
                target = stage.querySelector<HTMLElement>("[data-intro-target]");
            }
            if (cancelled) return;

            setRevealed(true);
            // Kart bu karede yerlessin, sonra olc.
            await frame();
            if (cancelled) return;

            const timing: KeyframeAnimationOptions = { duration: FLIGHT_MS, easing: "cubic-bezier(0.66, 0, 0.16, 1)", fill: "forwards" };
            if (target) {
                const box = layoutBox(target);
                const x = box.x + box.width / 2 - stage.clientWidth / 2;
                const y = box.y + box.height / 2 - window.innerHeight / 2;
                // Karttaki logo bosluksuz kirpilmis (1289 birim), ucan logo tam tuval (1385 birim).
                const scale = box.width / (logo.clientWidth * (1289 / 1385));
                await logo.animate(
                    [{ transform: "translate(-50%, -50%)" }, { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${scale})` }],
                    timing,
                ).finished.catch(() => undefined);
            } else {
                await logo.animate([{ opacity: 1 }, { opacity: 0 }], timing).finished.catch(() => undefined);
            }
            finish();
        };

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            finish();
            return;
        }

        const doc = document as Document & { prerendering?: boolean };
        const waitFor = doc.prerendering ? "prerenderingchange" : document.visibilityState === "hidden" ? "visibilitychange" : null;
        const start = () => void play();
        if (waitFor) {
            setHeld(true);
            document.addEventListener(waitFor, start, { once: true });
        } else {
            start();
        }
        return () => {
            cancelled = true;
            if (waitFor) document.removeEventListener(waitFor, start);
        };
        // Yalniz mount'ta: intro sonradan false olunca efekt yeniden kosmaz.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const skip = () => {
        setIntro(false);
        setRevealed(true);
    };

    return (
        <div ref={stageRef} className={cn("auth-stage dark", intro && "is-intro", intro && revealed && "is-flying", held && "is-held")}>
            <div className="auth-backdrop">
                <CoverWall flowing={revealed} />
                <div aria-hidden className="auth-veil" />
            </div>

            <main className="auth-center">
                {children}
                <p className="auth-hint">
                    <span className="auth-hint-mouse">{t("auth.wall.hint")}</span>
                    <span className="auth-hint-touch">{t("auth.wall.hintTouch")}</span>
                </p>
            </main>

            {intro ? (
                <div aria-hidden className="ai" onClick={skip}>
                    <div className="ai-veil" />
                    <div className="ai-logo">
                        <IntroLogo id="ai" />
                    </div>
                </div>
            ) : null}
        </div>
    );
}
