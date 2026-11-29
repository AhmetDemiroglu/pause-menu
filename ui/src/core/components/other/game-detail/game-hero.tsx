import { Game } from "@/models/gaming/game.model";
import { trackAction } from "@/core/lib/site-analytics";
import React, { useState } from "react";
import { PlatformIcons } from "@/core/components/other/platform-icons";
import { Calendar, Plus, Gift, Share2, Loader2, Trash2 } from "lucide-react";
import { GameRatingBar } from "./game-rating-bar";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { checkWishlistStatus, toggleWishlist } from "@/api/list/list.api";
import { toast } from "sonner";
import { useAuth } from "@/core/hooks/use-auth";
import { GameAddToListDialog } from "./game-add-to-list-dialog";
import { getMyReview } from "@/api/review/review.api";
import { FavoriteButton } from "./favorite-button";
import { AdminGameRefreshButton } from "./admin-game-refresh-button";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { getDateLocaleCode } from "@/i18n/config";
import placeHolder2 from "@core/assets/placeholder2.png";
import { getGameImageUrl, getImageUrl } from "@/core/lib/get-image-url";
import { cn } from "@/core/lib/utils";

interface GameHeroProps {
    game: Game;
    onOpenReviewModal: () => void;
    /** Oyun henuz cikmadi: puan cubugu kilit metnini gosterir. */
    reviewLocked?: boolean;
}

/** Uzun adlar ("The Witcher 2: Assassins of Kings Enhanced Edition") gorselin ustune tasmadan sigar. */
const titleSize = (name: string) => {
    if (name.length > 34) return "text-[1.7rem] md:text-4xl xl:text-[2.75rem]";
    if (name.length > 15) return "text-3xl md:text-5xl xl:text-[3.4rem]";
    return "text-4xl md:text-6xl xl:text-7xl";
};

export const GameHero = ({ game, onOpenReviewModal, reviewLocked = false }: GameHeroProps) => {
    const t = useI18n();
    const locale = useCurrentLocale();
    const { isAuthenticated, user } = useAuth();
    const queryClient = useQueryClient();
    const isAdmin = user?.role === "Admin";
    const [isListDialogOpen, setIsListDialogOpen] = useState(false);

    const { data: wishlistStatus, isLoading: isStatusLoading } = useQuery({
        queryKey: ["wishlist-status", game.id],
        queryFn: () => checkWishlistStatus(game.id),
        enabled: !!isAuthenticated,
    });

    const { mutate: mutateWishlist, isPending: isWishlistLoading } = useMutation({
        mutationFn: () => toggleWishlist(game.rawgId),
        onSuccess: (data) => {
            trackAction(data.isAdded ? "wishlist_add" : "wishlist_remove");
            queryClient.setQueryData(["wishlist-status", game.id], { isInWishlist: data.isAdded });

            toast.success(data.message, {
                description: data.isAdded ? t("reviewList.wishlistAdded") : t("reviewList.wishlistRemoved"),
            });
        },
        onError: () => {
            toast.error(t("reviewList.wishlistErrorTitle"), {
                description: t("reviewList.wishlistErrorDescription"),
            });
        },
    });

    const { data: myReview } = useQuery({
        queryKey: ["my-review", game.rawgId],
        queryFn: () => getMyReview(game.rawgId),
        enabled: !!isAuthenticated,
        retry: false,
    });

    const isAdded = wishlistStatus?.isInWishlist ?? false;
    const isButtonLoading = isStatusLoading || isWishlistLoading;
    const handleWishlistClick = () => {
        if (!isAuthenticated) {
            toast.error(t("reviewList.wishlistLoginTitle"), { description: t("reviewList.wishlistLoginDescription") });
            return;
        }
        mutateWishlist();
    };

    const handleShare = async () => {
        const url = window.location.href;
        try {
            await navigator.clipboard.writeText(url);
            toast.success(t("reviewList.shareSuccessTitle"), { description: t("reviewList.shareSuccessDescription") });
        } catch {
            toast.error(t("reviewList.shareErrorTitle"));
        }
    };

    // Yalniz gercek gorsel yardimcidan gecer: placeholder yolu yardimciya girerse API adresi onune eklenirdi.
    const heroSrc = getImageUrl(game.backgroundImage);
    // RAWG gorseli uc boyda sunulur: gorsel artik yatay bir alan dolduruyor (telefonda ustte serit, genis
    // ekranda sagdaki %70), eski tam yukseklik kirpmasindaki bulaniklik kalmadi.
    const isRawg = !!heroSrc && getGameImageUrl(game.backgroundImage, 1280) !== heroSrc;

    // Tarih arayuz dilinde: Ingilizce sayfada "14 Mart 2024" yaziyordu.
    const releaseDate = game.released ? new Date(game.released).toLocaleDateString(getDateLocaleCode(locale), { month: "long", day: "numeric", year: "numeric" }) : null;
    const studio = game.developers?.[0]?.name ?? game.publishers?.[0]?.name;
    const genres = game.genres?.slice(0, 3) ?? [];

    // Duzen: yazi ve dugmeler koyu duz zeminde, gorsel ayri alanda. Genis ekranda gorsel sagda durur ve
    // sola dogru zemine karisir; telefonda ustte serittir, altina dogru karisir. Yazi gorselin yalniz
    // karismis kenarina deger. Onceki hali tam genislik gorsel + karartmaydi: yukseklik ~900 px'i buluyor, dugmeler ve
    // puan cubugu ekranin altinda kaliyordu. Aciklama kaldirildi: hemen altta "Hakkinda" ayni metni verir.
    // Yuzey her iki temada koyu (ana sayfa hero-slider ile ayni #0D0915), acik temada da okunur.
    return (
        <div className="relative isolate w-full overflow-hidden rounded-3xl border border-white/5 bg-[#0D0915] shadow-xl dark:bg-card">
            {/*
             * Hero gorseli sayfanin LCP ogesi: <img> + fetchPriority=high.
             * /placeholder-game.jpg diye bir dosya yoktu (404); yedek gorsel diger kartlarla ayni.
             */}
            <div className="relative aspect-video w-full [mask-image:linear-gradient(to_bottom,black_55%,transparent)] md:absolute md:inset-y-0 md:right-0 md:-z-10 md:aspect-auto md:w-[72%] md:[mask-image:linear-gradient(to_right,transparent,rgba(0,0,0,0.35)_28%,black_62%)]">
                <img
                    src={heroSrc ?? placeHolder2.src}
                    srcSet={
                        isRawg
                            ? `${getGameImageUrl(game.backgroundImage, 640)} 640w, ${getGameImageUrl(game.backgroundImage, 1280)} 1280w, ${getGameImageUrl(game.backgroundImage, 1920)} 1920w`
                            : undefined
                    }
                    sizes="(max-width: 767px) 100vw, 1100px"
                    alt=""
                    fetchPriority="high"
                    loading="eager"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover object-[50%_22%]"
                />
                {/* Sag alttaki puan kartinin altinda gorsel hafif koyulur; ust yari dokunulmadan kalir. */}
                <div aria-hidden className="absolute inset-x-0 bottom-0 hidden h-1/2 bg-linear-to-t from-[#0D0915]/75 to-transparent md:block dark:from-card/75" />
            </div>

            <div className="relative -mt-16 flex flex-col gap-6 px-5 pb-6 md:mt-0 md:min-h-[400px] md:justify-end md:px-9 md:pb-9 md:pt-16 lg:px-11 xl:min-h-[430px]">
                <div className="md:max-w-[62%]">
                    <h1 className={cn("text-balance font-black leading-[1.02] tracking-tight text-white", titleSize(game.name))}>{game.name}</h1>

                    <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/75">
                        {releaseDate ? (
                            <span className="inline-flex items-center gap-1.5">
                                <Calendar size={15} className="text-white/55" aria-hidden />
                                {releaseDate}
                            </span>
                        ) : null}
                        {studio ? <span className="max-w-[16rem] truncate">{studio}</span> : null}
                        {game.platforms?.length ? (
                            <span className="[&_svg]:text-white/75">
                                <PlatformIcons platforms={game.platforms} />
                            </span>
                        ) : null}
                    </div>

                    {genres.length ? (
                        <div className="mt-3.5 flex flex-wrap gap-1.5">
                            {genres.map((genre) => (
                                <span key={genre.slug} className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/85">
                                    {genre.name}
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>

                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                    <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-stretch">
                        <button
                            onClick={() => {
                                if (!isAuthenticated) {
                                    toast.error(t("reviewList.loginRequired"));
                                    return;
                                }
                                setIsListDialogOpen(true);
                            }}
                            className="group flex h-14 cursor-pointer items-center gap-3 rounded-xl bg-white pl-3.5 pr-5 text-black transition-all hover:bg-zinc-200 active:scale-95"
                        >
                            <div className="bg-black text-white p-1 rounded-full group-hover:rotate-90 transition-transform">
                                <Plus size={20} strokeWidth={3} />
                            </div>
                            <div className="flex flex-col items-start leading-none">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">{t("reviewList.addAction")}</span>
                                <span className="mt-1 text-base font-bold">{t("reviewList.selectList")}</span>
                            </div>
                        </button>

                        <button
                            onClick={handleWishlistClick}
                            disabled={isButtonLoading}
                            className={`flex h-14 cursor-pointer items-center gap-3 rounded-xl border px-5 transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                                isAdded
                                    ? "border-red-500/50 bg-red-950/70 text-red-300 backdrop-blur-md hover:bg-red-900/70"
                                    : "border-white/15 bg-[#0D0915]/60 text-white backdrop-blur-md hover:border-white/25 hover:bg-white/15"
                            }`}
                        >
                            {isButtonLoading ? (
                                <Loader2 size={20} className="animate-spin text-zinc-400" />
                            ) : isAdded ? (
                                <Trash2 size={20} className="text-red-400" />
                            ) : (
                                <Gift size={20} className="text-pink-500" />
                            )}

                            <div className="flex flex-col items-start leading-none">
                                <span className={`text-[10px] font-bold uppercase tracking-wider ${isAdded ? "text-red-300" : "text-white/65"}`}>
                                    {isAdded ? t("reviewList.removeAction") : t("reviewList.addAction")}
                                </span>
                                <span className="text-base font-bold mt-1">{t("reviewList.wishlistName")}</span>
                            </div>
                        </button>

                        <FavoriteButton gameId={game.rawgId} className="h-12 w-full border-white/15 sm:h-14 sm:w-14 bg-[#0D0915]/60 hover:border-white/25 hover:bg-white/15" />
                        <button
                            type="button"
                            onClick={handleShare}
                            aria-label={t("common.share")}
                            title={t("common.share")}
                            className="flex h-12 w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 sm:h-14 sm:w-14 bg-[#0D0915]/60 text-white backdrop-blur-md transition-all hover:border-white/25 hover:bg-white/15"
                        >
                            <Share2 size={20} aria-hidden />
                        </button>

                        {isAdmin && !game.metacritic && (
                            <div className="flex h-14 w-14 items-center justify-center bg-red-500/10 text-red-500 border border-red-500/20 rounded-xl hover:bg-red-500/20 hover:border-red-500/30 transition-all cursor-pointer backdrop-blur-md">
                                <AdminGameRefreshButton gameId={game.id} />
                            </div>
                        )}
                    </div>

                    <div className="w-full rounded-2xl border border-white/10 bg-[#0D0915]/75 p-4 backdrop-blur-md md:max-w-md lg:w-[380px] lg:shrink-0 dark:bg-black/45">
                        <GameRatingBar rating={game.gghubRating || 0} onRateClick={onOpenReviewModal} actionLabel={reviewLocked ? t("reviewList.rateLocked") : myReview ? t("reviewList.rateEdit") : t("reviewList.ratePrompt")} />
                    </div>
                </div>
                <GameAddToListDialog isOpen={isListDialogOpen} onClose={() => setIsListDialogOpen(false)} gameId={game.rawgId} />
            </div>
        </div>
    );
};
