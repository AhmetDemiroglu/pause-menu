"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { trackAction } from "@/core/lib/site-analytics";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation } from "@tanstack/react-query";
import { register as registerApi } from "@/api/auth/auth.api";
import { Button } from "@/core/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/core/components/ui/form";
import { Input } from "@/core/components/ui/input";
import { PasswordInput } from "@/core/components/ui/password-input";
import { User, Mail, Lock } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { AxiosError } from "axios";
import { Suspense } from "react";
import { useI18n } from "@/core/contexts/locale-context";
import { AuthCard, authInputClass, authLinkClass, authSubmitClass } from "./auth-card";
import { SocialAuthButtons } from "./social-auth-buttons";

function RegisterPageContent() {
    const t = useI18n();
    const router = useRouter();
    const searchParams = useSearchParams();
    const returnUrl = searchParams.get("returnUrl") || "/";
    const formSchema = z.object({
        username: z.string().min(3, { message: t("auth.registerUsernameMin") }),
        email: z
            .string()
            .min(1, { message: t("auth.registerEmailRequired") })
            .refine((val) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val), { message: t("auth.registerEmailInvalid") }),
        password: z.string().min(6, { message: t("auth.registerPasswordMin") }),
    });

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            username: "",
            email: "",
            password: "",
        },
    });

    const { mutate, isPending } = useMutation({
        mutationFn: registerApi,
        onSuccess: () => {
            trackAction("register");
            router.push(`/login?registered=true&returnUrl=${encodeURIComponent(returnUrl)}`);
        },
        onError: (error: unknown) => {
            if (error instanceof AxiosError && (error.response as { isRateLimitError?: boolean } | undefined)?.isRateLimitError) {
                return;
            }

            const axiosError = error as AxiosError<{ message?: string }>;
            const errorMessage = axiosError?.response?.data?.message || (error as Error).message || t("auth.registerErrorDescription");
            toast.error(t("auth.registerErrorTitle"), {
                description: errorMessage,
            });
        },
    });

    function onSubmit(values: z.infer<typeof formSchema>) {
        mutate(values);
    }

    return (
        <AuthCard
            title={t("auth.registerCreateTitle")}
            subtitle={t("auth.registerSubtitle")}
            footer={
                <>
                    {t("auth.registerHaveAccount")}{" "}
                    <Link href={`/login?returnUrl=${encodeURIComponent(returnUrl)}`} className={authLinkClass}>
                        {t("auth.loginTitle")}
                    </Link>
                </>
            }
        >
            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
                    <FormField
                        control={form.control}
                        name="username"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.registerUsernameLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <Input className={authInputClass} placeholder={t("auth.registerUsernameLabel")} autoComplete="username" {...field} />
                                    </FormControl>
                                    <User aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="email"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.forgotPasswordEmailLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <Input className={authInputClass} placeholder={t("auth.forgotPasswordEmailLabel")} autoComplete="email" {...field} />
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
                                        <PasswordInput className={authInputClass} placeholder={t("auth.passwordLabel")} autoComplete="new-password" {...field} />
                                    </FormControl>
                                    <Lock aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <Button type="submit" disabled={isPending} className={authSubmitClass}>
                        {isPending ? t("auth.registerSubmitPending") : t("auth.registerCreateTitle")}
                    </Button>
                </form>
            </Form>

            <SocialAuthButtons />
        </AuthCard>
    );
}

export function RegisterView() {
    return (
        <Suspense fallback={<div />}>
            <RegisterPageContent />
        </Suspense>
    );
}
