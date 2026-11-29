"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, ChevronRight } from "lucide-react";
import { toast } from "sonner";

import { Profile, ProfileVisibilitySetting, MessagePrivacySetting } from "@/models/profile/profile.model";
import { PostReplyPermissionSetting, PostVisibilitySetting } from "@/models/post/post.model";
import {
    updateMessageSetting,
    updatePostReplyPermission,
    updatePostVisibility,
    updateProfileVisibility,
} from "@/api/profile/profile.api";
import { BlockedUsersDialog } from "@/core/components/other/blocked-users-dialog";
import { Label } from "@/core/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/core/components/ui/radio-group";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";

interface PrivacySettingsFormProps {
    initialData: Profile;
}

/**
 * Gizlilik secimleri. Her secim aninda kaydedilir, kaydet dugmesi yok.
 *
 * Gonderi gizliligi KULLANICIDA tutuluyor, gonderide degil: degisiklik gecmis gonderilere de aninda
 * uygulanir. Bu yuzden gonderi yazarken ayrica gorunurluk secici yok.
 */
export function PrivacySettingsForm({ initialData }: PrivacySettingsFormProps) {
    const t = useI18n();
    const [blockedOpen, setBlockedOpen] = useState(false);

    return (
        <div className="max-w-4xl space-y-8">
            <p className="text-sm text-muted-foreground">{t("settings.savedInstantly")}</p>

            <OptionGroup<ProfileVisibilitySetting>
                name="visibility"
                title={t("profile.privacy.profileVisibilityTitle")}
                value={initialData.profileVisibility}
                save={(newVisibility) => updateProfileVisibility({ newVisibility })}
                successMessage={t("profile.privacy.successVisibility")}
                options={[
                    { value: ProfileVisibilitySetting.Public, label: t("profile.privacy.public") },
                    { value: ProfileVisibilitySetting.Followers, label: t("profile.privacy.followersOnly") },
                    { value: ProfileVisibilitySetting.Private, label: t("profile.privacy.private") },
                ]}
            />

            <OptionGroup<MessagePrivacySetting>
                name="message"
                title={t("profile.privacy.messageSettingsTitle")}
                value={initialData.messageSetting}
                save={(newSetting) => updateMessageSetting({ newSetting })}
                successMessage={t("profile.privacy.successMessage")}
                options={[
                    { value: MessagePrivacySetting.Everyone, label: t("profile.privacy.everyone") },
                    { value: MessagePrivacySetting.Following, label: t("profile.privacy.following") },
                    { value: MessagePrivacySetting.None, label: t("profile.privacy.none") },
                ]}
            />

            <OptionGroup<PostVisibilitySetting>
                name="post-visibility"
                title={t("profile.privacy.postVisibilityTitle")}
                description={t("profile.privacy.postVisibilityDescription")}
                value={initialData.postVisibility}
                save={(newVisibility) => updatePostVisibility({ newVisibility })}
                successMessage={t("profile.privacy.successPostVisibility")}
                options={[
                    { value: PostVisibilitySetting.Everyone, label: t("profile.privacy.everyone") },
                    { value: PostVisibilitySetting.Followers, label: t("profile.privacy.followersOnly") },
                    { value: PostVisibilitySetting.Private, label: t("profile.privacy.private") },
                ]}
            />

            <OptionGroup<PostReplyPermissionSetting>
                name="post-reply"
                title={t("profile.privacy.postReplyTitle")}
                description={t("profile.privacy.postReplyDescription")}
                value={initialData.postReplyPermission}
                save={(newPermission) => updatePostReplyPermission({ newPermission })}
                successMessage={t("profile.privacy.successPostReply")}
                options={[
                    { value: PostReplyPermissionSetting.Everyone, label: t("profile.privacy.everyone") },
                    { value: PostReplyPermissionSetting.Followers, label: t("profile.privacy.myFollowers") },
                    { value: PostReplyPermissionSetting.Following, label: t("profile.privacy.following") },
                    { value: PostReplyPermissionSetting.Nobody, label: t("profile.privacy.none") },
                ]}
            />

            <button
                type="button"
                onClick={() => setBlockedOpen(true)}
                className="group flex w-full cursor-pointer items-center gap-4 rounded-xl border px-4 py-3.5 text-left transition-colors hover:bg-accent/50 md:px-5"
            >
                <Ban className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t("profile.blockedUsersDialog.title")}</span>
                    <span className="block text-xs text-muted-foreground">{t("profile.blockedUsersDialog.description")}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </button>
            <BlockedUsersDialog isOpen={blockedOpen} onClose={() => setBlockedOpen(false)} />
        </div>
    );
}

interface OptionGroupProps<T extends number> {
    name: string;
    title: string;
    description?: string;
    value: T;
    options: { value: T; label: string }[];
    save: (value: T) => Promise<unknown>;
    successMessage: string;
}

/** Tek secimli ayar: secenekler yan yana kutular, secim aninda kaydolur, hata olursa geri doner. */
function OptionGroup<T extends number>({ name, title, description, value, options, save, successMessage }: OptionGroupProps<T>) {
    const t = useI18n();
    const queryClient = useQueryClient();
    const [selected, setSelected] = useState(value);

    const { mutate, isPending } = useMutation({
        meta: { suppressGlobalToast: true },
        mutationFn: save,
        onMutate: (next: T) => {
            const previous = selected;
            setSelected(next);
            return { previous };
        },
        onSuccess: () => {
            toast.success(successMessage);
            queryClient.invalidateQueries({ queryKey: ["my-profile"] });
        },
        onError: (_error, _next, context) => {
            if (context) setSelected(context.previous);
            toast.error(t("profile.privacy.error"));
        },
    });

    return (
        <div>
            <p id={`privacy-${name}`} className="text-sm font-semibold">
                {title}
            </p>
            {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
            <RadioGroup
                value={String(selected)}
                onValueChange={(next) => mutate(Number(next) as T)}
                disabled={isPending}
                aria-labelledby={`privacy-${name}`}
                className={cn("mt-3 gap-2 sm:grid-cols-2", options.length === 3 && "lg:grid-cols-3")}
            >
                {options.map((option) => (
                    <Label
                        key={option.value}
                        htmlFor={`privacy-${name}-${option.value}`}
                        className="flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 font-normal leading-snug transition-colors hover:bg-accent/50 has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:font-medium"
                    >
                        <RadioGroupItem className="cursor-pointer" value={String(option.value)} id={`privacy-${name}-${option.value}`} />
                        {option.label}
                    </Label>
                ))}
            </RadioGroup>
        </div>
    );
}
