import { ListVisibilitySetting } from "@/models/list/list.model";
import { ReportStatus } from "@/models/report/report.model";
export interface DashboardStats {
    totalUsers: number;
    bannedUsers: number;
    pendingReports: number;
    totalLists: number;
    totalReviews: number;
    /** Sahte (seed) hesaplar; totalUsers ve totalReviews bunlari ICERMEZ. */
    seededUsers: number;
    seededReviews: number;
}
export interface UserFilterParams {
    page?: number;
    pageSize?: number;
    searchTerm?: string;
    statusFilter?: "All" | "Active" | "Banned";
    sortBy?: string;
    sortDirection?: "asc" | "desc";
    [key: string]: any;
}

export interface AdminUserSummary {
    id: number;
    username: string;
    email: string;
    role: string;
    isBanned: boolean;
    isEmailVerified: boolean;
    createdAt: string;
    profileImageUrl: string | null;
}
export interface AdminUserDetails {
    id: number;
    username: string;
    email: string;
    role: string;
    createdAt: string;
    updatedAt: string;
    firstName: string | null;
    lastName: string | null;
    bio: string | null;
    profileImageUrl: string | null;
    dateOfBirth: string | null;
    isEmailVerified: boolean;
    isBanned: boolean;
    bannedAt: string | null;
    banReason: string | null;
}
export interface BanUserRequest {
    reason: string;
}
export interface ChangeRoleRequest {
    newRole: "Admin" | "User";
}
export interface AdminReport {
    reportId: number;
    entityType: string;
    entityId: number;
    reason: string;
    status: ReportStatus;
    reportedAt: string;
    reporterId: number;
    reporterUsername: string;
}
export interface UpdateReportStatusRequest {
    newStatus: ReportStatus;
}
export interface RecentReview {
    id: number;
    username: string;
    userProfileImageUrl: string | null;
    gameName: string;
    gameId: number;
    rating: number;
    createdAt: string;
    rawgId: number;
    slug: string;
}

export interface AdminUserListSummary {
    id: number;
    name: string;
    visibility: ListVisibilitySetting;
    followerCount: number;
    gameCount: number;
    averageRating: number;
    createdAt: string;
}
export interface AdminReviewSummary {
    id: number;
    gameName: string;
    gameId: number;
    rating: number;
    content: string;
    createdAt: string;
    rawgId: number;
    slug: string;
}
export interface AdminCommentSummary {
    id: number;
    listName: string;
    listId: number;
    contentPreview: string;
    fullContent: string;
    visibility: ListVisibilitySetting;
    createdAt: string;
}
/** Admin panelinde kullanicinin gonderi ozeti. Metin COZULMUS gelir (token degil). */
export interface AdminPostSummary {
    id: number;
    contentPreview: string | null;
    fullContent: string | null;
    createdAt: string;
    likeCount: number;
    replyCount: number;
    repostCount: number;
    imageCount: number;
    hasPoll: boolean;
    imageUrls: string[];
    videoUrl: string | null;
    videoPosterUrl: string | null;
    parentPostId: number | null;
    repostOfPostId: number | null;
}
export interface AdminUserReportSummary {
    reportId: number;
    entityType: string;
    entityId: number;
    reason: string;
    status: ReportStatus;
    reportedAt: string;
}
export interface UserFilterParams {
    page?: number;
    pageSize?: number;
    searchTerm?: string;
    statusFilter?: "All" | "Active" | "Banned";
    sortBy?: string;
    sortDirection?: "asc" | "desc";
    startDate?: Date;
    endDate?: Date;
}

export interface ReportFilterParams {
    page?: number;
    pageSize?: number;
    searchTerm?: string;
    statusFilter?: ReportStatus;
    entityTypeFilter?: string;
    sortBy?: string;
    sortDirection?: "asc" | "desc";
    startDate?: Date;
    endDate?: Date;
}

export interface ReportResponseRequest {
    response: string;
}

export interface AdminReportDetail {
    id: number;
    entityType: string;
    entityId: number;
    reason: string;
    status: ReportStatus;
    reportedAt: string;
    adminResponse: string | null;
    resolvedAt: string | null;
    reporterId: number;
    reporterUsername: string;
    reporterProfileImage: string | null;
    reportedContent: string;
    reportedEntityTitle: string;
    /** Yalniz "Post" raporlarinda dolu. */
    reportedImageUrls: string[];
    reportedVideoUrl: string | null;
    reportedVideoPosterUrl: string | null;
    accusedUserId: number;
    accusedUsername: string;
    accusedProfileImage: string | null;
}
