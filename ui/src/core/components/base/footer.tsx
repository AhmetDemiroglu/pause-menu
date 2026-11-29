"use client";

import { EmailOff } from "@core/components/base/email-off";
import Link from "next/link";
import { Mail } from "lucide-react";
import { The_Girl_Next_Door } from "next/font/google";
import { FaInstagram, FaXTwitter } from "react-icons/fa6";
import { BrandLogo } from "@core/components/base/brand-logo";
import { SOCIAL_PROFILES } from "@/core/seo/site";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { APP_STORE_URL, GOOGLE_PLAY_URL } from "@/core/lib/store-links";

// Yalnızca footer'daki dekoratif slogan için. preload:false olmadan next/font bunu <head>'e
// preload olarak koyuyor ve LCP ile öncelik yarışıyordu; footer ekranın çok altında.
// latin-ext sart: yoksa Turkce ı/İ/ş/ğ glifleri yedek fonttan gelip bozuk gorunuyor.
const font = The_Girl_Next_Door({
    subsets: ["latin", "latin-ext"],
    weight: ["400"],
    display: "swap",
    preload: false,
});

export function Footer() {
    const t = useI18n();
    const locale = useCurrentLocale();

    return (
        <footer className="mt-auto border-t bg-background">
            <div className="h-full w-full">
                <div className="space-y-4">
                    <div className="mx-auto max-w-7xl px-6 pb-6 pt-10 md:px-8 lg:px-0">
                        <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:justify-between">
                            <div className="flex max-w-sm flex-col gap-4">
                                <Link href={buildLocalizedPathname("/", locale)} className="group flex w-fit cursor-pointer items-center gap-2.5">
                                    <BrandLogo className="h-5 transition-transform group-hover:scale-105" />
                                </Link>
                                <p className={`text-lg font-medium tracking-tight text-foreground/40 ${font.className}`}>{t("footer.tagline")}</p>
                                <p className="text-[11px] uppercase tracking-wide text-muted-foreground/30">{t("footer.version")}</p>
                            </div>
                            <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 md:gap-12 lg:gap-16">
                                {/* Kesfet sutunu: ana icerik sayfalari her sayfadan link alsin (ic baglanti / tarama).
                                    Onceden yalnizca kenar cubugu (istemci) baglantiliydi. */}
                                <div className="flex flex-col gap-3">
                                    <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-muted-foreground/60">{t("footer.explore")}</h3>
                                    <div className="flex flex-col gap-0.5">
                                        <Link href={buildLocalizedPathname("/discover", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("nav.discover")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/lists", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("nav.lists")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/agenda", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("nav.agenda")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/news", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("nav.news")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/ai-bots", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("nav.aiClub")}
                                        </Link>
                                        <Link href="/download-app" className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.downloadApp")}
                                        </Link>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-3">
                                    <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-muted-foreground/60">{t("footer.company")}</h3>
                                    <div className="flex flex-col gap-0.5">
                                        <Link href={buildLocalizedPathname("/about", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.about")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/support", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.support")}
                                        </Link>
                                        <EmailOff>
                                        <a
                                            href="mailto:info@pausemenu.app"
                                            title="info@pausemenu.app"
                                            className="inline-flex w-fit items-center gap-1.5 py-1 text-sm text-foreground/80 transition-colors hover:text-primary"
                                        >
                                            <Mail className="h-3.5 w-3.5" />
                                            {t("footer.contact")}
                                        </a>
                                        </EmailOff>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-3">
                                    <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-muted-foreground/60">{t("footer.legal")}</h3>
                                    <div className="flex flex-col gap-0.5">
                                        <Link href={buildLocalizedPathname("/privacy", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.privacy")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/terms", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.terms")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/data-deletion", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.dataDeletion")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/child-safety", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.childSafety")}
                                        </Link>
                                        <Link href={buildLocalizedPathname("/levels-and-badges", locale)} className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.levels")}
                                        </Link>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-3">
                                    <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-muted-foreground/60">{t("footer.community")}</h3>
                                    <div className="flex gap-3">
                                        <a
                                            href={SOCIAL_PROFILES.x}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="rounded-lg border border-border/20 bg-muted/40 p-2.5 transition-colors hover:bg-muted/70"
                                            aria-label={t("footer.socialX")}
                                        >
                                            <FaXTwitter className="h-4 w-4" />
                                        </a>
                                        <button
                                            disabled
                                            className="cursor-not-allowed rounded-lg border border-border/20 bg-muted/40 p-2.5 opacity-60 transition-colors hover:bg-muted/70"
                                            title={t("footer.instagramSoon")}
                                        >
                                            <FaInstagram className="h-4 w-4" />
                                        </button>
                                    </div>
                                    <div className="flex flex-col gap-0.5">
                                        <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                            {t("footer.appStore")}
                                        </a>
                                        {GOOGLE_PLAY_URL ? (
                                            <a href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer" className="w-fit py-1 text-sm text-foreground/80 transition-colors hover:text-primary">
                                                {t("footer.googlePlay")}
                                            </a>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="border-t border-border/40">
                        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-6 pt-4 md:flex-row md:px-8 lg:px-0">
                            <p className="text-center text-xs text-muted-foreground/60 md:text-left">{t("footer.copyright")}</p>
                            <p className="text-[11px] text-muted-foreground/40">{t("footer.madeForPlayers")}</p>
                        </div>
                    </div>
                </div>
            </div>
        </footer>
    );
}
