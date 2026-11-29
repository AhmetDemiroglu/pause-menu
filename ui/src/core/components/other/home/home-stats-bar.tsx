"use client";

import Link from "next/link";
import { SiteStats } from "@/models/home/home.model";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { RollingNumber } from "@core/components/base/rolling-number";
import { cn } from "@/core/lib/utils";

interface HomeStatsBarProps {
    stats: SiteStats;
}

/**
 * Skor seridi: ikon, renkli rozet ve nabiz noktasi yok; agirlik sayida. Gidilecek sayfasi olan
 * sayilar baglantidir. Sayilar canli gelir (useSiteStats), artinca haneler doner.
 */
export default function HomeStatsBar({ stats }: HomeStatsBarProps) {
    const locale = useCurrentLocale();
    const t = useI18n();
    const items: { key: string; value: number; label: string; href?: string }[] = [
        { key: "games", value: stats.totalGames, label: t("home.stats.games"), href: "/discover" },
        { key: "users", value: stats.totalUsers, label: t("home.stats.users") },
        { key: "reviews", value: stats.totalReviews, label: t("home.stats.reviews") },
        { key: "lists", value: stats.totalLists, label: t("home.stats.lists"), href: "/lists" },
        { key: "bots", value: stats.totalAiAgents, label: t("home.stats.bots"), href: "/ai-bots" },
    ];

    const cellClass = "flex min-w-0 flex-1 flex-col items-center justify-center px-1 py-3 sm:flex-row sm:items-baseline sm:gap-2 sm:px-4 sm:py-3.5";

    return (
        <div className="flex items-stretch divide-x divide-border/60 border-y border-border/60">
            {items.map((item) => {
                const content = (
                    <>
                        <RollingNumber value={item.value} className="text-base font-extrabold tracking-tight text-foreground sm:text-xl" />
                        <span className="max-w-full truncate text-[11px] text-muted-foreground sm:text-[13px]">{item.label}</span>
                    </>
                );
                return item.href ? (
                    <Link key={item.key} href={buildLocalizedPathname(item.href, locale)} className={cn(cellClass, "transition-colors hover:bg-foreground/[0.04]")}>
                        {content}
                    </Link>
                ) : (
                    <div key={item.key} className={cellClass}>
                        {content}
                    </div>
                );
            })}
        </div>
    );
}
