"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, ChevronRight } from "lucide-react";

import { getMyProfile } from "@/api/profile/profile.api";
import { AuthGuard } from "@/core/components/base/auth-guard";
import { APP_SCROLL_ID } from "@/core/components/base/topbar-motion";
import { AiInteractionSetting } from "@/core/components/other/ai-interaction-setting";
import { ChangePasswordCard } from "@/core/components/other/change-password-card";
import { DangerZone } from "@/core/components/other/danger-zone";
import { PrivacySettingsForm } from "@/core/components/other/privacy-settings-form";
import { ProfileEditForm } from "@/core/components/other/profile-edit-form";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/core/components/ui/alert-dialog";
import { Button } from "@/core/components/ui/button";
import { Skeleton } from "@/core/components/ui/skeleton";
import { useI18n } from "@/core/contexts/locale-context";
import { useLocalizedHref } from "@/core/hooks/use-localized-href";
import { cn } from "@/core/lib/utils";
import { AppearanceSettings } from "./appearance-settings";
import { isSettingsSection, SETTINGS_SECTIONS, type SettingsSection } from "./sections";
import { SettingsOverview } from "./settings-overview";

/**
 * Ayarlar: solda kategoriler, sagda secilen bolum. Telefonda once liste gorunur, bolum secilince
 * listenin yerini alir. Acik bolum adreste durur (?section=), geri tusu ve baglantilar calisir.
 */
export function SettingsView() {
    const t = useI18n();
    const router = useRouter();
    const localizeHref = useLocalizedHref();
    const param = useSearchParams().get("section");
    const selected: SettingsSection | null = isSettingsSection(param) ? param : null;
    const section = selected ?? "overview";

    const { data, isError, refetch } = useQuery({ queryKey: ["my-profile"], queryFn: getMyProfile });

    // Kaydedilmemis degisiklik varken baska bolume gecis sorulur.
    const dirtyRef = useRef(false);
    const [pendingHref, setPendingHref] = useState<string | null>(null);

    const base = localizeHref("/profile");
    const hrefOf = (key: SettingsSection) => `${base}?section=${key}`;

    useEffect(() => {
        dirtyRef.current = false;
        document.getElementById(APP_SCROLL_ID)?.scrollTo({ top: 0 });
    }, [param]);

    const guardLeave = (href: string) => (event: React.MouseEvent) => {
        if (!dirtyRef.current) return;
        event.preventDefault();
        setPendingHref(href);
    };

    const links = [
        { href: localizeHref("/my-reports"), label: t("nav.myReports") },
        { href: localizeHref("/support"), label: t("footer.support") },
    ];

    return (
        <AuthGuard>
            <div className="container mx-auto max-w-[1600px] p-4 md:p-6">
                <header className={cn("mb-5", selected && "hidden md:block")}>
                    <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t("profilePage.title")}</h1>
                    <p className="mt-1 text-sm text-muted-foreground md:text-base">{t("profilePage.description")}</p>
                </header>

                <div className="overflow-clip rounded-2xl border bg-card text-card-foreground shadow-sm md:grid md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)]">
                    <nav aria-label={t("profilePage.title")} className={cn("md:block md:border-r", selected && "hidden")}>
                        <div className="py-2 md:sticky md:top-0">
                            <ul>
                                {SETTINGS_SECTIONS.map(({ key, icon: Icon }) => {
                                    const active = key === section;
                                    return (
                                        <li key={key}>
                                            <Link
                                                href={hrefOf(key)}
                                                scroll={false}
                                                onClick={guardLeave(hrefOf(key))}
                                                aria-current={active ? "page" : undefined}
                                                className={cn(
                                                    "group relative flex items-center gap-3.5 px-5 py-3 transition-colors hover:bg-accent/50",
                                                    active && "md:bg-accent/70 md:hover:bg-accent/70",
                                                )}
                                            >
                                                {active ? <span className="absolute inset-y-0 right-0 hidden w-[3px] bg-primary md:block" /> : null}
                                                <Icon className={cn("size-5 shrink-0 text-muted-foreground", active && "md:text-primary")} aria-hidden />
                                                <span className="min-w-0 flex-1">
                                                    <span className={cn("block text-sm font-medium", active && "md:font-semibold")}>
                                                        {t(`settings.sections.${key}.title`)}
                                                    </span>
                                                    <span className="block truncate text-xs text-muted-foreground">{t(`settings.sections.${key}.hint`)}</span>
                                                </span>
                                                <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden />
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                            <div className="mx-5 my-2 border-t" />
                            <ul>
                                {links.map((link) => (
                                    <li key={link.href}>
                                        <Link
                                            href={link.href}
                                            onClick={guardLeave(link.href)}
                                            className="flex items-center justify-between px-5 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                                        >
                                            {link.label}
                                            <ArrowUpRight className="size-4" aria-hidden />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </nav>

                    <section aria-labelledby="settings-section-title" className={cn("min-w-0 md:block md:min-h-[34rem]", !selected && "hidden")}>
                        <div className="flex items-start gap-2 border-b px-4 py-4 md:px-8 md:py-5">
                            <Button asChild variant="ghost" size="icon" className="-ml-2 shrink-0 md:hidden">
                                <Link href={base} scroll={false} onClick={guardLeave(base)} aria-label={t("common.back")}>
                                    <ArrowLeft className="size-5" />
                                </Link>
                            </Button>
                            <div className="min-w-0">
                                <h2 id="settings-section-title" className="text-lg font-semibold md:text-xl">
                                    {t(`settings.sections.${section}.title`)}
                                </h2>
                                <p className="mt-0.5 text-sm text-muted-foreground">{t(`settings.sections.${section}.description`)}</p>
                            </div>
                        </div>

                        <div className="p-4 md:p-8">
                            {data ? (
                                section === "overview" ? (
                                    <SettingsOverview profile={data} hrefOf={hrefOf} />
                                ) : section === "profile" || section === "contact" ? (
                                    <ProfileEditForm
                                        key={section}
                                        section={section}
                                        initialData={data}
                                        onDirtyChange={(dirty) => {
                                            dirtyRef.current = dirty;
                                        }}
                                    />
                                ) : section === "privacy" ? (
                                    <PrivacySettingsForm initialData={data} />
                                ) : section === "ai" ? (
                                    <AiInteractionSetting className="max-w-4xl" />
                                ) : section === "security" ? (
                                    <ChangePasswordCard />
                                ) : section === "appearance" ? (
                                    <AppearanceSettings />
                                ) : (
                                    <DangerZone />
                                )
                            ) : isError ? (
                                <div className="py-10 text-center">
                                    <p className="text-sm text-muted-foreground">{t("profilePage.errorDescription")}</p>
                                    <Button variant="outline" className="mt-4 cursor-pointer" onClick={() => void refetch()}>
                                        {t("common.tryAgain")}
                                    </Button>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <Skeleton className="h-32 w-full rounded-xl" />
                                    <Skeleton className="h-24 w-full rounded-xl" />
                                    <Skeleton className="h-24 w-full rounded-xl" />
                                </div>
                            )}
                        </div>
                    </section>
                </div>
            </div>

            <AlertDialog open={pendingHref !== null} onOpenChange={(open) => !open && setPendingHref(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("settings.unsaved.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("settings.unsaved.description")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="cursor-pointer">{t("settings.unsaved.stay")}</AlertDialogCancel>
                        <AlertDialogAction
                            className="cursor-pointer"
                            onClick={() => {
                                dirtyRef.current = false;
                                if (pendingHref) router.push(pendingHref, { scroll: false });
                            }}
                        >
                            {t("settings.unsaved.leave")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AuthGuard>
    );
}
