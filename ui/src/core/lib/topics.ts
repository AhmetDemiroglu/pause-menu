import type { TrendingTopic } from "@/models/topic/topic.model";

/** Konu sayfasinin yolu (locale oneki cagiran tarafta eklenir). */
export const topicPath = (topic: Pick<TrendingTopic, "kind" | "key">): string =>
    `/topics/${topic.kind}/${encodeURIComponent(topic.key)}`;
