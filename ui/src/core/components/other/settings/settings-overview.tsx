"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Camera, ChevronRight, Eye, EyeOff, ImagePlus, Pencil, UserRound } from "lucide-react";

import { ProfileBannerUploader } from "@/core/components/other/profile-banner-uploader";
import { ProfilePhotoUploader } from "@/core/components/other/profile-photo-uploader";
import { Avatar, AvatarFallback, AvatarImage } from "@/core/components/ui/avatar";
import { Button } from "@/core/components/ui/button";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { useLocalizedHref } from "@/core/hooks/use-localized-href";
import { getImageUrl } from "@/core/lib/get-image-url";
import { AiInteractionLevel, type Profile } from "@/models/profile/profile.model";
import { SETTINGS_SECTIONS, type SettingsSection } from "./sections";

interface SettingsOverviewProps {
    profile: Profile;
    hrefOf: (section: SettingsSection) => string;
}

interface SummaryRow {
    label: string;
    value: string | null | undefined;
    /** Verildiyse degerin yaninda "Profilinde gorunur / Gizli" bilgisi cizilir. */
    isPublic?: boolean;
}

/** Ayarlarin ilk bolumu: kimlik karti ve her kategorinin bugunku degerleri, yaninda "Duzenle". */
export function SettingsOverview({ profile, hrefOf }: SettingsOverviewProps) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const localizeHref = useLocalizedHref();
    const [photoOpen, setPhotoOpen] = useState(false);
    const [bannerOpen, setBannerOpen] = useState(false);

    const formatDate = (value: string | Date, timeZone?: string) =>
        new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(value));

    const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    const bannerSrc = getImageUrl(profile.headerImageUrl ?? undefined);

    const visibility = [t("profilePage.public"), t("profilePage.followersOnly"), t("profilePage.onlyMe")];
    const messageSetting = [t("profilePage.everyone"), t("profilePage.followingOnly"), t("profilePage.nobody")];
    const postVisibility = [t("profilePage.everyone"), t("profilePage.followersOnly"), t("profilePage.onlyMe")];
    const postReply = [t("profilePage.everyone"), t("profilePage.myFollowers"), t("profilePage.followingOnly"), t("profilePage.nobody")];
    const level = {
        [AiInteractionLevel.Anytime]: t("ai.levelAnytime"),
        [AiInteractionLevel.OnlyWhenIStart]: t("ai.levelOnlyWhenIStart"),
        [AiInteractionLevel.Off]: t("ai.levelOff"),
    };
    const onOff = (on: boolean) => (on ? t("settings.on") : t("settings.off"));
    const aiOn = !profile.aiInteractionBlockReason && profile.allowAiInteraction === true;

    const cards: { section: SettingsSection; rows: SummaryRow[] }[] = [
        {
            section: "profile",
            rows: [
                { label: t("settings.fullName"), value: fullName },
                { label: t("profile.editForm.status"), value: profile.status },
                { label: t("profilePage.bio"), value: profile.bio },
                {
                    label: t("profilePage.dateOfBirth"),
                    value: profile.dateOfBirth ? formatDate(profile.dateOfBirth, "UTC") : null,
                    isPublic: profile.dateOfBirth ? profile.isDateOfBirthPublic : undefined,
                },
            ],
        },
        {
            section: "contact",
            rows: [
                { label: t("profilePage.email"), value: profile.email, isPublic: profile.isEmailPublic },
                {
                    label: t("profilePage.phone"),
                    value: profile.phoneNumber,
                    isPublic: profile.phoneNumber ? profile.isPhoneNumberPublic : undefined,
                },
            ],
        },
        {
            section: "privacy",
            rows: [
                { label: t("profilePage.profileVisibility"), value: visibility[profile.profileVisibility] },
                { label: t("profilePage.messageSetting"), value: messageSetting[profile.messageSetting] },
                { label: t("profilePage.postVisibility"), value: postVisibility[profile.postVisibility] },
                { label: t("profilePage.postReplyPermission"), value: postReply[profile.postReplyPermission] },
            ],
        },
        {
            section: "ai",
            rows: [
                { label: t("settings.aiStatus"), value: onOff(aiOn) },
                ...(aiOn && profile.aiMessageLevel != null && profile.aiReplyLevel != null
                    ? [
                          { label: t("settings.aiMessages"), value: level[profile.aiMessageLevel] },
                          { label: t("settings.aiReplies"), value: level[profile.aiReplyLevel] },
                          { label: t("settings.aiFollow"), value: onOff(profile.aiFollowEnabled === true) },
                          { label: t("settings.aiLike"), value: onOff(profile.aiLikeEnabled === true) },
                      ]
                    : []),
            ],
        },
    ];

    return (
        <div className="space-y-6">
            <div className="overflow-hidden rounded-xl border">
                <div className="relative h-28 w-full sm:h-36">
                    {bannerSrc ? (
                        <Image src={bannerSrc} alt={t("profile.header.bannerAlt")} fill className="object-cover" unoptimized />
                    ) : (
                        <div className="absolute inset-0 bg-gradient-to-br from-primary/30 via-purple-500/20 to-pink-500/30" />
                    )}
                    <Button
                        size="sm"
                        variant="secondary"
                        className="absolute top-3 right-3 cursor-pointer gap-2 shadow"
                        onClick={() => setBannerOpen(true)}
                    >
                        <ImagePlus className="size-4" />
                        {t("settings.changeCover")}
                    </Button>
                </div>
                <div className="flex flex-col gap-4 px-4 pb-5 sm:flex-row sm:items-end sm:justify-between md:px-6">
                    <div className="flex min-w-0 items-end gap-4">
                        <button
                            type="button"
                            onClick={() => setPhotoOpen(true)}
                            aria-label={t("profile.header.editProfilePhoto")}
                            className="group relative -mt-10 shrink-0 cursor-pointer rounded-full"
                        >
                            <Avatar className="size-24 border-4 border-card shadow-md">
                                <AvatarImage src={getImageUrl(profile.profileImageUrl ?? undefined)} size={96} alt={profile.username} />
                                <AvatarFallback className="text-3xl">{profile.username.charAt(0).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <span className="absolute right-0 bottom-1 flex size-8 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground transition-transform group-hover:scale-110">
                                <Camera className="size-4" aria-hidden />
                            </span>
                        </button>
                        <div className="min-w-0 pt-3">
                            <p className="truncate text-lg font-semibold">{fullName || profile.username}</p>
                            <p className="truncate text-sm text-muted-foreground">@{profile.username}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">{t("settings.memberSince", { date: formatDate(profile.createdAt) })}</p>
                        </div>
                    </div>
                    <Button asChild variant="outline" size="sm" className="gap-2 self-start sm:self-auto">
                        <Link href={localizeHref(`/profiles/${profile.username}`)}>
                            <UserRound className="size-4" />
                            {t("settings.viewProfile")}
                        </Link>
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
                {cards.map(({ section, rows }) => (
                    <SummaryCard key={section} section={section} href={hrefOf(section)} rows={rows} />
                ))}
            </div>

            <ul className="divide-y overflow-hidden rounded-xl border">
                {(["security", "appearance", "account"] as const).map((section) => (
                    <li key={section}>
                        <Link href={hrefOf(section)} scroll={false} className="group flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-accent/50 md:px-5">
                            <SectionIcon section={section} />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium">{t(`settings.sections.${section}.title`)}</span>
                                <span className="block text-xs text-muted-foreground">{t(`settings.sections.${section}.description`)}</span>
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden />
                        </Link>
                    </li>
                ))}
            </ul>

            <ProfilePhotoUploader isOpen={photoOpen} onClose={() => setPhotoOpen(false)} currentImageUrl={profile.profileImageUrl} username={profile.username} />
            <ProfileBannerUploader isOpen={bannerOpen} onClose={() => setBannerOpen(false)} />
        </div>
    );
}

function SectionIcon({ section }: { section: SettingsSection }) {
    const Icon = SETTINGS_SECTIONS.find((s) => s.key === section)!.icon;
    return (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Icon className="size-[1.15rem]" aria-hidden />
        </span>
    );
}

function SummaryCard({ section, href, rows }: { section: SettingsSection; href: string; rows: SummaryRow[] }) {
    const t = useI18n();
    const title = t(`settings.sections.${section}.title`);

    return (
        <div className="flex min-w-0 flex-col rounded-xl border">
            <div className="flex items-center gap-3 border-b px-4 py-3 md:px-5">
                <SectionIcon section={section} />
                <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h3>
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <Link href={href} scroll={false} aria-label={t("settings.editSection", { section: title })}>
                        <Pencil className="size-3.5" />
                        {t("settings.edit")}
                    </Link>
                </Button>
            </div>
            <dl className="flex-1 divide-y px-4 md:px-5">
                {rows.map((row) => (
                    <div key={row.label} className="grid gap-x-4 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[9.5rem_minmax(0,1fr)]">
                        <dt className="text-muted-foreground">{row.label}</dt>
                        <dd className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                            {row.value ? (
                                <span className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere]">{row.value}</span>
                            ) : (
                                <span className="text-muted-foreground/70">{t("settings.notAdded")}</span>
                            )}
                            {row.isPublic === undefined ? null : <VisibilityChip isPublic={row.isPublic} />}
                        </dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function VisibilityChip({ isPublic }: { isPublic: boolean }): ReactNode {
    const t = useI18n();
    const Icon = isPublic ? Eye : EyeOff;
    return (
        <span
            className={
                isPublic
                    ? "inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-400"
                    : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
            }
        >
            <Icon className="size-3" aria-hidden />
            {isPublic ? t("settings.visibleOnProfile") : t("settings.hiddenOnProfile")}
        </span>
    );
}
