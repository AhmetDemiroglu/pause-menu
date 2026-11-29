"use client";

import { useCurrentLocale } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import "./rolling-number.css";

const DIGITS = "0123456789";

/**
 * Skor tabelasi gibi donen sayi. Her hane 0-9 seridi; deger degisince serit yeni haneye kayar,
 * yani canli gelen artis gorulur. Haneler sagdan sayilir: 999 -> 1.000 gecisinde birler yerinde kalir.
 * Ekran okuyucu ve arama motoru duz sayiyi okur.
 */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
    const locale = useCurrentLocale();
    const text = value.toLocaleString(locale === "tr" ? "tr-TR" : "en-US");

    return (
        <span className={cn("rn", className)}>
            <span className="sr-only">{text}</span>
            <span aria-hidden className="rn-face">
                {Array.from(text).map((char, index) => {
                    const key = text.length - index;
                    const digit = DIGITS.indexOf(char);
                    return digit < 0 ? (
                        <span key={key}>{char}</span>
                    ) : (
                        <span key={key} className="rn-slot">
                            <span className="rn-reel" style={{ "--d": digit, "--k": key } as React.CSSProperties}>
                                {Array.from(DIGITS).map((n) => (
                                    <span key={n}>{n}</span>
                                ))}
                            </span>
                        </span>
                    );
                })}
            </span>
        </span>
    );
}
