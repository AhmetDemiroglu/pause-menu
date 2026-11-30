"use client";

import Image from "next/image";
import Link from "next/link";
import { Crown, Flame, Gamepad2, Hash, MessagesSquare, Star, Trophy } from "lucide-react";
import { HomeGame, LeaderboardUser } from "@/models/home/home.model";
import type { TrendingTopic } from "@/models/topic/topic.model";
import { topicPath } from "@/core/lib/topics";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { getGameImageUrl, getImageUrl } from "@/core/lib/get-image-url";
import { Avatar, AvatarFallback, AvatarImage } from "@/core/components/ui/avatar";

interface HomeRightSidebarProps {
    trending: HomeGame[];
    leaders: LeaderboardUser[];
    /** "Neler konusuluyor?": bossa kart HIC cizilmez (bos tablo gosterilmez). */
    topics?: TrendingTopic[];
    /** Canli katalog sayisi (useSiteStats). */
    totalGames?: number;
}

/** Uc kart ayni sutunda: her biri en fazla bes satir, sutun kucuk ekranda da kaymadan sigsin. */
const ROWS = 5;

export default function HomeRightSidebar({ trending, leaders, topics = [], totalGames }: HomeRightSidebarProps) {
    const locale = useCurrentLocale();
    const t = useI18n();

    return (
        <div className="space-y-6">
            <div>
                <div className="mb-3 flex items-center gap-2">
                    <Flame className="h-4 w-4 text-orange-500" />
                    <h3 className="text-sm font-bold tracking-tight">{t("home.trendingTitle")}</h3>
                </div>
                <div className="space-y-2">
                    {trending.slice(0, ROWS).map((game, index) => (
                        <Link
                            href={buildLocalizedPathname(`/games/${game.slug || game.rawgId}`, locale)}
                            key={game.id}
                            className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50"
                        >
                            <span className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold ${index < 3 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                                {index + 1}
                            </span>
                            <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded">
                                <Image
                                    src={getGameImageUrl(game.backgroundImage, 420) || "/assets/placeholder-game.jpg"}
                                    alt={game.name}
                                    fill
                                    className="object-cover"
                                    sizes="32px"
                                    // priority/eager YOK: bu sütun mobilde tamamen gizli
                                    // (hidden xl:block). İkisi de <link rel="preload"> ürettiği
                                    // için mobilde hiç görünmeyen 8 görsel LCP ile yarışıyordu.
                                />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold transition-colors group-hover:text-primary">{game.name}</p>
                                <div className="mt-0.5 flex items-center gap-1">
                                    <Star className="h-2.5 w-2.5 fill-yellow-500 text-yellow-500" />
                                    <span className="text-[10px] text-muted-foreground">{game.gghubRating > 0 ? game.gghubRating.toFixed(1) : "-"}</span>
                                    {game.gghubRatingCount > 0 ? <span className="text-[10px] text-muted-foreground">({game.gghubRatingCount})</span> : null}
                                </div>
                            </div>
                        </Link>
                    ))}
                    {trending.length === 0 ? <p className="py-4 text-center text-xs text-muted-foreground">{t("home.trendingEmpty")}</p> : null}
                </div>
            </div>

            <div>
                <div className="mb-3 flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-yellow-500" />
                    <h3 className="text-sm font-bold tracking-tight">{t("home.leaderboardTitle")}</h3>
                    <Link
                        href={buildLocalizedPathname("/levels-and-badges", locale) + "#leaderboard"}
                        className="ml-auto text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
                    >
                        {t("gamification.seeAll")}
                    </Link>
                </div>
                <div className="space-y-1">
                    {leaders.slice(0, ROWS).map((user, index) => (
                        <Link href={buildLocalizedPathname(`/profiles/${user.username}`, locale)} key={user.userId}>
                            <div className="group flex items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-muted/50">
                                <div className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                                    index === 0 ? "bg-yellow-500 text-black" : index === 1 ? "bg-gray-300 text-black" : index === 2 ? "bg-amber-700 text-white" : "bg-muted text-muted-foreground"
                                }`}>
                                    {index === 0 ? <Crown className="h-2.5 w-2.5" /> : index + 1}
                                </div>
                                <Avatar className="h-7 w-7 border border-border transition-colors group-hover:border-primary">
                                    {/* size=48 bilerek: mobil şerit (HomeMobileRails) aynı 10 avatarı
                                        48 px isteğiyle çekiyor ve iki bileşen de her viewport'ta
                                        mount ediliyor (yalnızca CSS ile gizleniyor). Aynı genişliği
                                        kullanınca tarayıcı tek istek yapıyor, 28 px yerine 48 px
                                        inmesinin maliyeti ise WebP'te birkaç yüz bayt. */}
                                    <AvatarImage src={getImageUrl(user.profileImageUrl) || ""} size={48} alt={user.username} className="object-cover" />
                                    <AvatarFallback className="text-[10px]">{user.username.substring(0, 2).toUpperCase()}</AvatarFallback>
                                </Avatar>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold transition-colors group-hover:text-primary">{user.username}</p>
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-[10px] font-medium text-muted-foreground">
                                            {t("home.levelShort")} {user.level}
                                        </span>
                                        <span className="text-[10px] font-medium text-primary">{user.xp.toLocaleString(locale === "tr" ? "tr-TR" : "en-US")} XP</span>
                                    </div>
                                </div>
                            </div>
                        </Link>
                    ))}
                    {leaders.length === 0 ? <p className="py-4 text-center text-xs text-muted-foreground">{t("home.leaderboardEmpty")}</p> : null}
                </div>
            </div>

            {topics.length > 0 ? (
                <div>
                    <div className="mb-3 flex items-center gap-2">
                        <MessagesSquare className="h-4 w-4 text-primary" />
                        <h3 className="text-sm font-bold tracking-tight">{t("home.topicsTitle")}</h3>
                    </div>
                    <div className="space-y-1">
                        {topics.slice(0, ROWS).map((topic, index) => (
                            <Link
                                href={buildLocalizedPathname(topicPath(topic), locale)}
                                key={`${topic.kind}-${topic.key}`}
                                rel="nofollow"
                                className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50"
                            >
                                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold ${index < 3 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                                    {index + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold transition-colors group-hover:text-primary">{topic.label}</p>
                                    <p className="mt-0.5 text-[10px] text-muted-foreground">{t("home.topicsPeople", { count: topic.peopleCount })}</p>
                                </div>
                                {topic.kind === "game" ? (
                                    <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                ) : (
                                    <Hash className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                )}
                            </Link>
                        ))}
                    </div>
                </div>
            ) : null}

            <Link href={buildLocalizedPathname("/discover", locale)} className="group block rounded-xl border border-border/50 bg-card/50 p-4 transition-colors hover:border-primary/30">
                <p className="text-sm font-semibold transition-colors group-hover:text-primary">{t("home.discoverTitle")}</p>
                {totalGames ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                        {t("home.discoverDescription", { count: totalGames.toLocaleString(locale === "tr" ? "tr-TR" : "en-US") })}
                    </p>
                ) : null}
            </Link>
        </div>
    );
}
