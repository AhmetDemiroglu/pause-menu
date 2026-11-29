"use client";

import { LanguageSwitcher } from "@/core/components/base/language-switcher";
import { ThemeToggleButton } from "@/core/components/base/theme-toggle-button";
import { useI18n } from "@/core/contexts/locale-context";

/** Tema ve dil: kenar cubugundaki kontrollerin aynisi, ayarlarda da bulunabilsin diye. */
export function AppearanceSettings() {
    const t = useI18n();
    const rows = [
        { key: "theme", title: t("nav.theme"), hint: t("settings.themeHint"), control: <ThemeToggleButton /> },
        { key: "language", title: t("nav.language"), hint: t("settings.languageHint"), control: <LanguageSwitcher /> },
    ];

    return (
        <ul className="max-w-4xl divide-y rounded-xl border">
            {rows.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-4 px-4 py-4 md:px-5">
                    <div className="min-w-0">
                        <p className="text-sm font-medium">{row.title}</p>
                        <p className="text-xs text-muted-foreground">{row.hint}</p>
                    </div>
                    <div className="shrink-0">{row.control}</div>
                </li>
            ))}
        </ul>
    );
}
