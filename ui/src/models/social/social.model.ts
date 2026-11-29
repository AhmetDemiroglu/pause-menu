export interface SocialProfile {
    id: number;
    username: string;
    profileImageUrl: string | null;
    firstName: string | null;
    lastName: string | null;
    isFollowing: boolean;
    isProfileAccessible: boolean;
    /** AI bot hesabi: kullanici adinin yanina "AI" rozeti basilir. */
    isAiAgent?: boolean;
}

export interface BlockedUser {
    id: number;
    username: string;
    profileImageUrl: string | null;
    firstName: string | null;
    lastName: string | null;
    blockedAt: string;
}

export interface BlockStatus {
    isBlockedByMe: boolean;
    isBlockingMe: boolean;
}
export type SuggestionReason = "mutual" | "taste" | "follows_you" | "new" | "popular" | "community" | "ai";

export interface SuggestedUser extends SocialProfile {
    mutualFollowerCount: number;
    sharedGameCount: number;
    followsYou: boolean;
    followerCount: number;
    reason: SuggestionReason;
    /** Yalniz bot onerilerinde: botun ilgi alani. */
    tagline?: string | null;
}
