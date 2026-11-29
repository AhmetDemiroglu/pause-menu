"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getMessagePartner, getMessageThread, sendMessage } from "@/api/messages/messages.api";
import { AiInteractionLevel } from "@/models/profile/profile.model";
import { useAiConsent } from "@/core/components/other/ai-consent";
import { MessageLockedBar } from "@/core/components/other/messages/message-locked-bar";
import { AiInteractionSetting } from "@/core/components/other/ai-interaction-setting";
import { MessageDto, MessageForCreationDto } from "@/models/messages/message.model";
import { Button } from "@core/components/ui/button";
import { Textarea } from "@core/components/ui/textarea";
import { UserLink } from "@core/components/base/user-link";
import { useAuth } from "@core/hooks/use-auth";
import { useState, useRef, useEffect } from "react";
import { toast } from "sonner";
import dayjs from "dayjs";
import { Send, AlertTriangle, Loader, MessageSquare } from "lucide-react";
import { UnauthorizedAccess } from "@core/components/other/unauthorized-access";
import { AxiosError } from "axios";
import { useI18n } from "@/core/contexts/locale-context";
import { useLocalizedHref } from "@/core/hooks/use-localized-href";
import { useSignalR } from "@/core/contexts/signalr-context";
import { isAiConsentDeclined } from "@/core/lib/ai-consent-bridge";

export default function MessageThreadPage() {
    const params = useParams();
    const username = params.username as string;
    const { user } = useAuth();
    const t = useI18n();
    const localizeHref = useLocalizedHref();
    const queryClient = useQueryClient();
    const { connection, connectionStatus, joinConversation, leaveConversation } = useSignalR();

    const [messageContent, setMessageContent] = useState("");
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const { data: messages, isLoading, isError } = useQuery<MessageDto[]>({
        queryKey: ["messages", username],
        queryFn: () => getMessageThread(username),
        enabled: !!username && !!user,
        staleTime: 0,
        refetchOnMount: "always",
        // Silinmis hesapta 404: ekran bunu kilit satiriyla soyluyor, ayrica hata penceresi acilmaz.
        meta: { suppressGlobalToast: true },
        retry: (count, error) => count < 2 && !(error instanceof AxiosError && error.response?.status === 404),
    });

    // Karsi taraf ve yazma durumu: engel, kapali mesaj, silinmis hesap, AI etkilesim engeli. Profil ucu
    // gizli profilde 404 dondugu icin kullanilmaz; buradaki karar gonderimdeki sunucu kuraliyla aynidir.
    // Riza degisince yeniden sorulsun diye anahtarda kendi engel sebebim de var.
    const { profile: myProfile } = useAiConsent();
    const { data: partnerInfo } = useQuery({
        queryKey: ["message-partner", username, myProfile?.aiInteractionBlockReason ?? null],
        queryFn: () => getMessagePartner(username),
        enabled: !!username && !!user,
        staleTime: 0,
        refetchOnMount: "always",
        meta: { suppressGlobalToast: true },
        placeholderData: (previous, query) => (query?.queryKey[1] === username ? previous : undefined),
    });
    const partnerProfile = partnerInfo?.partner ?? undefined;
    const lockedState = partnerInfo && partnerInfo.state !== "open" ? partnerInfo.state : null;
    const aiBlockReason = partnerInfo?.aiInteractionBlockReason ?? null;
    // Kullanici bot mesajlarini kendi ayarinda kapatti: sunucu da gonderimi reddeder.
    const botMessagesOff = partnerProfile?.isAiAgent === true && !aiBlockReason && myProfile?.aiMessageLevel === AiInteractionLevel.Off;

    useEffect(() => {
        if (!username || connectionStatus !== "connected") return;

        joinConversation(username);
        return () => {
            leaveConversation(username);
        };
    }, [username, connectionStatus, joinConversation, leaveConversation]);

    // Thread acilinca backend GET okunmamislari okundu isaretler. Konusma listesi +
    // sayaci hemen tazele; boylece SignalR echo'su gecikse/dusse bile per-konusma rozeti
    // ve aggregate sayac aninda sifirlanir (acilista bayat rozet kalmaz).
    useEffect(() => {
        if (!messages) return;
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
        queryClient.invalidateQueries({ queryKey: ["recent-messages"] });
        queryClient.invalidateQueries({ queryKey: ["unread-message-count"] });
    }, [messages, queryClient]);

    useEffect(() => {
        if (!connection || !username) return;

        const handleReceiveMessage = (message: MessageDto) => {
            if (message.senderUsername !== username) return;

            queryClient.invalidateQueries({ queryKey: ["messages", username] });
            queryClient.invalidateQueries({ queryKey: ["conversations"] });
            queryClient.invalidateQueries({ queryKey: ["recent-messages"] });
            queryClient.invalidateQueries({ queryKey: ["unread-message-count"] });
        };

        connection.on("ReceiveMessage", handleReceiveMessage);
        return () => {
            connection.off("ReceiveMessage", handleReceiveMessage);
        };
    }, [connection, username, queryClient]);

    const sendMutation = useMutation({
        meta: { suppressGlobalToast: true },
        mutationFn: (data: MessageForCreationDto) => sendMessage(data),
        onSuccess: (sentMessage: MessageDto) => {
            setMessageContent("");
            queryClient.setQueryData<MessageDto[]>(["messages", username], (old) => {
                if (!old) return [sentMessage];
                if (old.some((m) => m.id === sentMessage.id)) return old;
                return [sentMessage, ...old];
            });
            queryClient.invalidateQueries({ queryKey: ["conversations"] });
            queryClient.invalidateQueries({ queryKey: ["recent-messages"] });
            scrollToBottom();
        },
        onError: (error: unknown) => {
            if (isAiConsentDeclined(error)) return;
            if (error instanceof AxiosError && (error.response as unknown as { isRateLimitError?: boolean })?.isRateLimitError) {
                return;
            }
            const reason = error instanceof AxiosError ? error.response?.data : null;
            toast.error(typeof reason === "string" && reason ? reason : t("messages.sendFailed"));
            // Sohbet acikken engellenmis ya da mesajlari kapanmis olabilir: yazma alani guncellensin.
            queryClient.invalidateQueries({ queryKey: ["message-partner", username] });
        },
    });

    const handleSend = () => {
        if (!messageContent.trim()) return;
        sendMutation.mutate({
            recipientUsername: username,
            content: messageContent.trim(),
        });
    };

    const isFirstRender = useRef(true);

    const scrollToBottom = (instant = false) => {
        messagesEndRef.current?.scrollIntoView({ behavior: instant ? "instant" : "smooth" });
    };

    useEffect(() => {
        scrollToBottom(isFirstRender.current);
        isFirstRender.current = false;
    }, [messages]);

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!user) {
        return <UnauthorizedAccess title={t("messages.viewLoginRequired")} description={t("messages.viewLoginRequiredDescription")} />;
    }

    // Thread'in karsi tarafi. MessageDto artik gonderen/aliciyi tam UserDto olarak tasiyor,
    // yani gercek ad ve isProfileAccessible buradan gelir. Eski yanitlar (ya da bos thread)
    // icin username + duz resim alanina duseriz.
    const currentUserId = parseInt(user.id || "0");
    const partner =
        messages && messages.length > 0
            ? messages[0].senderId === currentUserId
                ? messages[0].recipient
                : messages[0].sender
            : undefined;
    const partnerUser = partner ?? partnerProfile ?? {
        username,
        profileImageUrl:
            messages && messages.length > 0
                ? messages[0].senderId === currentUserId
                    ? messages[0].recipientProfileImageUrl
                    : messages[0].senderProfileImageUrl
                : undefined,
    };

    return (
        <div className="flex flex-col h-full">
            {/* Chat Header */}
            <div className="flex items-center gap-3 border-b border-border/40 px-5 py-3 shrink-0 bg-card/30">
                <UserLink
                    user={partnerUser}
                    variant="avatar"
                    avatarClassName="h-9 w-9 ring-2 ring-primary/20"
                    avatarFallback={username.charAt(0).toUpperCase()}
                />
                <div>
                    <h2 className="text-sm font-semibold leading-tight">
                        <UserLink user={partnerUser} variant="name" className="hover:underline" />
                    </h2>
                    {/* Cevrimici bilgisi tutulmuyor: sahte "Online" yerine kullanici adi. (Eskiden i18n
                        anahtari olmadigi icin ekrana ham "messages.online" basiliyordu.) */}
                    <p className="text-xs text-muted-foreground">@{username}</p>
                </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
                {messages && messages.length > 0 ? (
                    <div className="space-y-3">
                        {messages
                            .slice()
                            .reverse()
                            .map((message, index, arr) => {
                                const isOwnMessage = user?.id ? message.senderId === parseInt(user.id) : false;
                                const time = dayjs(message.sentAt).format("HH:mm");
                                const displayUsername = message.senderUsername;
                                // Gonderen tam UserDto olarak geliyor; eski yanitlar icin duz alanlara duseriz.
                                const senderUser = message.sender ?? {
                                    username: displayUsername,
                                    profileImageUrl: message.senderProfileImageUrl,
                                };

                                // Show avatar only if next message is from different sender or it's the last message
                                const nextMsg = arr[index + 1];
                                const isLastInGroup = !nextMsg || (nextMsg.senderId !== message.senderId);

                                return (
                                    <div key={message.id} className={`flex gap-2.5 ${isOwnMessage ? "justify-end" : "justify-start"}`}>
                                        {!isOwnMessage && (
                                            <div className="w-8 shrink-0">
                                                {isLastInGroup && (
                                                    <UserLink
                                                        user={senderUser}
                                                        variant="avatar"
                                                        avatarClassName="h-8 w-8"
                                                        avatarFallback={<span className="text-[10px]">{displayUsername.charAt(0).toUpperCase()}</span>}
                                                    />
                                                )}
                                            </div>
                                        )}

                                        <div className={`flex flex-col max-w-[65%] ${isOwnMessage ? "items-end" : "items-start"}`}>
                                            <div
                                                className={`rounded-2xl px-3.5 py-2 ${
                                                    isOwnMessage
                                                        ? "bg-primary text-primary-foreground rounded-br-md"
                                                        : "bg-muted rounded-bl-md"
                                                }`}
                                            >
                                                <p className="text-sm leading-relaxed wrap-break-word">{message.content}</p>
                                            </div>
                                            {isLastInGroup && (
                                                <span className={`text-[10px] text-muted-foreground mt-1 ${isOwnMessage ? "mr-1" : "ml-1"}`}>
                                                    {time}
                                                </span>
                                            )}
                                        </div>

                                        {isOwnMessage && (
                                            <div className="w-8 shrink-0">
                                                {isLastInGroup && (
                                                    <UserLink
                                                        user={senderUser}
                                                        variant="avatar"
                                                        avatarClassName="h-8 w-8"
                                                        avatarFallback={<span className="text-[10px]">{displayUsername.charAt(0).toUpperCase()}</span>}
                                                    />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        <div ref={messagesEndRef} />
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center h-full gap-3">
                        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                            <MessageSquare className="h-8 w-8 text-muted-foreground" />
                        </div>
                        <p className="text-sm text-muted-foreground">{lockedState ? t(`messages.locked.${lockedState}`) : isError ? t("common.genericError") : t("messages.noMessages")}</p>
                    </div>
                )}
            </div>

            {/* Security Warning */}
            <div className="flex items-center justify-center gap-1.5 px-4 py-1.5 shrink-0">
                <AlertTriangle className="h-3 w-3 shrink-0 text-muted-foreground/60" />
                <p className="text-[11px] text-muted-foreground/60">{t("messages.securityWarning")}</p>
            </div>

            {/* AI botu: riza yoksa ayar anahtari (onay penceresini acar) gosterilir. Riza olmadan
                gonderilen mesajda da sunucu 403 doner ve interceptor ayni pencereyi acar. */}
            {partnerProfile?.isAiAgent && !lockedState ? (
                <div className="shrink-0 border-t border-border/40 px-4 pt-3">
                    <p className="mb-2 text-[11px] text-muted-foreground">{t("ai.aboutAgent")}</p>
                    {aiBlockReason ? <AiInteractionSetting variant="compact" /> : null}
                    {botMessagesOff ? (
                        <Link href={`${localizeHref("/profile")}?section=ai`} className="mb-2 block text-xs font-medium underline-offset-2 hover:underline">
                            {t("ai.messagesOffNote")}
                        </Link>
                    ) : null}
                </div>
            ) : null}

            {/* Input Area */}
            {lockedState ? (
                <MessageLockedBar username={username} state={lockedState} />
            ) : (
                <div className="shrink-0 border-t border-border/40 bg-card/30 px-4 py-3">
                    <div className="flex items-end gap-2">
                        <Textarea
                            placeholder={t("messages.typeMessage")}
                            value={messageContent}
                            onChange={(e) => setMessageContent(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend();
                                }
                            }}
                            className="min-h-10 max-h-32 resize-none rounded-xl border-border/40 bg-background/50 text-sm"
                            rows={1}
                            disabled={aiBlockReason === "underage" || botMessagesOff}
                        />
                        <Button
                            onClick={handleSend}
                            disabled={aiBlockReason === "underage" || botMessagesOff || !messageContent.trim() || sendMutation.isPending}
                            size="icon"
                            className="h-10 w-10 shrink-0 rounded-xl"
                        >
                            <Send className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
