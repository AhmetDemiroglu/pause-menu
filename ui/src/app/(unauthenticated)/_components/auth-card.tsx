"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { buildLocalizedPathname } from "@/i18n/config";
import { IntroLogo } from "@core/components/base/intro/intro-logo";
import { Button } from "@/core/components/ui/button";
import { cn } from "@/core/lib/utils";

/** Giris ekranlarinin ortak alan olcusu: ortak Input/Button uzerine className ile verilir. */
export const authInputClass = "h-12 rounded-2xl border-white/10 pl-11 md:text-[15px] dark:bg-white/[0.055]";
export const authSubmitClass = "h-12 w-full cursor-pointer rounded-2xl text-[15px] font-bold";
export const authLinkClass = "font-semibold text-foreground underline-offset-4 hover:underline";

interface AuthCardProps {
    title: string;
    /** Baslik yalniz ekran okuyucuya: logo ve alt satir yeterli oldugunda. */
    hideTitle?: boolean;
    subtitle?: React.ReactNode;
    closeHref?: string;
    closeLabel?: string;
    footer?: React.ReactNode;
    children: React.ReactNode;
}

/** Giris, kayit ve sifre ekranlarinin karti. Logo, acilis animasyonundaki logonun indigi yerdir. */
export function AuthCard({ title, hideTitle = false, subtitle, closeHref = "/", closeLabel, footer, children }: AuthCardProps) {
    const t = useI18n();
    const locale = useCurrentLocale();

    return (
        <section className="auth-card">
            <Button
                asChild
                variant="ghost"
                size="icon"
                className="absolute right-3.5 top-3.5 size-8 rounded-full text-muted-foreground/70 hover:bg-white/10 hover:text-foreground dark:hover:bg-white/10"
            >
                <Link href={buildLocalizedPathname(closeHref, locale)} aria-label={closeLabel ?? t("auth.backToHome")}>
                    <X className="h-4 w-4" />
                </Link>
            </Button>

            <header className="mb-6 text-center">
                <Link href={buildLocalizedPathname("/", locale)} aria-label="Pause Menu" data-intro-target className="mx-auto block w-[228px] max-w-full select-none">
                    <IntroLogo id="auth-logo" still className="block h-auto w-full" />
                </Link>
                <h1 className={cn(hideTitle ? "sr-only" : "mt-5 text-lg font-bold tracking-tight")}>{title}</h1>
                {subtitle ? <div className={cn("text-muted-foreground", hideTitle ? "mt-4 text-[15px] leading-snug" : "mt-1.5 text-sm")}>{subtitle}</div> : null}
            </header>

            {children}

            {footer ? <footer className="mt-5 text-center text-sm text-muted-foreground">{footer}</footer> : null}
        </section>
    );
}
