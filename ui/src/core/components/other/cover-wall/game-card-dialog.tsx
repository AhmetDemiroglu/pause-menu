"use client";

import Link from "next/link";
import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays } from "lucide-react";
import { gameApi } from "@/api/gaming/game.api";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { Button } from "@/core/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/core/components/ui/dialog";
import { Skeleton } from "@/core/components/ui/skeleton";
import { PlatformIcons } from "@core/components/other/platform-icons";
import { ScoreBadge } from "@core/components/other/score-badge";
import { coverUrl, coverUrlLarge, type CoverWallGame } from "./cover-wall.data";

/** Aciklama kaynaklardan HTML/markdown kirintisiyla gelebiliyor; kartta duz metin gosterilir. */
const toPlainText = (value: string) => value.replace(/<[^>]+>/g, " ").replace(/#{2,}/g, " ").replace(/\s+/g, " ").trim();

interface GameCardDialogProps {
    game: CoverWallGame | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/**
 * Kapak duvarindan acilan oyun karti: kapak, kunye, puanlar, kisa aciklama ve oyun sayfasina gecis.
 * Kapak ve ad seckiden aninda gelir, gerisi acilinca istenir. Oyun sayfasiyla ayni sorgu anahtari:
 * "Oyun sayfasi" dugmesine basinca veri yeniden beklenmez.
 */
export function GameCardDialog({ game, open, onOpenChange }: GameCardDialogProps) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const tiltRef = useRef<HTMLDivElement>(null);

    const { data, isLoading } = useQuery({
        queryKey: ["game", game?.slug],
        queryFn: () => gameApi.getById(game!.slug),
        enabled: open && !!game,
        staleTime: 10 * 60 * 1000,
        retry: false,
    });

    if (!game) return null;

    const description = data ? toPlainText((locale === "tr" ? data.descriptionTr || data.description : data.description || data.descriptionTr) ?? "") : "";
    const genres = data?.genres?.slice(0, 3) ?? [];
    const studio = data?.developers?.[0]?.name ?? data?.publishers?.[0]?.name;
    const scores = data
        ? ([
              ["metacritic", data.metacritic],
              ["igdb", data.igdbRating],
              ["rawg", data.rating],
              ["gghub", data.gghubRating],
          ] as const)
        : [];
    const visibleScores = scores.filter(([, score]) => typeof score === "number" && score > 0);

    const handleTilt = (event: React.PointerEvent) => {
        const node = tiltRef.current;
        if (!node || event.pointerType !== "mouse") return;
        const rect = node.getBoundingClientRect();
        const x = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
        const y = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1);
        node.style.setProperty("--rx", `${(0.5 - y) * 14}deg`);
        node.style.setProperty("--ry", `${(x - 0.5) * 16}deg`);
        node.style.setProperty("--gx", `${x * 100}%`);
        node.style.setProperty("--gy", `${y * 100}%`);
    };

    const resetTilt = () => {
        tiltRef.current?.style.setProperty("--rx", "0deg");
        tiltRef.current?.style.setProperty("--ry", "0deg");
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* Pencere body'ye tasinir; koyu sahnenin renk belirtecleri icin dark burada da verilir. */}
            <DialogContent
                size="lg"
                className="dark gap-0 overflow-hidden rounded-3xl border-white/10 bg-[#120d1c] p-0 text-foreground shadow-2xl outline-none lg:max-w-[760px]"
                // Ilk odak kapatma dugmesine dusup halka ciziyordu; odak pencerenin kendisine verilir.
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement).focus();
                }}
                onPointerMove={handleTilt}
                onPointerLeave={resetTilt}
            >
                {/* Kapagin bulanik yansimasi: kartin isigi oyunun kendi renginden gelir. */}
                <div
                    aria-hidden
                    className="pointer-events-none absolute -inset-16 scale-110 bg-cover bg-center opacity-35 blur-3xl saturate-150"
                    style={{ backgroundImage: `url("${coverUrl(game.cover)}")` }}
                />
                <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#120d1c]/55 via-[#120d1c]/80 to-[#120d1c]" />

                <div className="relative flex max-h-[min(88dvh,640px)] flex-col gap-5 overflow-y-auto p-5 sm:flex-row sm:gap-7 sm:p-7">
                    <div className="mx-auto w-40 shrink-0 [perspective:900px] sm:mx-0 sm:w-60">
                        <div
                            ref={tiltRef}
                            className="relative aspect-[2/3] overflow-hidden rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.6)] ring-1 ring-white/15 transition-transform duration-200 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))]"
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={coverUrlLarge(game.cover)} alt={game.name} width={480} height={720} className="h-full w-full object-cover" />
                            <div
                                aria-hidden
                                className="pointer-events-none absolute inset-0 mix-blend-soft-light"
                                style={{ background: "radial-gradient(circle at var(--gx,30%) var(--gy,10%), rgba(255,255,255,.85), transparent 55%)" }}
                            />
                        </div>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col">
                        <DialogTitle className="pr-8 text-center text-2xl font-extrabold leading-tight tracking-tight sm:text-left sm:text-[1.7rem]">{game.name}</DialogTitle>
                        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground sm:justify-start">
                            {game.year ? (
                                <span className="inline-flex items-center gap-1.5 tabular-nums">
                                    <CalendarDays className="h-3.5 w-3.5" />
                                    {game.year}
                                </span>
                            ) : null}
                            {studio ? <span className="max-w-[14rem] truncate">{studio}</span> : null}
                            {data?.platforms?.length ? <PlatformIcons platforms={data.platforms} /> : null}
                        </div>

                        {isLoading ? (
                            <div className="mt-5 space-y-3">
                                <Skeleton className="h-6 w-44 rounded-full" />
                                <Skeleton className="h-12 w-full rounded-xl" />
                                <Skeleton className="h-20 w-full rounded-xl" />
                            </div>
                        ) : (
                            <>
                                {genres.length ? (
                                    <div className="mt-4 flex flex-wrap justify-center gap-1.5 sm:justify-start">
                                        {genres.map((genre) => (
                                            <span key={genre.slug} className="rounded-full bg-white/[0.07] px-3 py-1 text-xs font-medium text-foreground/85">
                                                {genre.name}
                                            </span>
                                        ))}
                                    </div>
                                ) : null}
                                {visibleScores.length ? (
                                    <div className="mt-5 flex justify-center gap-5 sm:justify-start">
                                        {visibleScores.map(([type, score]) => (
                                            <ScoreBadge key={type} type={type} score={score} />
                                        ))}
                                    </div>
                                ) : null}
                                {description ? <p className="mt-5 line-clamp-5 text-sm leading-relaxed text-foreground/75">{description}</p> : null}
                            </>
                        )}
                        <DialogDescription className="sr-only">{t("auth.wall.cardDescription", { name: game.name })}</DialogDescription>

                        <div className="mt-6 sm:mt-auto sm:pt-6">
                            <Button asChild size="lg" className="h-11 w-full rounded-xl font-semibold sm:w-auto sm:px-6">
                                <Link href={buildLocalizedPathname(`/games/${game.slug}`, locale)}>
                                    {t("auth.wall.openGame")}
                                    <ArrowRight className="h-4 w-4" />
                                </Link>
                            </Button>
                        </div>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
