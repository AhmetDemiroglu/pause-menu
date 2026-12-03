"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { enUS, tr } from "date-fns/locale";
import { Eye, Loader2, Megaphone, MoreVertical, Pencil, Play, Plus, RotateCcw, Timer, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { storyAdminApi } from "@/api/admin/story-admin.api";
import { STORY_ADMIN_QUERY_KEY } from "@/core/components/admin/stories/story-editor";
import { DEFAULT_LIFETIME_HOURS, previewRingFromAdmin } from "@/core/components/admin/stories/story-editor-model";
import { LifetimeSelect } from "@/core/components/admin/stories/story-editor-panels";
import { DataPagination } from "@/core/components/other/data-pagination";
import { StoryViewer } from "@/core/components/other/stories/story-viewer";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/core/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/core/components/ui/avatar";
import { Button } from "@/core/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/core/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/core/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/core/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/core/components/ui/tabs";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { getImageUrl } from "@/core/lib/get-image-url";
import { cn } from "@/core/lib/utils";
import { buildLocalizedPathname } from "@/i18n/config";
import type { StoryAdmin, StoryRing, StoryState, StoryVisibility } from "@/models/story/story.model";

type ApiError = Error & { response?: { data?: { message?: string } } };

const PAGE_SIZE = 24;
const STATES: StoryState[] = ["live", "scheduled", "draft", "archived"];
const EMPTY_SEEN: ReadonlySet<number> = new Set();

/**
 * Admin "Hikayeler": yayindaki, zamanli, taslak ve arsivdeki hikayeler; gorunurluk salteri.
 * Arsivdeki hikaye silinmez: yeniden yayina alinabilir, duzenlenebilir, izlenme sayisi korunur.
 */
export default function StoryAdminPage() {
    const t = useI18n();
    const locale = useCurrentLocale();
    const router = useRouter();
    const pathname = usePathname();
    const params = useSearchParams();
    const queryClient = useQueryClient();

    const requested = params.get("tab") as StoryState | null;
    const tab: StoryState = requested && STATES.includes(requested) ? requested : "live";
    const [page, setPage] = useState(1);
    const [preview, setPreview] = useState<StoryRing | null>(null);
    const [viewersOf, setViewersOf] = useState<StoryAdmin | null>(null);
    const [deleting, setDeleting] = useState<StoryAdmin | null>(null);
    const [republishing, setRepublishing] = useState<StoryAdmin | null>(null);
    const [lifetime, setLifetime] = useState(DEFAULT_LIFETIME_HOURS);

    const list = useQuery({
        queryKey: [...STORY_ADMIN_QUERY_KEY, "list", tab, page],
        queryFn: () => storyAdminApi.list(tab, page, PAGE_SIZE),
        placeholderData: keepPreviousData,
    });
    const settings = useQuery({ queryKey: [...STORY_ADMIN_QUERY_KEY, "settings"], queryFn: storyAdminApi.getSettings });

    const refresh = () => queryClient.invalidateQueries({ queryKey: STORY_ADMIN_QUERY_KEY });
    const onError = (error: ApiError) => toast.error(t("storyAdmin.errors.action"), { description: error.response?.data?.message ?? undefined });

    const visibility = useMutation({
        mutationFn: (value: StoryVisibility) => storyAdminApi.updateSettings({ visibility: value }),
        onSuccess: (data) => {
            queryClient.setQueryData([...STORY_ADMIN_QUERY_KEY, "settings"], data);
            toast.success(t(`storyAdmin.visibility.saved.${data.visibility}`));
        },
        onError,
    });
    const unpublish = useMutation({
        mutationFn: (id: number) => storyAdminApi.unpublish(id),
        onSuccess: () => {
            toast.success(t("storyAdmin.toasts.unpublished"));
            void refresh();
        },
        onError,
    });
    const publish = useMutation({
        mutationFn: (story: StoryAdmin) => storyAdminApi.publish(story.id, { lifetimeHours: story.kind === "free" ? lifetime : null }),
        onSuccess: () => {
            toast.success(t("storyAdmin.toasts.published"));
            setRepublishing(null);
            void refresh();
        },
        onError,
    });
    const remove = useMutation({
        mutationFn: (id: number) => storyAdminApi.remove(id),
        onSuccess: () => {
            toast.success(t("storyAdmin.toasts.deleted"));
            setDeleting(null);
            void refresh();
        },
        onError,
    });

    const setTab = (next: string) => {
        setPage(1);
        router.replace(`${pathname}?tab=${next}`);
    };

    const counts: Record<StoryState, number> = {
        live: list.data?.liveCount ?? 0,
        scheduled: list.data?.scheduledCount ?? 0,
        draft: list.data?.draftCount ?? 0,
        archived: list.data?.archivedCount ?? 0,
    };

    const openPreview = (story: StoryAdmin) => {
        const ring = previewRingFromAdmin(story);
        if (ring) setPreview(ring);
        else toast.error(t("storyAdmin.errors.noImage"));
    };

    const items = list.data?.items ?? [];
    const newHref = (kind: string) => buildLocalizedPathname(`/story-admin/new?kind=${kind}`, locale);

    return (
        <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
            <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                    <h1 className="text-2xl font-bold">{t("storyAdmin.title")}</h1>
                    <p className="text-muted-foreground text-sm">{t("storyAdmin.subtitle")}</p>
                </div>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button>
                            <Plus className="size-4" /> {t("storyAdmin.actions.new")}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuItem asChild>
                            <Link href={newHref("countdown")} className="flex items-start gap-3">
                                <Timer className="mt-0.5 size-4" />
                                <span>
                                    <span className="block font-medium">{t("storyAdmin.kinds.countdown")}</span>
                                    <span className="text-muted-foreground block text-xs">{t("storyAdmin.kinds.countdownHint")}</span>
                                </span>
                            </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                            <Link href={newHref("free")} className="flex items-start gap-3">
                                <Megaphone className="mt-0.5 size-4" />
                                <span>
                                    <span className="block font-medium">{t("storyAdmin.kinds.free")}</span>
                                    <span className="text-muted-foreground block text-xs">{t("storyAdmin.kinds.freeHint")}</span>
                                </span>
                            </Link>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <div className="bg-card flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3">
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{t("storyAdmin.visibility.title")}</p>
                    <p className="text-muted-foreground text-xs">{settings.data ? t(`storyAdmin.visibility.hint.${settings.data.visibility}`) : " "}</p>
                </div>
                <Select value={settings.data?.visibility} onValueChange={(value) => visibility.mutate(value as StoryVisibility)} disabled={!settings.data || visibility.isPending}>
                    <SelectTrigger className="w-48">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="off">{t("storyAdmin.visibility.options.off")}</SelectItem>
                        <SelectItem value="admins">{t("storyAdmin.visibility.options.admins")}</SelectItem>
                        <SelectItem value="everyone">{t("storyAdmin.visibility.options.everyone")}</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            <Tabs value={tab} onValueChange={setTab}>
                <TabsList className="h-auto max-w-full flex-wrap justify-start">
                    {STATES.map((state) => (
                        <TabsTrigger key={state} value={state} className="gap-2 px-3 py-1.5">
                            {t(`storyAdmin.states.${state}`)}
                            <span className="bg-background/70 text-muted-foreground rounded-full px-1.5 text-xs tabular-nums">{counts[state]}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>

            {list.isLoading ? (
                <div className="flex h-48 items-center justify-center">
                    <Loader2 className="text-muted-foreground size-6 animate-spin" />
                </div>
            ) : list.isError ? (
                <p className="text-muted-foreground py-12 text-center text-sm">{t("storyAdmin.errors.load")}</p>
            ) : items.length === 0 ? (
                <div className="rounded-xl border border-dashed py-14 text-center">
                    <p className="text-sm font-medium">{t(`storyAdmin.empty.${tab}`)}</p>
                    <p className="text-muted-foreground mt-1 text-xs">{t("storyAdmin.empty.hint")}</p>
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                    {items.map((story) => (
                        <StoryCard
                            key={story.id}
                            story={story}
                            onPreview={() => openPreview(story)}
                            onViewers={() => setViewersOf(story)}
                            onUnpublish={() => unpublish.mutate(story.id)}
                            onRepublish={() => {
                                setLifetime(DEFAULT_LIFETIME_HOURS);
                                setRepublishing(story);
                            }}
                            onDelete={() => setDeleting(story)}
                        />
                    ))}
                </div>
            )}

            <DataPagination page={page} pageSize={PAGE_SIZE} totalCount={list.data?.totalCount ?? 0} onPageChange={setPage} />

            {preview ? <StoryViewer rings={[preview]} startRing={0} seenIds={EMPTY_SEEN} onClose={() => setPreview(null)} preview /> : null}

            <ViewersDialog story={viewersOf} onClose={() => setViewersOf(null)} />

            <Dialog open={republishing !== null} onOpenChange={(open) => (open ? null : setRepublishing(null))}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t("storyAdmin.republish.title")}</DialogTitle>
                        <DialogDescription>
                            {republishing?.kind === "free" ? t("storyAdmin.republish.free") : t("storyAdmin.republish.countdown")}
                        </DialogDescription>
                    </DialogHeader>
                    {republishing?.kind === "free" ? <LifetimeSelect value={lifetime} onChange={setLifetime} /> : null}
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRepublishing(null)}>
                            {t("common.cancel")}
                        </Button>
                        <Button onClick={() => republishing && publish.mutate(republishing)} disabled={publish.isPending}>
                            {publish.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                            {t("storyAdmin.actions.republish")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AlertDialog open={deleting !== null} onOpenChange={(open) => (open ? null : setDeleting(null))}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("storyAdmin.delete.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("storyAdmin.delete.description")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-white hover:bg-destructive/90"
                            onClick={(event) => {
                                event.preventDefault();
                                if (deleting) remove.mutate(deleting.id);
                            }}
                        >
                            {t("storyAdmin.actions.delete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

function StoryCard({
    story,
    onPreview,
    onViewers,
    onUnpublish,
    onRepublish,
    onDelete,
}: {
    story: StoryAdmin;
    onPreview: () => void;
    onViewers: () => void;
    onUnpublish: () => void;
    onRepublish: () => void;
    onDelete: () => void;
}) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const dateLocale = locale === "tr" ? tr : enUS;
    const distance = (value: string) => formatDistanceToNowStrict(new Date(value), { locale: dateLocale });

    const title = story.kind === "countdown" ? (story.game?.name ?? t("storyAdmin.kinds.countdown")) : t("storyAdmin.kinds.free");
    const editHref = buildLocalizedPathname(`/story-admin/${story.id}`, locale);

    let status: string;
    if (story.state === "draft") status = t("storyAdmin.card.draft", { time: distance(story.updatedAt) });
    else if (story.state === "scheduled" && story.publishedAt) status = t("storyAdmin.card.scheduled", { time: distance(story.publishedAt) });
    else if (story.state === "live") {
        status =
            story.kind === "countdown" && story.datePending
                ? story.tentativeYear
                    ? t("storyAdmin.card.pendingYear", { year: story.tentativeYear })
                    : t("storyAdmin.card.pending")
                : story.kind === "countdown" && story.targetUtc
                ? new Date(story.targetUtc).getTime() > Date.now()
                    ? t("storyAdmin.card.releaseIn", { time: distance(story.targetUtc) })
                    : t("storyAdmin.card.released")
                : story.expiresAt
                  ? t("storyAdmin.card.endsIn", { time: distance(story.expiresAt) })
                  : "";
    } else status = t(`storyAdmin.card.archive.${story.archiveReason ?? "expired"}`);

    return (
        <div className="group relative">
            <button
                type="button"
                onClick={onPreview}
                aria-label={t("storyAdmin.actions.preview")}
                className="bg-muted relative block aspect-[9/16] w-full overflow-hidden rounded-2xl border text-left"
            >
                {story.mediaUrl ? (
                    <img src={story.mediaUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                ) : (
                    <span className="absolute inset-0 bg-gradient-to-br from-[#14101F] via-[#3B1D6E] to-[#7A1FD0]" />
                )}
                <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/40" />

                <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
                    {story.kind === "countdown" ? <Timer className="size-3" /> : <Megaphone className="size-3" />}
                    {story.kind === "countdown" ? t("storyAdmin.kinds.countdownShort") : t("storyAdmin.kinds.freeShort")}
                </span>

                <span className="absolute inset-x-0 bottom-0 p-3">
                    <span className="block truncate text-sm font-semibold text-white">{title}</span>
                    <span className={cn("block truncate text-xs", story.state === "live" ? "text-emerald-300" : "text-white/75")}>{status}</span>
                </span>
            </button>

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("storyAdmin.card.menu")}
                        className="absolute top-1.5 right-1.5 size-8 rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75 hover:text-white"
                    >
                        <MoreVertical className="size-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                        <Link href={editHref}>
                            <Pencil className="size-4" /> {t("storyAdmin.actions.edit")}
                        </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onPreview}>
                        <Play className="size-4" /> {t("storyAdmin.actions.preview")}
                    </DropdownMenuItem>
                    {story.state === "live" || story.state === "scheduled" ? (
                        <DropdownMenuItem onClick={onUnpublish}>
                            <Undo2 className="size-4" /> {t("storyAdmin.actions.unpublish")}
                        </DropdownMenuItem>
                    ) : null}
                    {story.state === "archived" || story.state === "draft" ? (
                        <DropdownMenuItem onClick={onRepublish} disabled={!story.mediaUrl}>
                            <RotateCcw className="size-4" /> {story.state === "draft" ? t("storyAdmin.actions.publish") : t("storyAdmin.actions.republish")}
                        </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
                        <Trash2 className="size-4" /> {t("storyAdmin.actions.delete")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <button
                type="button"
                onClick={onViewers}
                aria-label={t("storyAdmin.viewers.open", { count: story.viewCount })}
                className="text-muted-foreground hover:text-foreground mt-2 flex items-center gap-1.5 text-sm font-medium"
            >
                <Eye className="size-4" />
                <span className="tabular-nums">{story.viewCount}</span>
            </button>
        </div>
    );
}

function ViewersDialog({ story, onClose }: { story: StoryAdmin | null; onClose: () => void }) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const [page, setPage] = useState(1);
    const storyId = story?.id;

    const viewers = useQuery({
        queryKey: [...STORY_ADMIN_QUERY_KEY, "viewers", storyId, page],
        queryFn: () => storyAdminApi.viewers(storyId!, page, 50),
        enabled: storyId != null,
        placeholderData: keepPreviousData,
    });

    const formatTime = (value: string) => new Date(value).toLocaleString(locale === "tr" ? "tr-TR" : "en-US", { dateStyle: "medium", timeStyle: "short" });

    return (
        <Dialog
            open={story !== null}
            onOpenChange={(open) => {
                if (!open) {
                    setPage(1);
                    onClose();
                }
            }}
        >
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("storyAdmin.viewers.title", { count: viewers.data?.totalCount ?? story?.viewCount ?? 0 })}</DialogTitle>
                    <DialogDescription>{t("storyAdmin.viewers.description")}</DialogDescription>
                </DialogHeader>

                <div className="max-h-[55dvh] space-y-1 overflow-y-auto">
                    {viewers.isLoading ? (
                        <div className="flex h-24 items-center justify-center">
                            <Loader2 className="text-muted-foreground size-5 animate-spin" />
                        </div>
                    ) : (viewers.data?.items.length ?? 0) === 0 ? (
                        <p className="text-muted-foreground py-8 text-center text-sm">{t("storyAdmin.viewers.empty")}</p>
                    ) : (
                        viewers.data!.items.map((viewer) => (
                            <Link
                                key={viewer.userId}
                                href={buildLocalizedPathname(`/profiles/${viewer.username}`, locale)}
                                className="hover:bg-muted flex items-center gap-3 rounded-lg p-2"
                            >
                                <Avatar className="size-9">
                                    <AvatarImage src={getImageUrl(viewer.profileImageUrl)} alt="" />
                                    <AvatarFallback>{viewer.username.charAt(0).toUpperCase()}</AvatarFallback>
                                </Avatar>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium">{viewer.firstName || viewer.username}</span>
                                    <span className="text-muted-foreground block truncate text-xs">@{viewer.username}</span>
                                </span>
                                <span className="text-muted-foreground shrink-0 text-xs">{formatTime(viewer.lastViewedAt)}</span>
                            </Link>
                        ))
                    )}
                </div>

                <DataPagination page={page} pageSize={50} totalCount={viewers.data?.totalCount ?? 0} onPageChange={setPage} />
            </DialogContent>
        </Dialog>
    );
}
