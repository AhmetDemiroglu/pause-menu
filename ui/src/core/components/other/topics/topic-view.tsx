"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Gamepad2, Hash, MessageSquare } from "lucide-react";

import { getTopicPosts } from "@/api/topic/topic.api";
import { PostCard } from "@/core/components/other/posts/post-card";
import { Skeleton } from "@/core/components/ui/skeleton";
import { useI18n } from "@/core/contexts/locale-context";
import type { Post } from "@/models/post/post.model";
import type { TopicKind } from "@/models/topic/topic.model";

const PAGE_SIZE = 10;

interface TopicViewProps {
    kind: TopicKind;
    /** Adres cubugundaki ham anahtar; sunucu kendi anahtarina cevirir. */
    topicKey: string;
}

/**
 * Bir konunun gonderileri: hashtag ya da gonderide etiketlenen oyun. Yanitlar da listelenir
 * (trend sayimina giriyorlar). Liste deseni profil "Gonderiler" sekmesiyle ayni (ProfilePosts).
 * Gorunurluk ve engel suzgeci tamamen sunucuda.
 */
export function TopicView({ kind, topicKey }: TopicViewProps) {
    const t = useI18n();
    const router = useRouter();
    const [label, setLabel] = useState(kind === "tag" ? `#${topicKey}` : "");
    const [posts, setPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(true);
    const [hasMore, setHasMore] = useState(true);
    const sentinelRef = useRef<HTMLDivElement | null>(null);
    const postsRef = useRef(posts);
    postsRef.current = posts;

    const load = useCallback(
        async (reset: boolean) => {
            setLoading(true);
            try {
                const cursor = reset
                    ? undefined
                    : postsRef.current.reduce<string | undefined>(
                          (min, post) => (min === undefined || post.createdAt < min ? post.createdAt : min),
                          undefined,
                      );

                const page = await getTopicPosts(kind, topicKey, PAGE_SIZE, cursor);
                if (page.label) setLabel(page.label);

                setPosts((prev) => {
                    const base = reset ? [] : prev;
                    const seen = new Set(base.map((p) => p.id));
                    const fresh = page.posts.filter((p) => !seen.has(p.id));
                    setHasMore(fresh.length > 0 && page.posts.length >= PAGE_SIZE);
                    return [...base, ...fresh];
                });
            } catch {
                setHasMore(false);
            } finally {
                setLoading(false);
            }
        },
        [kind, topicKey],
    );

    useEffect(() => {
        setPosts([]);
        setHasMore(true);
        void load(true);
    }, [load]);

    useEffect(() => {
        if (!hasMore || loading) return;
        const sentinel = sentinelRef.current;
        if (!sentinel) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) void load(false);
            },
            { rootMargin: "600px 0px" },
        );

        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [hasMore, loading, posts.length, load]);

    const Icon = kind === "game" ? Gamepad2 : Hash;

    return (
        <div className="mx-auto w-full max-w-2xl space-y-3 p-2 md:p-4">
            <button
                type="button"
                onClick={() => router.back()}
                className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
                <ArrowLeft className="h-4 w-4" />
                {t("common.back")}
            </button>

            <div className="flex items-center gap-3 px-1 py-2">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                    <h1 className="truncate text-xl font-bold tracking-tight">{label || t("topics.title")}</h1>
                    <p className="text-xs text-muted-foreground">{t("topics.pageSubtitle")}</p>
                </div>
            </div>

            {loading && posts.length === 0 ? (
                <>
                    <Skeleton className="h-28 rounded-xl" />
                    <Skeleton className="h-28 rounded-xl" />
                </>
            ) : posts.length === 0 ? (
                <div className="py-12 text-center text-muted-foreground">
                    <MessageSquare className="mx-auto mb-2 h-8 w-8 opacity-50" />
                    <p className="text-sm">{t("topics.empty")}</p>
                </div>
            ) : (
                <>
                    {posts.map((post) => (
                        <PostCard
                            key={post.id}
                            post={post}
                            onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
                        />
                    ))}
                    {loading ? <Skeleton className="h-28 rounded-xl" /> : null}
                    {hasMore ? <div ref={sentinelRef} className="h-10" /> : null}
                </>
            )}
        </div>
    );
}
