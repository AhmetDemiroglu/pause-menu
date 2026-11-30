import { axiosInstance } from "@core/lib/axios";
import type { HashtagSuggestion, TopicKind, TopicPosts, TrendingTopic } from "@/models/topic/topic.model";

export const getTrendingTopics = (): Promise<TrendingTopic[]> =>
    axiosInstance.get<TrendingTopic[]>("/topics/trending").then((r) => r.data);

/** Konu gonderileri (yanitlar dahil). Akisla ayni cursor modeli: eldeki en eski createdAt. */
export const getTopicPosts = (kind: TopicKind, key: string, limit = 20, cursor?: string): Promise<TopicPosts> => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return axiosInstance
        .get<TopicPosts>(`/topics/${kind}/${encodeURIComponent(key)}/posts?${params.toString()}`)
        .then((r) => r.data);
};

export const suggestHashtags = (query: string): Promise<HashtagSuggestion[]> =>
    axiosInstance
        .get<HashtagSuggestion[]>("/topics/hashtags/suggest", { params: { q: query } })
        .then((r) => r.data);
