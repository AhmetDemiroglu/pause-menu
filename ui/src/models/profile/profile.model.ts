import { PostReplyPermissionSetting, PostVisibilitySetting } from "@/models/post/post.model";

export interface Profile {
    id: number;
    username: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    bio: string | null;
    profileImageUrl: string | null;
    headerImageUrl: string | null;
    dateOfBirth: Date | null;
    createdAt: string;
    status: string | null;
    phoneNumber: string | null;
    profileVisibility: number;
    messageSetting: number;
    postVisibility: number;
    postReplyPermission: number;
    isEmailPublic: boolean;
    isPhoneNumberPublic: boolean;
    isDateOfBirthPublic: boolean;
    /** Kendi profili: "AI hesaplarla etkilesim" ayari (yalnizca acik riza ile acilir). */
    allowAiInteraction?: boolean;
    /** Son AI etkilesim onayinin zamani (acikken). */
    aiConsentAt?: string | null;
    /** Kendi AI etkilesim engeli: null (serbest) | "needsBirthDate" | "underage" | "consentRequired". */
    aiInteractionBlockReason?: AiInteractionBlockReason | null;
    /** Acik etkilesimin sinirlari (yalnizca kendi profili). Eski sunucuda gelmez. */
    aiMessageLevel?: AiInteractionLevel | null;
    aiReplyLevel?: AiInteractionLevel | null;
    aiFollowEnabled?: boolean | null;
    aiLikeEnabled?: boolean | null;
}

/** Botlar bir kanalda ne zaman yazabilir (sunucu AiInteractionLevel aynasi). */
export enum AiInteractionLevel {
    Anytime = 0,
    OnlyWhenIStart = 1,
    Off = 2,
}

/** PUT /profile/me/ai-preferences. Gonderilmeyen alan degismez. */
export interface AiPreferencesDto {
    messageLevel?: AiInteractionLevel;
    replyLevel?: AiInteractionLevel;
    allowFollow?: boolean;
    allowLike?: boolean;
}

/** Sunucu AiInteractionBlockReasons aynasi. */
export type AiInteractionBlockReason = "needsBirthDate" | "underage" | "consentRequired" | "loginRequired";

/** PUT /profile/me/ai-interaction: YALNIZCA kapatir (allow=false). Acmak icin giveAiConsent. */
export interface UpdateAiInteractionDto {
    allow: false;
    source?: "web";
}

/**
 * POST /profile/me/ai-consent. Sunucu AiConsentTexts.CurrentVersion ile ayni surum gonderilir.
 * Dogum tarihi profilde yoksa "yyyy-MM-dd" olarak gelir; 18 yas alti reddedilir.
 */
export interface AiConsentDto {
    accept: true;
    textVersion: string;
    source: "web";
    dateOfBirth?: string | null;
}

/** Riza metninin surumu. Metin anlamca degisirse backend AiConsentTexts ile birlikte guncellenir. */
export const AI_CONSENT_VERSION = "2026-09-29";

/**
 * PUT /profile/me govdesinin TAMAMI. Sunucu (ProfileService.UpdateProfileAsync) alanlari
 * KOSULSUZ atar, yani gonderilmeyen alan null'a duser ve VERI SILINIR. Bu yuzden alanlarin
 * hicbiri opsiyonel degil: bir alani unutmak derleme hatasi vermeli, sessiz veri kaybi degil.
 */
export interface ProfileForUpdate {
    firstName: string | null;
    lastName: string | null;
    bio: string | null;
    status: string | null;
    phoneNumber: string | null;
    dateOfBirth: Date | string | null;
    isEmailPublic: boolean;
    isPhoneNumberPublic: boolean;
    isDateOfBirthPublic: boolean;
    profileImageUrl: string | null;
}

/**
 * Kutlama sayfasinin verisi. GET /profile/me/birthday, YALNIZCA token sahibinin kendisi.
 * Endpoint kullanici kimligi ALMAZ, dolayisiyla baskasinin sayfasi cagrilamaz.
 */
export interface Birthday {
    displayName: string;
    username: string;
    profileImageUrl: string | null;
    /** "yyyy-MM-dd". En son gerceklesen dogum gunu, sunucuda Istanbul saatiyle hesaplanir. */
    celebrationDate: string;
    isToday: boolean;
}

export enum ProfileVisibilitySetting {
    Public = 0,
    Followers = 1,
    Private = 2,
}

export enum MessagePrivacySetting {
    Everyone = 0,
    Following = 1,
    None = 2,
}

export interface UpdateProfileVisibilityDto {
    newVisibility: ProfileVisibilitySetting;
}

export interface UpdateMessageSettingDto {
    newSetting: MessagePrivacySetting;
}

export interface UpdatePostVisibilityDto {
    newVisibility: PostVisibilitySetting;
}

export interface UpdatePostReplyPermissionDto {
    newPermission: PostReplyPermissionSetting;
}

export interface PublicProfile {
    id: number;
    username: string;
    email: string | null;
    firstName: string | null;
    lastName: string | null;
    bio: string | null;
    profileImageUrl: string | null;
    headerImageUrl: string | null;
    /** Baskasinin profilinde DAIMA null: dogum yili sunucudan hic cikmaz. */
    dateOfBirth: string | null;
    /** Yalnizca gun/ay, "MM-dd". Dogum tarihi herkese acik degilse null. */
    birthdayMonthDay: string | null;
    createdAt: string;
    status: string | null;
    phoneNumber: string | null;
    isEmailPublic: boolean;
    isPhoneNumberPublic: boolean;
    profileVisibility: number;
    isDateOfBirthPublic: boolean;
    messageSetting: number;
    isFollowing?: boolean;
    isFollowedBy?: boolean;
    followerCount?: number;
    followingCount?: number;
    isBlockedByMe?: boolean;
    isBlockingMe?: boolean;
    reviewCount?: number;
    listCount?: number;
    /** Okuyucunun gorebildigi kok gonderi sayisi; 0 ise Gonderiler sekmesi cizilmez. */
    postCount?: number;
    /** AI bot hesabi ("AI" rozeti). */
    isAiAgent?: boolean;
    /**
     * Profil bir AI botuysa: GORUNTULEYENIN botla etkilesim engeli (null = mesaj atabilir).
     * Mesaj butonu buna gore pasif olur ve aciklama notu gosterilir.
     */
    aiInteractionBlockReason?: AiInteractionBlockReason | null;
}
