"use client";

import { useState } from "react";
import { Activity, ActivityType } from "@/models/activity/activity.model";
import { Star, List as ListIcon, UserPlus, ArrowDown, MessageSquare, Repeat2 } from "lucide-react";
import Link from "next/link";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import "dayjs/locale/tr";
import { Avatar, AvatarFallback, AvatarImage } from "@/core/components/ui/avatar";
import { getImageUrl } from "@/core/lib/get-image-url";
import placeholderGame from "@/core/assets/placeholder.png";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { PostText } from "@/core/components/base/post-text";

dayjs.extend(relativeTime);

interface ActivityFeedProps {
    activities: Activity[];
}

export default function ActivityFeed({ activities }: ActivityFeedProps) {
    const t = useI18n();
    const locale = useCurrentLocale();
    dayjs.locale(locale === "tr" ? "tr" : "en");

    const [visibleCount, setVisibleCount] = useState(5);

    if (!activities || activities.length === 0) {
        return <div className="text-center py-10 text-muted-foreground text-sm">{t("profile.activityFeed.noActivity")}</div>;
    }

    const visibleActivities = activities.slice(0, visibleCount);
    const hasMore = visibleCount < activities.length;

    return (
        <div className="relative space-y-6 pb-0">
            {visibleActivities.map((activity) => (
                <div key={`${activity.type}-${activity.id}`} className="relative pl-6 border-l border-border/50 last:border-0 pb-0 last:pb-0 group">
                    <div className="absolute -left-2.5 top-0 h-5 w-5 rounded-full border-4 border-background bg-muted-foreground/30 group-hover:bg-primary group-hover:scale-110 transition-all" />
                    <div className="flex flex-col gap-2">
                        <div className="text-sm text-muted-foreground">
                            <span className="text-xs font-medium bg-muted px-1.5 py-0.5 rounded text-foreground mr-2">{dayjs(activity.occurredAt).fromNow()}</span>

                            {activity.type === ActivityType.Review && activity.reviewData && (
                                <span>
                                    <span className="font-semibold text-foreground">{activity.reviewData.game.name}</span> {t("profile.activityFeed.reviewText")}
                                </span>
                            )}
                            {activity.type === ActivityType.ListCreated && activity.listData && (
                                <span>
                                    <span className="font-semibold text-foreground">{activity.listData.name}</span> {t("profile.activityFeed.listText")}
                                </span>
                            )}
                            {activity.type === ActivityType.FollowUser && activity.followData && (
                                <span>
                                    <span className="font-semibold text-foreground">@{activity.followData.username}</span> {t("profile.activityFeed.followText")}
                                </span>
                            )}
                            {activity.type === ActivityType.Post && activity.postData && <span>{t("profile.activityFeed.postText")}</span>}
                            {activity.type === ActivityType.Repost && activity.postData?.repostOf && (
                                <span>{t("profile.activityFeed.repostText", { username: activity.postData.repostOf.author.username })}</span>
                            )}
                        </div>

                        {activity.type === ActivityType.Review && activity.reviewData && (
                            <Link
                                href={buildLocalizedPathname(`/games/${activity.reviewData.game.slug}#review-${activity.reviewData.reviewId}`, locale)}
                                className="flex gap-4 p-3 rounded-lg border bg-card/50 hover:bg-card hover:border-primary/30 transition-all group/card"
                            >
                                <div className="shrink-0 w-12 h-16 bg-muted rounded overflow-hidden relative">
                                    <img src={activity.reviewData.game.coverImage || activity.reviewData.game.backgroundImage || placeholderGame.src} className="w-full h-full object-cover" alt="" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                        <span className="font-bold text-sm">{activity.reviewData.rating}/10</span>
                                    </div>
                                    <p className="text-sm text-foreground/80 line-clamp-2 italic">"{activity.reviewData.contentSnippet}"</p>
                                </div>
                            </Link>
                        )}

                        {activity.type === ActivityType.ListCreated && activity.listData && (
                            <Link
                                href={buildLocalizedPathname(`/lists/${activity.listData.listId}`, locale)}
                                className="flex items-center gap-4 p-3 rounded-lg border bg-card/50 hover:bg-card hover:border-primary/30 transition-all"
                            >
                                <div className="shrink-0 h-12 w-12 bg-muted rounded flex items-center justify-center">
                                    <ListIcon className="h-5 w-5 text-muted-foreground" />
                                </div>
                                <div>
                                    <h4 className="font-semibold text-sm">{activity.listData.name}</h4>
                                    <p className="text-xs text-muted-foreground">
                                        {activity.listData.gameCount} {t("profile.activityFeed.gamesLabel")}
                                    </p>
                                </div>
                            </Link>
                        )}

                        {activity.type === ActivityType.FollowUser && activity.followData && (
                            <Link
                                href={buildLocalizedPathname(`/profiles/${activity.followData.username}`, locale)}
                                className="flex items-center gap-3 p-3 rounded-lg border bg-card/50 hover:bg-card hover:border-primary/30 transition-all w-fit"
                            >
                                <Avatar className="h-8 w-8">
                                    <AvatarImage src={getImageUrl(activity.followData.profileImageUrl)} />
                                    <AvatarFallback>{activity.followData.username[0]}</AvatarFallback>
                                </Avatar>
                                <span className="font-medium text-sm">@{activity.followData.username}</span>
                                <UserPlus className="h-4 w-4 text-muted-foreground ml-2" />
                            </Link>
                        )}

                        {(activity.type === ActivityType.Post || activity.type === ActivityType.Repost) &&
                            activity.postData &&
                            (() => {
                                // Repost kartinda gorunen icerik kaynak gonderidir (PostCard ile ayni kural).
                                const isRepost = activity.type === ActivityType.Repost;
                                const subject = activity.postData.repostOf ?? activity.postData;
                                // Video gonderisinde kapak da images[0] olarak gelir.
                                const thumb = subject.images[0]?.url;
                                const mediaLabel = subject.video
                                    ? t("profile.activityFeed.postVideo")
                                    : subject.images.length > 0
                                      ? t("profile.activityFeed.postImage")
                                      : subject.poll
                                        ? t("profile.activityFeed.postPoll")
                                        : null;
                                const Icon = isRepost ? Repeat2 : MessageSquare;

                                return (
                                    <Link
                                        href={buildLocalizedPathname(`/posts/${subject.id}`, locale)}
                                        className="flex items-center gap-4 p-3 rounded-lg border bg-card/50 hover:bg-card hover:border-primary/30 transition-all"
                                    >
                                        <div className="shrink-0 h-12 w-12 bg-muted rounded overflow-hidden flex items-center justify-center">
                                            {thumb ? (
                                                <img src={getImageUrl(thumb) ?? thumb} className="w-full h-full object-cover" alt="" />
                                            ) : (
                                                <Icon className="h-5 w-5 text-muted-foreground" />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            {subject.content ? (
                                                <PostText
                                                    text={subject.content}
                                                    mentions={subject.mentions}
                                                    linkify={false}
                                                    className="text-sm text-foreground/80 line-clamp-2 break-words"
                                                />
                                            ) : null}
                                            {mediaLabel ? (
                                                <p className={subject.content ? "mt-1 text-xs text-muted-foreground" : "text-sm text-muted-foreground"}>
                                                    {mediaLabel}
                                                </p>
                                            ) : null}
                                        </div>
                                    </Link>
                                );
                            })()}
                    </div>
                </div>
            ))}

            {hasMore && (
                <>
                    <div className="absolute bottom-0 left-0 right-0 h-36 bg-linear-to-t from-background via-background/45 to-background/0 pointer-events-none z-10" />
                    <div className="relative z-20 flex flex-col items-center gap-3 pt-4 -mt-16 pb-2">
                        <span className="text-xs text-muted-foreground font-medium">
                            {t("profile.activityFeed.moreLabel", { count: activities.length - visibleCount })}
                        </span>
                        <button
                            onClick={() => setVisibleCount((prev) => prev + 5)}
                            className="group relative cursor-pointer outline-none"
                            aria-label={t("profile.activityFeed.moreAria")}
                        >
                            <div className="absolute inset-0 bg-primary/20 blur-xl rounded-full animate-pulse" />
                            <div className="relative w-5 h-5 rounded-full border-2 border-primary/40 hover:border-primary bg-background/80 backdrop-blur-sm flex items-center justify-center transition-all duration-300 animate-bounce hover:animate-none group-hover:shadow-lg group-hover:shadow-primary/25">
                                <ArrowDown className="h-3 w-3 text-primary" />
                            </div>
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
