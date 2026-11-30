import type { Post } from "@/models/post/post.model";

export type TopicKind = "tag" | "game";

/** "Neler konusuluyor?" satiri. Sunucu yeterli konu yoksa bos liste doner. */
export interface TrendingTopic {
    kind: TopicKind;
    /** Baglanti anahtari: hashtag anahtari ya da oyun kimligi. */
    key: string;
    /** Gorunen ad: "#konu" ya da oyun adi. */
    label: string;
    peopleCount: number;
    postCount: number;
}

export interface TopicPosts {
    kind: TopicKind;
    key: string;
    label: string;
    posts: Post[];
}

export interface HashtagSuggestion {
    key: string;
    display: string;
    postCount: number;
}
