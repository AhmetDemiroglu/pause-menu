import { getGameReviews, voteReview, deleteReview, updateReview } from "@/api/review/review.api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare, Plus, Search, SortAsc } from "lucide-react";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Review } from "@/models/review/review.model";
import { ReviewCard } from "./review-card";
import { useAuth } from "@/core/hooks/use-auth";
import { Input } from "@core/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@core/components/ui/select";
import { useI18n } from "@/core/contexts/locale-context";

interface ReviewListProps {
    gameId: number;
    gameName: string;
    gameSlug: string;
    /** Sunucuda anonim cekilen incelemeler (page.tsx): ilk HTML'de cizilir. */
    initialReviews?: Review[] | null;
    /** Oyunun puanina giren inceleme sayisi (GameDto.gghubRatingCount). Listeyle farki gizli incelemelerdir. */
    ratingCount?: number;
    onAddReview?: () => void;
    /** Oyun henuz cikmadi: inceleme yazma dugmeleri gizlenir. */
    reviewLocked?: boolean;
}

export const ReviewList = ({ gameId, gameName, gameSlug, initialReviews = null, ratingCount = 0, onAddReview, reviewLocked = false }: ReviewListProps) => {
    const queryClient = useQueryClient();
    const t = useI18n();
    const { isAuthenticated } = useAuth();
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState("newest");

    const { data: reviews, isLoading } = useQuery({
        queryKey: ["game-reviews", gameId],
        queryFn: () => getGameReviews(gameId),
        initialData: initialReviews ?? undefined,
        // Sayfa CDN'de onbellekli (next.config.ts headers): sunucu verisi gunlerce eski olabilir, acilista tazelenir.
        initialDataUpdatedAt: 0,
    });

    // Sunucu verisi anonimdir: kullanicinin kendi oyu (currentUserVote) icinde yok. Kimlik
    // cozulunce bir kez tazelenir; anonim ziyaretci sunucu verisiyle kalir, ek istek atmaz.
    useEffect(() => {
        if (isAuthenticated && initialReviews) {
            queryClient.invalidateQueries({ queryKey: ["game-reviews", gameId] });
        }
    }, [isAuthenticated, initialReviews, gameId, queryClient]);

    const { mutate: submitVote } = useMutation({
        mutationFn: ({ reviewId, value }: { reviewId: number; value: number }) => voteReview(reviewId, { value }),
        onSuccess: () => {
            toast.success(t("reviewList.voteSuccess"));
        },
    });

    const { mutate: mutateDelete } = useMutation({
        mutationFn: (reviewId: number) => deleteReview(reviewId),
        onSuccess: () => {
            toast.success(t("reviewList.deleteSuccess"));
            queryClient.invalidateQueries({ queryKey: ["game-reviews", gameId] });
            queryClient.invalidateQueries({ queryKey: ["game", gameSlug] });
            queryClient.invalidateQueries({ queryKey: ["game", gameId.toString()] });
            queryClient.invalidateQueries({ queryKey: ["my-review", gameId] });
        },
        onError: () => toast.error(t("reviewList.deleteError")),
    });

    const { mutate: mutateUpdate } = useMutation({
        mutationFn: ({ id, content }: { id: number; content: string }) => updateReview(id, { content, rating: 0 }),
        onSuccess: () => {
            toast.success(t("reviewList.updateSuccess"));
            queryClient.invalidateQueries({ queryKey: ["game-reviews", gameId] });
        },
        onError: () => toast.error(t("reviewList.updateError")),
    });

    const filteredReviews = React.useMemo(() => {
        if (!reviews) return [];
        let result = [...reviews];

        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            result = result.filter((r) => r.content.toLowerCase().includes(query) || r.user.username.toLowerCase().includes(query));
        }

        switch (sortBy) {
            case "newest":
                result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                break;
            case "helpful":
                result.sort((a, b) => (b.voteScore || 0) - (a.voteScore || 0));
                break;
            case "highest":
                result.sort((a, b) => b.rating - a.rating);
                break;
            case "lowest":
                result.sort((a, b) => a.rating - b.rating);
                break;
        }

        return result;
    }, [reviews, searchQuery, sortBy]);

    // Puana giren ama listede olmayan incelemeler: yazarin profili gizli ya da aranizda engel var
    // (kural: backend GameScore.Counts). Puan bot incelemelerini saymaz, listeden de botlar dusulur.
    // Oyun ve liste ayri isteklerle tazelendigi icin kisa sureli fark eksiye dusmesin. Liste gelmediyse
    // (yukleniyor ya da hata) sayi hesaplanmaz: aksi halde butun puan "gizli" gorunur.
    const hiddenCount = reviews ? Math.max(0, ratingCount - reviews.filter((r) => !r.user.isAiAgent).length) : 0;

    const handleDelete = (id: number) => mutateDelete(id);
    const handleUpdate = (id: number, content: string) => {
        const originalReview = reviews?.find((r) => r.id === id);
        if (originalReview) {
            updateReview(id, { rating: originalReview.rating, content }).then(() => {
                toast.success(t("reviewList.updateSaved"));
                queryClient.invalidateQueries({ queryKey: ["game-reviews", gameId] });
            });
        }
    };

    const handleVote = (reviewId: number, value: number) => {
        if (!isAuthenticated) {
            toast.error(t("reviewList.loginRequired"));
            return;
        }
        submitVote({ reviewId, value });
    };

    if (isLoading) {
        return (
            <div className="flex justify-center py-12">
                <Loader2 size={32} className="animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!reviews || reviews.length === 0) {
        return (
            <div className="bg-muted/30 border border-border rounded-xl p-12 text-center flex flex-col items-center">
                <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4">
                    <MessageSquare size={32} className="text-muted-foreground" />
                </div>
                <h3 className="text-xl font-bold text-foreground mb-2">{t(hiddenCount > 0 ? "reviewList.emptyHiddenTitle" : "reviewList.emptyTitle")}</h3>
                <p className="text-muted-foreground max-w-md mx-auto mb-6">
                    <span className="font-semibold text-foreground">
                        {hiddenCount > 0
                            ? t("reviewList.emptyHiddenDescription", { gameName, count: hiddenCount })
                            : t(reviewLocked ? "reviewList.emptyLockedDescription" : "reviewList.emptyDescription", { gameName })}
                    </span>
                </p>
                {reviewLocked ? null : (
                    <button onClick={onAddReview} className="px-6 py-2.5 bg-primary text-primary-foreground rounded-lg font-bold hover:bg-primary/90 transition-all flex items-center gap-2 cursor-pointer">
                        <MessageSquare size={18} />
                        {t(hiddenCount > 0 ? "reviewList.write" : "reviewList.writeFirst")}
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <h3 className="text-2xl font-bold text-foreground flex items-center gap-3">
                        {t("reviewList.title")}
                        <span className="text-sm font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{filteredReviews.length}</span>
                    </h3>

                    {reviewLocked ? null : (
                        <button onClick={onAddReview} className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer">
                            <Plus size={14} /> {t("reviewList.write")}
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input placeholder={t("reviewList.searchPlaceholder")} className="pl-9 bg-card/50" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                    </div>

                    <Select value={sortBy} onValueChange={setSortBy}>
                        <SelectTrigger aria-label={t("reviewList.sortPlaceholder")} className="w-[180px] bg-card/50">
                            <div className="flex items-center gap-2">
                                <SortAsc className="h-4 w-4 text-muted-foreground" />
                                <SelectValue placeholder={t("reviewList.sortPlaceholder")} />
                            </div>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="newest">{t("reviewList.sortNewest")}</SelectItem>
                            <SelectItem value="helpful">{t("reviewList.sortHelpful")}</SelectItem>
                            <SelectItem value="highest">{t("reviewList.sortHighest")}</SelectItem>
                            <SelectItem value="lowest">{t("reviewList.sortLowest")}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            <div className="grid gap-6">
                {filteredReviews.length > 0 ? (
                    filteredReviews.map((review) => <ReviewCard key={review.id} review={review} onVote={handleVote} onDelete={handleDelete} onUpdate={handleUpdate} />)
                ) : (
                    <div className="text-center py-12 text-muted-foreground">{searchQuery ? t("reviewList.noResults") : t("reviewList.empty")}</div>
                )}
            </div>

            {hiddenCount > 0 && !searchQuery ? <p className="text-center text-sm text-muted-foreground">{t("reviewList.hiddenNote", { count: hiddenCount })}</p> : null}
        </div>
    );
};
