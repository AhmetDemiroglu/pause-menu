"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { updateAiPreferences } from "@/api/profile/profile.api";
import { Label } from "@/core/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/core/components/ui/radio-group";
import { Switch } from "@/core/components/ui/switch";
import { useI18n } from "@/core/contexts/locale-context";
import { AiInteractionLevel, type AiPreferencesDto, type Profile } from "@/models/profile/profile.model";

const MUTATION_KEY = ["ai-preferences"];

/**
 * Acik AI etkilesiminin ayrintilari: botlar ne zaman mesaj atar, ne zaman yanit verir, takip ve
 * begeni izni. Secim aninda gorunur, sunucu reddederse eski haline doner.
 */
export function AiPreferences({ profile }: { profile: Profile }) {
    const t = useI18n();
    const queryClient = useQueryClient();

    const { mutate } = useMutation({
        mutationKey: MUTATION_KEY,
        meta: { suppressGlobalToast: true },
        mutationFn: updateAiPreferences,
        // Art arda secimler siradan gider; ara yanit sonraki secimi ezmesin.
        scope: { id: "ai-preferences" },
        onMutate: async (change: AiPreferencesDto) => {
            await queryClient.cancelQueries({ queryKey: ["my-profile"] });
            const previous = queryClient.getQueryData<Profile>(["my-profile"]);
            queryClient.setQueryData<Profile>(["my-profile"], (old) =>
                old
                    ? {
                          ...old,
                          aiMessageLevel: change.messageLevel ?? old.aiMessageLevel,
                          aiReplyLevel: change.replyLevel ?? old.aiReplyLevel,
                          aiFollowEnabled: change.allowFollow ?? old.aiFollowEnabled,
                          aiLikeEnabled: change.allowLike ?? old.aiLikeEnabled,
                      }
                    : old,
            );
            return { previous };
        },
        onSuccess: () => toast.success(t("ai.prefSaved")),
        onError: (_error: Error, _change, context) => {
            if (context?.previous) queryClient.setQueryData(["my-profile"], context.previous);
            toast.error(t("ai.updateError"));
        },
        onSettled: () => {
            // Sirada baska secim varsa tazeleme ona birakilir.
            if (queryClient.isMutating({ mutationKey: MUTATION_KEY }) > 1) return;
            void queryClient.invalidateQueries({ queryKey: ["my-profile"] });
        },
    });

    // Sunucu bu alanlari henuz dondurmuyorsa (yayin sirasi) bolum cizilmez.
    if (profile.aiMessageLevel == null || profile.aiReplyLevel == null) return null;

    const levels = [
        { value: AiInteractionLevel.Anytime, label: t("ai.levelAnytime") },
        { value: AiInteractionLevel.OnlyWhenIStart, label: t("ai.levelOnlyWhenIStart") },
        { value: AiInteractionLevel.Off, label: t("ai.levelOff") },
    ];

    const channels = [
        {
            key: "messages",
            title: t("ai.prefMessagesTitle"),
            value: profile.aiMessageLevel,
            onlyHint: t("ai.messagesOnlyHint"),
            offHint: t("ai.messagesOffHint"),
            save: (level: AiInteractionLevel) => mutate({ messageLevel: level }),
        },
        {
            key: "replies",
            title: t("ai.prefRepliesTitle"),
            value: profile.aiReplyLevel,
            onlyHint: t("ai.repliesOnlyHint"),
            offHint: t("ai.repliesOffHint"),
            save: (level: AiInteractionLevel) => mutate({ replyLevel: level }),
        },
    ];

    const toggles = [
        { key: "follow", label: t("ai.prefFollow"), value: profile.aiFollowEnabled === true, save: (next: boolean) => mutate({ allowFollow: next }) },
        { key: "like", label: t("ai.prefLike"), value: profile.aiLikeEnabled === true, save: (next: boolean) => mutate({ allowLike: next }) },
    ];

    return (
        <div className="mt-4 space-y-5 border-t pt-4">
            {channels.map((channel) => (
                <div key={channel.key}>
                    <Label id={`ai-pref-${channel.key}`} className="leading-snug">
                        {channel.title}
                    </Label>
                    <RadioGroup
                        value={String(channel.value)}
                        onValueChange={(value) => channel.save(Number(value) as AiInteractionLevel)}
                        aria-labelledby={`ai-pref-${channel.key}`}
                        className="mt-3 ml-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6"
                    >
                        {levels.map((level) => (
                            <div key={level.value} className="flex items-center space-x-2">
                                <RadioGroupItem
                                    className="cursor-pointer"
                                    value={String(level.value)}
                                    id={`ai-pref-${channel.key}-${level.value}`}
                                />
                                <Label htmlFor={`ai-pref-${channel.key}-${level.value}`} className="cursor-pointer font-normal leading-snug">
                                    {level.label}
                                </Label>
                            </div>
                        ))}
                    </RadioGroup>
                    {channel.value === AiInteractionLevel.Anytime ? null : (
                        <p className="mt-2 ml-2 text-xs text-muted-foreground">
                            {channel.value === AiInteractionLevel.Off ? channel.offHint : channel.onlyHint}
                        </p>
                    )}
                </div>
            ))}

            <div className="space-y-3">
                {toggles.map((toggle) => (
                    <div key={toggle.key} className="flex items-center justify-between gap-3">
                        <Label htmlFor={`ai-pref-${toggle.key}`} className="cursor-pointer leading-snug">
                            {toggle.label}
                        </Label>
                        <Switch
                            id={`ai-pref-${toggle.key}`}
                            checked={toggle.value}
                            onCheckedChange={toggle.save}
                            className="cursor-pointer"
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}
