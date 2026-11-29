"use client";

import { SiteStats } from "@/models/home/home.model";
import { useI18n } from "@/core/contexts/locale-context";
import { useSiteStats } from "@/core/hooks/use-site-stats";
import { RollingNumber } from "@core/components/base/rolling-number";

/** Giris kartindaki tek satirlik secki: katalog, topluluk, liste. Sayilar canlidir (useSiteStats). */
export function AuthStats({ initial }: { initial: SiteStats | null }) {
    const t = useI18n();
    const stats = useSiteStats(initial);
    // Sayi gelene kadar satir yer tutar: kart boyu degisirse ucan logo yanlis yere inerdi.
    if (!stats) return <p aria-hidden className="mt-2.5 text-[13px] leading-[1.15]">&nbsp;</p>;

    const items = [
        { value: stats.totalGames, label: t("auth.stats.games") },
        { value: stats.totalUsers, label: t("auth.stats.players") },
        { value: stats.totalLists, label: t("auth.stats.lists") },
    ];

    return (
        <p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 text-[13px] text-muted-foreground/85">
            {items.map((item, index) => (
                <span key={item.label} className="inline-flex items-center gap-2">
                    {index > 0 ? <span aria-hidden className="h-[3px] w-[3px] rounded-full bg-current opacity-60" /> : null}
                    <span className="inline-flex items-baseline gap-1">
                        <RollingNumber value={item.value} />
                        {item.label}
                    </span>
                </span>
            ))}
        </p>
    );
}
