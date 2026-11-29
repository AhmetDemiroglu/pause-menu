"use client";

import Link from "next/link";
import { trackAction } from "@/core/lib/site-analytics";
import { Suspense, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { AxiosError } from "axios";
import { ArrowRight, Mail, Lock } from "lucide-react";
import { login as loginApi } from "@/api/auth/auth.api";
import { UserForLogin } from "@/models/auth/auth.model";
import { useAuth } from "@core/hooks/use-auth";
import { toast } from "sonner";
import { buildLocalizedPathname } from "@/i18n/config";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { brandFont } from "@/core/assets/fonts/brand-font";
import { BrandScriptLogo } from "@core/components/base/brand-script-logo";
import { Button } from "@/core/components/ui/button";
import { cn } from "@/core/lib/utils";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/core/components/ui/form";
import { Input } from "@/core/components/ui/input";
import { PasswordInput } from "@/core/components/ui/password-input";
import { SiteStats } from "@/models/home/home.model";
import { AuthCard, authInputClass, authLinkClass, authSubmitClass } from "./auth-card";
import { AuthStats } from "./auth-stats";
import { SocialAuthButtons } from "./social-auth-buttons";

/** "Pause Menu nedir?": ad yerine capraz el yazili logo. Ustteki yatay logodan ayrissin diye kucuk ve altta. */
function AboutLink() {
    const t = useI18n();
    const locale = useCurrentLocale();
    const word = cn(brandFont.className, "text-[17px] leading-none tracking-[0.02em] text-[#FBF6EA]");
    const before = t("auth.aboutBefore");

    return (
        <Link
            href={buildLocalizedPathname("/about", locale)}
            aria-label={t("auth.aboutLabel")}
            className="group mx-auto mt-4 flex w-fit items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] py-1.5 pr-3.5 pl-4 transition-colors hover:border-[#FF2E88]/50 hover:bg-white/[0.08]"
        >
            {before ? <span className={word}>{before}</span> : null}
            <BrandScriptLogo tone="dark" className="h-7" />
            <span className={word}>{t("auth.aboutAfter")}</span>
            <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-[#FF2E88]" aria-hidden />
        </Link>
    );
}

function LoginPageContent({ stats }: { stats: SiteStats | null }) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const router = useRouter();
    const searchParams = useSearchParams();
    const { login: authLogin } = useAuth();
    const returnUrl = useRef(searchParams.get("returnUrl") || buildLocalizedPathname("/", locale));

    const formSchema = z.object({
        email: z.string().min(1, { message: t("auth.validation.emailOrUsernameRequired") }),
        password: z.string().min(1, { message: t("auth.validation.passwordRequired") }),
    });

    useEffect(() => {
        const isRegistered = searchParams.get("registered");
        const isVerified = searchParams.get("verified");

        if (isVerified === "true") {
            toast.success(t("auth.accountVerifiedTitle"), {
                description: t("auth.accountVerifiedDescription"),
            });
        } else if (isVerified === "false") {
            toast.error(t("auth.accountVerificationFailedTitle"), {
                description: t("auth.accountVerificationFailedDescription"),
            });
        } else if (isRegistered === "true") {
            toast.success(t("auth.registrationSuccessTitle"), {
                description: t("auth.registrationSuccessDescription"),
            });
        } else {
            return;
        }

        router.replace(buildLocalizedPathname("/login", locale), { scroll: false });
    }, [searchParams, router, locale, t]);

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: { email: "", password: "" },
    });

    const { mutate, isPending } = useMutation({
        mutationFn: (data: UserForLogin) => loginApi(data),
        onSuccess: (response) => {
            trackAction("login");
            toast.success(t("auth.loginSuccess"));
            authLogin(response.data);
            router.push(returnUrl.current);
        },
        onError: (error: unknown) => {
            if (error instanceof AxiosError && (error.response as { isRateLimitError?: boolean } | undefined)?.isRateLimitError) {
                return;
            }

            const axiosError = error as AxiosError<{ message?: string }>;
            const errorMessage = axiosError?.response?.data?.message || (error as Error).message || t("auth.loginDefaultError");
            toast.error(t("auth.loginErrorTitle"), {
                description: errorMessage,
            });
        },
    });

    return (
        <AuthCard
            title={t("auth.loginTitle")}
            hideTitle
            subtitle={
                <>
                    <p>{t("auth.tagline")}</p>
                    <AuthStats initial={stats} />
                </>
            }
            footer={
                <>
                    {t("auth.noAccount")}{" "}
                    <Link href={buildLocalizedPathname("/register", locale)} className={authLinkClass}>
                        {t("auth.createAccount")}
                    </Link>
                    <AboutLink />
                </>
            }
        >
            <Form {...form}>
                <form onSubmit={form.handleSubmit((values) => mutate(values))} className="space-y-3">
                    <FormField
                        control={form.control}
                        name="email"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.loginEmailLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <Input className={authInputClass} placeholder={t("auth.loginEmailLabel")} autoComplete="username" {...field} />
                                    </FormControl>
                                    <Mail aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="password"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.passwordLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <PasswordInput className={authInputClass} placeholder={t("auth.passwordLabel")} autoComplete="current-password" {...field} />
                                    </FormControl>
                                    <Lock aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <div className="flex justify-end">
                        <Link
                            href={buildLocalizedPathname("/forgot-password", locale)}
                            className="text-[13px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                        >
                            {t("auth.forgotPassword")}
                        </Link>
                    </div>

                    <Button type="submit" disabled={isPending} className={authSubmitClass}>
                        {isPending ? t("auth.loginPending") : t("auth.loginTitle")}
                    </Button>
                </form>
            </Form>

            <SocialAuthButtons />
        </AuthCard>
    );
}

export function LoginView({ stats }: { stats: SiteStats | null }) {
    return (
        <Suspense fallback={<div />}>
            <LoginPageContent stats={stats} />
        </Suspense>
    );
}
