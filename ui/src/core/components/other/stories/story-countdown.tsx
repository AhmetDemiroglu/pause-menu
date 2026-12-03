"use client";

import { useEffect, useState, type CSSProperties, type Ref } from "react";
import { brandFont } from "@/core/assets/fonts/brand-font";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import { storyCountdown, storyCountdownAccent, storyCountdownStyle, storyPad, type StoryCountdownUnit } from "@/core/lib/story-logic";

export const STORY_ACCENT_COLORS: Record<string, string> = {
    pink: "#FF2E88",
    orange: "#FF8A1F",
    purple: "#B98CFF",
    white: "#FFFFFF",
};

export interface StoryCountdownLayout {
    targetUtc: string | null | undefined;
    /**
     * Kesin tarih yok: sayacin yerinde "tarih bekleniyor" plakasi cizilir (bos kutular). Tarih
     * kesinlesince sunucu canli sayaci gonderir. Bos ve targetUtc de bossa duzenleyici ornegi cizilir.
     */
    pending?: { year: number | null } | null;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    style: string;
    accent: string;
    showLabel: boolean;
}

/** Bekleme plakasinin kutulari: canli sayacin en sik gorunen dort birimi. */
const PENDING_UNITS: StoryCountdownUnit[] = ["days", "hours", "minutes", "seconds"];

const UNIT_KEYS: Record<StoryCountdownUnit, string> = {
    years: "stories.units.years",
    months: "stories.units.months",
    days: "stories.units.days",
    hours: "stories.units.hours",
    minutes: "stories.units.minutes",
    seconds: "stories.units.seconds",
};

/** Saniyede bir yeniden cizer. offsetMs: sunucu saati ile cihaz saati arasindaki fark. */
function useNow(offsetMs: number): number {
    const [now, setNow] = useState(() => Date.now() + offsetMs);

    useEffect(() => {
        let last = Math.floor((Date.now() + offsetMs) / 1000);
        setNow(Date.now() + offsetMs);
        // 250 ms: saniye degisimini en fazla ceyrek saniye gec yakalar, sekme arka plandayken sorun olmaz.
        const timer = window.setInterval(() => {
            const current = Date.now() + offsetMs;
            const second = Math.floor(current / 1000);
            if (second !== last) {
                last = second;
                setNow(current);
            }
        }, 250);
        return () => window.clearInterval(timer);
    }, [offsetMs]);

    return now;
}

/**
 * Canli geri sayim. Sahnenin (.story-stage) icinde mutlak konumlanir; x/y merkez noktasidir.
 * Olculer em: .story-unit 1em'i 10 tasarim birimine esitler, mobildeki sayilarla ayni.
 *
 * Bastaki sifir birimler cizilmez (story-logic.storyCountdown). Hedef gecince "CIKTI" hapi gelir.
 */
export function StoryCountdownView({
    layout,
    offsetMs = 0,
    className,
    elementRef,
}: {
    layout: StoryCountdownLayout;
    offsetMs?: number;
    className?: string;
    /** Duzenleyici secim kutusunu sayacin gercek olcusune gore cizer. */
    elementRef?: Ref<HTMLDivElement>;
}) {
    const t = useI18n();
    const now = useNow(offsetMs);
    const target = layout.targetUtc ? Date.parse(layout.targetUtc) : Number.NaN;
    const style = storyCountdownStyle(layout.style);
    const accent = STORY_ACCENT_COLORS[storyCountdownAccent(layout.accent)];
    const pending = layout.pending ?? null;
    // Oyun secilmeden (duzenleyici) ornek bir sure gosterilir. Oyun secildiyse ve tarih yoksa bekleme plakasi.
    const state = Number.isNaN(target) ? storyCountdown(now + 86_400_000 * 42 + 3_723_000, now) : storyCountdown(target, now);
    const done = !pending && state.done;

    const position: CSSProperties = {
        left: `${layout.x * 100}%`,
        top: `${layout.y * 100}%`,
        transform: `translate(-50%, -50%) rotate(${layout.rotation}deg) scale(${layout.scale})`,
    };

    return (
        <div
            ref={elementRef}
            className={cn("story-unit pointer-events-none absolute w-max select-none", brandFont.className, className)}
            style={position}
            aria-hidden="true"
        >
            <div className="flex flex-col items-center gap-[1.6em]">
                {/* Bekleme plakasinda etiket her zaman cizilir: bos kutular tek basina bir sey anlatmaz. */}
                {(layout.showLabel && !done) || pending ? (
                    <div className="flex items-center gap-[1em] rounded-full bg-black/45 px-[2em] py-[0.9em]">
                        <span className="size-[1.2em] rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 1.2em ${accent}` }} />
                        <span className="text-[2.6em] leading-none tracking-[0.16em] whitespace-nowrap text-white">
                            {pending
                                ? pending.year
                                    ? t("stories.pendingYear", { year: pending.year })
                                    : t("stories.pending")
                                : t("stories.countdownLabel")}
                        </span>
                    </div>
                ) : null}

                {done ? (
                    <div
                        className="rounded-full px-[5em] py-[2em] shadow-[0_1em_4em_rgba(0,0,0,0.45)]"
                        style={{ backgroundColor: accent, color: accent === "#FFFFFF" ? "#14101F" : "#FFFFFF" }}
                    >
                        <span className="block text-[7.2em] leading-none tracking-[0.04em]">{t("stories.released")}</span>
                    </div>
                ) : (
                    <div className={cn("flex", style === "glass" ? "items-stretch gap-[1.4em]" : "items-start gap-[1.2em]")}>
                        {(pending ? PENDING_UNITS.map((unit) => ({ unit, text: "--" })) : state.parts.map((part) => ({ unit: part.unit, text: storyPad(part.value) }))).map(
                            (part, index) => (
                                <div key={part.unit} className="flex items-start gap-[1.2em]">
                                    {index > 0 && style === "neon" ? (
                                        <span className="text-[8em] leading-[1.1] opacity-70" style={{ color: accent }}>
                                            :
                                        </span>
                                    ) : null}
                                    {index > 0 && style === "minimal" ? <span className="mt-[1em] h-[9em] w-[0.2em] rounded-full bg-white/45" /> : null}
                                    <CountdownTile text={part.text} dim={!!pending} label={t(UNIT_KEYS[part.unit])} style={style} accent={accent} />
                                </div>
                            ),
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

function CountdownTile({ text, dim, label, style, accent }: { text: string; dim: boolean; label: string; style: string; accent: string }) {
    const digits = text.split("");

    const digitStyle: CSSProperties =
        style === "neon"
            ? { color: accent, textShadow: `0 0 0.1em ${accent}, 0 0 0.42em ${accent}, 0 0.06em 0.3em rgba(0,0,0,0.6)` }
            : style === "minimal"
              ? { color: "#FFFFFF", textShadow: "0 0.05em 0.22em rgba(0,0,0,0.6)" }
              : { color: "#FFFFFF" };

    return (
        <div
            className={cn(
                "flex flex-col items-center",
                style === "glass" &&
                    "min-w-[13em] rounded-[2.4em] border border-white/25 bg-[rgba(20,16,31,0.62)] px-[1.6em] pt-[1.6em] pb-[1.3em] shadow-[0_1.2em_4em_rgba(0,0,0,0.4),inset_0_0.15em_0_rgba(255,255,255,0.22)]",
                style !== "glass" && "min-w-[10em]",
            )}
        >
            <span className={cn("flex text-[9.6em] leading-none tabular-nums", dim && "opacity-45")} style={digitStyle}>
                {digits.map((digit, index) => (
                    // key rakamin kendisi: rakam degisince span yeniden kurulur ve kayarak girer.
                    <span key={`${index}-${digit}`} className="story-digit">
                        {digit}
                    </span>
                ))}
            </span>
            <span
                className="mt-[0.5em] text-[2em] leading-none tracking-[0.18em]"
                style={{ color: style === "glass" ? accent : "rgba(255,255,255,0.86)", textShadow: style === "glass" ? undefined : "0 0.1em 0.4em rgba(0,0,0,0.7)" }}
            >
                {label}
            </span>
        </div>
    );
}
