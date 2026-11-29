"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { toast } from "sonner";

import { updateMyProfile } from "@/api/profile/profile.api";
import { birthDateFromServer, birthDateToServer } from "@/core/components/other/settings/sections";
import { Button } from "@/core/components/ui/button";
import { DatePicker } from "@/core/components/ui/date-picker";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/core/components/ui/form";
import { Input } from "@/core/components/ui/input";
import { Switch } from "@/core/components/ui/switch";
import { Textarea } from "@/core/components/ui/textarea";
import { useI18n } from "@/core/contexts/locale-context";
import type { Profile } from "@/models/profile/profile.model";

interface ProfileEditFormProps {
    initialData: Profile;
    /** Hangi alanlar cizilir. Istek her zaman TUM alanlari tasir: sunucu gonderilmeyeni siler. */
    section: "profile" | "contact";
    onDirtyChange?: (dirty: boolean) => void;
}

const formSchema = z.object({
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    bio: z.string().nullable(),
    isEmailPublic: z.boolean(),
    isPhoneNumberPublic: z.boolean(),
    isDateOfBirthPublic: z.boolean(),
    phoneNumber: z.string().nullable(),
    dateOfBirth: z.date().nullable(),
    status: z.string().nullable(),
    profileImageUrl: z.string().nullable(),
});

type FormData = z.infer<typeof formSchema>;

const toFormData = (profile: Profile): FormData => ({
    firstName: profile.firstName || "",
    lastName: profile.lastName || "",
    bio: profile.bio || "",
    isEmailPublic: !!profile.isEmailPublic,
    isPhoneNumberPublic: !!profile.isPhoneNumberPublic,
    isDateOfBirthPublic: !!profile.isDateOfBirthPublic,
    phoneNumber: profile.phoneNumber || "",
    dateOfBirth: birthDateFromServer(profile.dateOfBirth),
    status: profile.status || "",
    profileImageUrl: profile.profileImageUrl || null,
});

export function ProfileEditForm({ initialData, section, onDirtyChange }: ProfileEditFormProps) {
    const t = useI18n();
    const queryClient = useQueryClient();

    const form = useForm<FormData>({ resolver: zodResolver(formSchema), defaultValues: toFormData(initialData) });
    const { isDirty } = form.formState;

    const { mutate, isPending } = useMutation({
        meta: { suppressGlobalToast: true },
        mutationFn: updateMyProfile,
        onSuccess: (_result, values) => {
            toast.success(t("profile.editForm.success"));
            form.reset({ ...form.getValues(), dateOfBirth: birthDateFromServer(values.dateOfBirth) });
            queryClient.invalidateQueries({ queryKey: ["my-profile"] });
            queryClient.invalidateQueries({ queryKey: ["profile"] });
        },
        onError: (error) => {
            toast.error(t("profile.editForm.error"), { description: error.message });
        },
    });

    // Yazilmakta olan metin arka plan tazelemesinde silinmesin: yalniz dokunulmamis alanlar guncellenir.
    useEffect(() => {
        form.reset(toFormData(initialData), { keepDirtyValues: true });
    }, [initialData, form]);

    useEffect(() => {
        onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);

    const visibilityRow = (name: "isDateOfBirthPublic" | "isPhoneNumberPublic" | "isEmailPublic", label: string, description: string) => (
        <FormField
            control={form.control}
            name={name}
            render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border px-4 py-3">
                    <div className="space-y-0.5">
                        <FormLabel className="cursor-pointer">{label}</FormLabel>
                        <FormDescription className="text-xs">{description}</FormDescription>
                    </div>
                    <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} className="cursor-pointer" />
                    </FormControl>
                </FormItem>
            )}
        />
    );

    const textField = (name: "firstName" | "lastName" | "status" | "phoneNumber", label: string, placeholder: string) => (
        <FormField
            control={form.control}
            name={name}
            render={({ field }) => (
                <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <FormControl>
                        <Input placeholder={placeholder} {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                </FormItem>
            )}
        />
    );

    return (
        <Form {...form}>
            <form
                onSubmit={form.handleSubmit((values) => mutate({ ...values, dateOfBirth: birthDateToServer(values.dateOfBirth) }))}
                className="max-w-4xl space-y-6"
            >
                {section === "profile" ? (
                    <>
                        <div className="grid gap-6 sm:grid-cols-2">
                            {textField("firstName", t("profile.editForm.firstName"), t("profile.editForm.firstNamePlaceholder"))}
                            {textField("lastName", t("profile.editForm.lastName"), t("profile.editForm.lastNamePlaceholder"))}
                        </div>
                        {textField("status", t("profile.editForm.status"), t("profile.editForm.statusPlaceholder"))}
                        <FormField
                            control={form.control}
                            name="bio"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t("profile.editForm.bio")}</FormLabel>
                                    <FormControl>
                                        <Textarea placeholder={t("profile.editForm.bioPlaceholder")} className="min-h-28 resize-none" {...field} value={field.value ?? ""} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <div className="grid items-end gap-6 sm:grid-cols-2">
                            <FormField
                                control={form.control}
                                name="dateOfBirth"
                                render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                        <FormLabel>{t("profile.editForm.dateOfBirth")}</FormLabel>
                                        <FormControl>
                                            <DatePicker
                                                date={field.value}
                                                onDateChange={(date) => field.onChange(date ?? null)}
                                                placeholder={t("settings.pickDate")}
                                                className="w-full"
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>
                        {visibilityRow("isDateOfBirthPublic", t("profile.editForm.showDateOfBirth"), t("profile.editForm.showDateOfBirthDescription"))}
                    </>
                ) : (
                    <>
                        <div className="space-y-3">
                            <div className="space-y-2">
                                <p className="text-sm font-medium">{t("profilePage.email")}</p>
                                <div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                                    <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                    <span className="min-w-0 truncate">{initialData.email}</span>
                                </div>
                                <p className="text-xs text-muted-foreground">{t("settings.emailReadOnly")}</p>
                            </div>
                            {visibilityRow("isEmailPublic", t("profile.editForm.showEmail"), t("profile.editForm.showEmailDescription"))}
                        </div>
                        <div className="space-y-3">
                            {textField("phoneNumber", t("profile.editForm.phoneNumber"), t("profile.editForm.phoneNumberPlaceholder"))}
                            {visibilityRow("isPhoneNumberPublic", t("profile.editForm.showPhoneNumber"), t("profile.editForm.showPhoneNumberDescription"))}
                        </div>
                    </>
                )}

                <div className="flex flex-wrap items-center gap-3 border-t pt-5">
                    <Button className="cursor-pointer" type="submit" disabled={isPending || !isDirty}>
                        {isPending ? t("profile.editForm.saving") : t("profile.editForm.save")}
                    </Button>
                    <Button className="cursor-pointer" type="button" variant="ghost" disabled={isPending || !isDirty} onClick={() => form.reset(toFormData(initialData))}>
                        {t("settings.discard")}
                    </Button>
                    <span className="text-xs text-muted-foreground" aria-live="polite">
                        {isDirty ? t("settings.unsavedHint") : null}
                    </span>
                </div>
            </form>
        </Form>
    );
}
