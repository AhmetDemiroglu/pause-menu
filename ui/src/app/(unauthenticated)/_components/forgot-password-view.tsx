"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { requestPasswordReset } from "@/api/auth/auth.api";
import { toast } from "sonner";
import { Button } from "@/core/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/core/components/ui/form";
import { Input } from "@/core/components/ui/input";
import { Mail } from "lucide-react";
import Link from "next/link";
import { AxiosError } from "axios";
import { useI18n } from "@/core/contexts/locale-context";
import { AuthCard, authInputClass, authLinkClass, authSubmitClass } from "./auth-card";

export function ForgotPasswordView() {
    const t = useI18n();
    const router = useRouter();
    const formSchema = z.object({
        email: z
            .string()
            .min(1, { message: t("auth.forgotPasswordEmailRequired") })
            .refine((val) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val), { message: t("auth.forgotPasswordEmailInvalid") }),
    });

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: { email: "" },
    });

    const { mutate, isPending } = useMutation({
        mutationFn: requestPasswordReset,
        onSuccess: () => {
            toast.success(t("auth.forgotPasswordSuccessTitle"), {
                description: t("auth.forgotPasswordSuccessDescription"),
            });
            router.push("/reset-password");
        },
        onError: (error: unknown) => {
            if (error instanceof AxiosError && (error.response as any).isRateLimitError) {
                return;
            }

            const axiosError = error as AxiosError<{ message?: string }>;
            const errorMessage = axiosError?.response?.data?.message || (error as Error).message || t("auth.forgotPasswordErrorDescription");
            toast.error(t("auth.forgotPasswordErrorTitle"), {
                description: errorMessage,
            });
        },
    });

    function onSubmit(values: z.infer<typeof formSchema>) {
        mutate(values);
    }

    return (
        <AuthCard
            title={t("auth.forgotPasswordTitle")}
            subtitle={t("auth.forgotPasswordCardDescription")}
            closeHref="/login"
            closeLabel={t("auth.backToLogin")}
            footer={
                <Link href="/login" className={authLinkClass}>
                    {t("auth.backToLogin")}
                </Link>
            }
        >
            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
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

                    <Button type="submit" className={authSubmitClass} disabled={isPending}>
                        {isPending ? t("auth.forgotPasswordSubmitPending") : t("auth.forgotPasswordSubmit")}
                    </Button>
                </form>
            </Form>
        </AuthCard>
    );
}
