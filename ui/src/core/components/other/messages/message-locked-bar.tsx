"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { unblockUser } from "@/api/social/social.api";
import { Button } from "@/core/components/ui/button";
import { useI18n } from "@/core/contexts/locale-context";
import type { MessagePartnerState } from "@/models/messages/message.model";

interface MessageLockedBarProps {
    username: string;
    state: Exclude<MessagePartnerState, "open">;
}

/** Yazilamayan sohbette mesaj kutusunun yerini alir: sebebi soyler, engeli ben koyduysam kaldirtir. */
export function MessageLockedBar({ username, state }: MessageLockedBarProps) {
    const t = useI18n();
    const queryClient = useQueryClient();

    const { mutate: unblock, isPending } = useMutation({
        meta: { suppressGlobalToast: true },
        mutationFn: () => unblockUser(username),
        onSuccess: () => {
            toast.success(t("profile.header.unblockSuccess"));
            queryClient.invalidateQueries({ queryKey: ["message-partner", username] });
            queryClient.invalidateQueries({ queryKey: ["profile"] });
            queryClient.invalidateQueries({ queryKey: ["blocked-users"] });
        },
        onError: () => toast.error(t("profile.header.unblockError")),
    });

    const hint = state === "blockedMe" ? t("messages.locked.blockedMeHint") : state === "blockedByMe" ? t("messages.locked.blockedByMeHint") : null;

    return (
        <div className="shrink-0 border-t border-border/40 bg-card/30 px-4 py-3">
            <div role="status" className="flex min-h-10 flex-wrap items-center gap-3 rounded-xl border border-border/40 bg-muted/40 px-4 py-2.5">
                <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{t(`messages.locked.${state}`)}</p>
                    {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
                </div>
                {state === "blockedByMe" ? (
                    <Button variant="outline" size="sm" className="cursor-pointer" onClick={() => unblock()} disabled={isPending}>
                        {t("messages.locked.unblock")}
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
