"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { resetPassword } from "@/api/auth/auth.api";
import { toast } from "sonner";
import { Button } from "@/core/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/core/components/ui/form";
import { Input } from "@/core/components/ui/input";
import { PasswordInput } from "@/core/components/ui/password-input";
import { Lock, KeyRound } from "lucide-react";
import Link from "next/link";
import { AxiosError } from "axios";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";
import { AuthCard, authInputClass, authLinkClass, authSubmitClass } from "./auth-card";

export function ResetPasswordView() {
    const t = useI18n();
    const router = useRouter();

    const formSchema = z
        .object({
            token: z.string().length(6, { message: t("auth.resetPasswordCodeLengthError") }),
            newPassword: z.string().min(6, { message: t("auth.resetPasswordPasswordLengthError") }),
            confirmPassword: z.string().min(6, { message: t("auth.resetPasswordPasswordLengthError") }),
        })
        .refine((data) => data.newPassword === data.confirmPassword, {
            message: t("auth.resetPasswordPasswordMismatch"),
            path: ["confirmPassword"],
        });

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: { token: "", newPassword: "", confirmPassword: "" },
    });

    const { mutate, isPending } = useMutation({
        mutationFn: resetPassword,
        onSuccess: () => {
            toast.success(t("auth.resetPasswordSuccessTitle"), {
                description: t("auth.resetPasswordSuccessDescription"),
            });
            router.push("/login");
        },
        onError: (error: unknown) => {
            if (error instanceof AxiosError && (error.response as any).isRateLimitError) {
                return;
            }

            const axiosError = error as AxiosError<{ message?: string }>;
            const errorMessage = axiosError?.response?.data?.message || (error as Error).message || t("auth.resetPasswordErrorDescription");
            toast.error(t("auth.resetPasswordErrorTitle"), {
                description: errorMessage,
            });
        },
    });

    function onSubmit(values: z.infer<typeof formSchema>) {
        mutate({
            token: values.token,
            newPassword: values.newPassword,
        });
    }

    return (
        <AuthCard
            title={t("auth.resetPasswordTitle")}
            subtitle={t("auth.resetPasswordDescription")}
            closeHref="/login"
            closeLabel={t("auth.backToLogin")}
            footer={
                <Link href="/forgot-password" className={authLinkClass}>
                    {t("auth.resetPasswordNewCode")}
                </Link>
            }
        >
            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
                    <FormField
                        control={form.control}
                        name="token"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.resetPasswordCodeLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <Input
                                            className={cn(authInputClass, "text-center font-mono text-lg tracking-widest md:text-lg")}
                                            placeholder={t("auth.resetPasswordCodePlaceholder")}
                                            autoComplete="one-time-code"
                                            maxLength={6}
                                            {...field}
                                        />
                                    </FormControl>
                                    <KeyRound aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="newPassword"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.resetPasswordNewPasswordLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <PasswordInput className={authInputClass} placeholder={t("auth.resetPasswordNewPasswordLabel")} autoComplete="new-password" {...field} />
                                    </FormControl>
                                    <Lock aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="confirmPassword"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="sr-only">{t("auth.resetPasswordConfirmPasswordLabel")}</FormLabel>
                                <div className="auth-field">
                                    <FormControl>
                                        <PasswordInput className={authInputClass} placeholder={t("auth.resetPasswordConfirmPasswordLabel")} autoComplete="new-password" {...field} />
                                    </FormControl>
                                    <Lock aria-hidden />
                                </div>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <Button type="submit" className={authSubmitClass} disabled={isPending}>
                        {isPending ? t("common.loading") : t("auth.resetPasswordButton")}
                    </Button>
                </form>
            </Form>
        </AuthCard>
    );
}
