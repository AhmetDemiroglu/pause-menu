"use client";

import dynamic from "next/dynamic";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IntroLogo } from "@core/components/base/intro/intro-logo";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import "@core/components/base/intro/intro.css";
import "./auth-stage.css";

// Duvar ve seckisi ayri parcada iner: giris formu onu beklemez.
const CoverWall = dynamic(() => import("@core/components/other/cover-wall/cover-wall"), { ssr: false });

/** Acilis sekme basina bir kez oynar: giris <-> kayit <-> ana sayfa gecislerinde tekrar etmez. */
let introPlayed = false;

/** Perde bu anda acilmaya baslar (auth-stage.css ile ayni zaman cizelgesi). */
const REVEAL_MS = 1300;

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
 * Acilis: logo siyah ekranda kurulur, perde kalkarken kartin basligina ucar. Uctugu yer JS ile olculur,
 * hareket CSS'tir: JS gec gelirse logo ortada soner, kart yine zamaninda gorunur.
 */
export function AuthStage({ children }: { children: React.ReactNode }) {
    const t = useI18n();
    const stageRef = useRef<HTMLDivElement>(null);
    const [intro, setIntro] = useState(() => !introPlayed);
    const [revealed, setRevealed] = useState(() => introPlayed);

    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage || !intro) return;
        const aim = () => {
            const target = stage.querySelector<HTMLElement>("[data-intro-target]");
            const logo = stage.querySelector<HTMLElement>(".ai-logo");
            if (!target || !logo) return;
            const box = layoutBox(target);
            stage.style.setProperty("--fx", `${box.x + box.width / 2 - stage.clientWidth / 2}px`);
            stage.style.setProperty("--fy", `${box.y + box.height / 2 - window.innerHeight / 2}px`);
            // Karttaki logo bosluksuz kirpilmis (1289 birim), ucan logo tam tuval (1385 birim).
            stage.style.setProperty("--fs", String(box.width / (logo.clientWidth * (1289 / 1385))));
            stage.style.setProperty("--fo", "1");
        };
        aim();
        window.addEventListener("resize", aim);
        return () => window.removeEventListener("resize", aim);
    }, [intro]);

    useEffect(() => {
        introPlayed = true;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setIntro(false);
            setRevealed(true);
            return;
        }
        // Hidrasyon gec kaldiysa CSS zamani onden gider; perde anini sayfa acilisina gore hesapla.
        const timer = setTimeout(() => setRevealed(true), Math.max(0, REVEAL_MS - 250));
        return () => clearTimeout(timer);
    }, []);

    const skip = () => {
        setIntro(false);
        setRevealed(true);
    };

    return (
        <div ref={stageRef} className={cn("auth-stage dark", intro && "is-intro")}>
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
                <div
                    aria-hidden
                    className="ai"
                    onClick={skip}
                    onAnimationEnd={(event) => {
                        if (event.animationName === "ai-fly") skip();
                    }}
                >
                    <div className="ai-veil" />
                    <div className="ai-logo">
                        <IntroLogo id="ai" />
                    </div>
                </div>
            ) : null}
        </div>
    );
}
