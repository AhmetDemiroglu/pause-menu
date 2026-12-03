"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, ArrowUpRight, CalendarClock, Eye, Gamepad2, Image as ImageIcon, Link2, Loader2, Send, Stamp, Timer, Type } from "lucide-react";
import { toast } from "sonner";

import { storyAdminApi } from "@/api/admin/story-admin.api";
import { bodyFontFamily } from "@/core/assets/fonts/body-font";
import { brandFont } from "@/core/assets/fonts/brand-font";
import { displayFont } from "@/core/assets/fonts/display-font";
import brandMark from "@core/assets/brand-mark.png";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { Badge } from "@/core/components/ui/badge";
import { Button } from "@/core/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/core/components/ui/tabs";
import { StoryViewer } from "@/core/components/other/stories/story-viewer";
import { getGameImageUrl, getRingImageUrl } from "@/core/lib/get-image-url";
import { downscaleImage } from "@/core/lib/image-utils";
import {
    bakeStoryDoc,
    createLogoLayer,
    createTextLayer,
    STORY_MAX_LOGOS,
    type StoryBackground,
    type StoryFontFamilies,
    type StoryLogoAssets,
    type StoryLogoLayer,
    type StoryTextLayer,
} from "@/core/lib/story-render";
import { buildLocalizedPathname } from "@/i18n/config";
import type { StoryAdmin, StoryGame, StoryKind, StoryRing } from "@/models/story/story.model";
import {
    createEditorState,
    DEFAULT_LIFETIME_HOURS,
    editorStateFromStory,
    previewLink,
    previewRing,
    previewTargetUtc,
    tentativeYear,
    toSaveDto,
    type StoryEditorState,
} from "./story-editor-model";
import { BackgroundPanel, CountdownPanel, GamePanel, LinkPanel, LogoPanel, PublishPanel, TextPanel, type StoryPublishOptions } from "./story-editor-panels";
import { loadStoryLogos } from "./story-logos";
import { StoryStage, type StorySelection, type StoryStageImage } from "./story-stage";

type ApiError = Error & { response?: { data?: { message?: string } } };

export const STORY_ADMIN_QUERY_KEY = ["story-admin"];

const FAMILIES: StoryFontFamilies = {
    inter: bodyFontFamily,
    anton: brandFont.style.fontFamily,
    shrikhand: displayFont.style.fontFamily,
};

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

async function imageFromBlob(blob: Blob): Promise<StoryStageImage & { url: string }> {
    const url = URL.createObjectURL(blob);
    const element = new window.Image();
    element.decoding = "async";
    element.src = url;
    await element.decode();
    return { element, width: element.naturalWidth, height: element.naturalHeight, url };
}

/**
 * Hikaye duzenleyicisi: solda 9:16 sahne, sagda paneller.
 *
 * Kaydederken sahne (arka plan + yazilar) tek gorsele basilir ve yuklenir; sayac ve baglanti
 * canli kalir. Katmanlar LayersJson'da saklandigi icin hikaye sonradan yeniden duzenlenebilir.
 * Arka plan her zaman API uzerinden blob olarak alinir: baska kokenden gelen gorsel canvas'i
 * kirletir ve basim hata verir.
 */
export function StoryEditor({ storyId, initialKind = "free" }: { storyId?: number; initialKind?: StoryKind }) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const router = useRouter();
    const queryClient = useQueryClient();

    const [state, setState] = useState<StoryEditorState | null>(storyId ? null : () => createEditorState(initialKind));
    const [story, setStory] = useState<StoryAdmin | null>(null);
    const [image, setImage] = useState<(StoryStageImage & { url: string }) | null>(null);
    const [imageLoading, setImageLoading] = useState(false);
    const [selection, setSelection] = useState<StorySelection>(null);
    const [tab, setTab] = useState(initialKind === "countdown" && !storyId ? "game" : "background");
    const [busy, setBusy] = useState<"save" | "publish" | "preview" | null>(null);
    const [preview, setPreview] = useState<StoryRing | null>(null);
    const [options, setOptions] = useState<StoryPublishOptions>({
        lifetimeHours: DEFAULT_LIFETIME_HOURS,
        scheduled: false,
        scheduleDate: undefined,
        scheduleTime: "12:00",
    });
    const [logoAssets, setLogoAssets] = useState<StoryLogoAssets>({});
    const pendingFile = useRef<File | null>(null);

    useEffect(() => {
        let alive = true;
        void loadStoryLogos().then((assets) => {
            if (alive) setLogoAssets(assets);
        });
        return () => {
            alive = false;
        };
    }, []);
    const imageToken = useRef(0);
    const previewUrl = useRef<string | null>(null);

    const fail = useCallback(
        (error: unknown, fallback: string) => {
            const apiError = error as ApiError;
            toast.error(fallback, { description: apiError?.response?.data?.message ?? undefined });
        },
        [],
    );

    const replaceImage = useCallback((next: (StoryStageImage & { url: string }) | null) => {
        setImage((current) => {
            if (current) URL.revokeObjectURL(current.url);
            return next;
        });
    }, []);

    const loadRemoteImage = useCallback(
        async (url: string) => {
            const token = ++imageToken.current;
            setImageLoading(true);
            try {
                const blob = await storyAdminApi.imageSource(url);
                const loaded = await imageFromBlob(blob);
                if (token === imageToken.current) replaceImage(loaded);
                else URL.revokeObjectURL(loaded.url);
            } catch (error) {
                if (token === imageToken.current) fail(error, t("storyAdmin.errors.image"));
            } finally {
                if (token === imageToken.current) setImageLoading(false);
            }
        },
        [fail, replaceImage, t],
    );

    const existing = useQuery({
        queryKey: [...STORY_ADMIN_QUERY_KEY, "detail", storyId],
        queryFn: () => storyAdminApi.get(storyId!),
        enabled: storyId != null,
        staleTime: Infinity,
        gcTime: 0,
    });

    // Kayitli hikaye: durum ve arka plan gorseli bir kez kurulur.
    useEffect(() => {
        if (!existing.data || state) return;
        const loaded = editorStateFromStory(existing.data);
        setStory(existing.data);
        setState(loaded);
        setTab(loaded.kind === "countdown" && !loaded.game ? "game" : "background");

        const background = loaded.doc.background;
        if (background.source === "upload" && loaded.backgroundUrl) void loadRemoteImage(loaded.backgroundUrl);
        else if (background.source === "game" && background.sourceUrl) void loadRemoteImage(background.sourceUrl);
    }, [existing.data, loadRemoteImage, state]);

    useEffect(
        () => () => {
            if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
        },
        [],
    );

    const update = useCallback((patch: Partial<StoryEditorState>) => setState((current) => (current ? { ...current, ...patch } : current)), []);

    const updateBackground = useCallback(
        (patch: Partial<StoryBackground>) =>
            setState((current) => (current ? { ...current, doc: { ...current.doc, background: { ...current.doc.background, ...patch } } } : current)),
        [],
    );

    const updateText = useCallback(
        (id: string, patch: Partial<StoryTextLayer>) =>
            setState((current) =>
                current ? { ...current, doc: { ...current.doc, texts: current.doc.texts.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)) } } : current,
            ),
        [],
    );

    const updateLogo = useCallback(
        (id: string, patch: Partial<StoryLogoLayer>) =>
            setState((current) =>
                current ? { ...current, doc: { ...current.doc, logos: current.doc.logos.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)) } } : current,
            ),
        [],
    );

    const addLogo = (logo: string) => {
        if (!state || state.doc.logos.length >= STORY_MAX_LOGOS) return;
        const layer = createLogoLayer(logo);
        setState((current) => (current ? { ...current, doc: { ...current.doc, logos: [...current.doc.logos, layer] } } : current));
        setSelection({ type: "logo", id: layer.id });
    };

    const removeLogo = (id: string) => {
        setState((current) => (current ? { ...current, doc: { ...current.doc, logos: current.doc.logos.filter((layer) => layer.id !== id) } } : current));
        setSelection(null);
    };

    const updateCountdown = useCallback(
        (patch: Partial<StoryEditorState["countdown"]>) => setState((current) => (current ? { ...current, countdown: { ...current.countdown, ...patch } } : current)),
        [],
    );

    const applyGameImage = useCallback(
        (game: StoryGame | null) => {
            const source = game?.backgroundImage ?? game?.coverImage;
            if (!source) return;
            const url = getGameImageUrl(source, 1920) ?? source;
            pendingFile.current = null;
            updateBackground({ source: "game", sourceUrl: url, zoom: 1, offsetX: 0, offsetY: 0 });
            void loadRemoteImage(url);
        },
        [loadRemoteImage, updateBackground],
    );

    const pickGame = (game: StoryGame) => {
        // "Kesin degil" isareti o oyunun tarihine aitti: yeni oyunda sifirdan baslar.
        update({ game, unconfirmed: false });
        // Gorsel yuklenmediyse varsayilan arka plan oyunun katalog gorselidir.
        if (state?.doc.background.source !== "upload") applyGameImage(game);
        setTab("background");
    };

    const uploadBackground = async (file: File) => {
        if (!file.type.startsWith("image/") || file.size > MAX_SOURCE_BYTES) {
            toast.error(t("storyAdmin.errors.imageType"));
            return;
        }
        const token = ++imageToken.current;
        setImageLoading(true);
        try {
            const loaded = await imageFromBlob(file);
            if (token !== imageToken.current) {
                URL.revokeObjectURL(loaded.url);
                return;
            }
            pendingFile.current = file;
            replaceImage(loaded);
            updateBackground({ source: "upload", sourceUrl: null, zoom: 1, offsetX: 0, offsetY: 0 });
        } catch {
            toast.error(t("storyAdmin.errors.imageType"));
        } finally {
            if (token === imageToken.current) setImageLoading(false);
        }
    };

    const removeImage = () => {
        imageToken.current += 1;
        pendingFile.current = null;
        replaceImage(null);
        updateBackground({ source: null, sourceUrl: null, zoom: 1, offsetX: 0, offsetY: 0 });
    };

    const addText = () => {
        const layer = createTextLayer(t("storyAdmin.text.sample"));
        setState((current) => (current ? { ...current, doc: { ...current.doc, texts: [...current.doc.texts, layer] } } : current));
        setSelection({ type: "text", id: layer.id });
        setTab("text");
    };

    const removeText = (id: string) => {
        setState((current) => (current ? { ...current, doc: { ...current.doc, texts: current.doc.texts.filter((layer) => layer.id !== id) } } : current));
        setSelection(null);
    };

    const select = (next: StorySelection) => {
        setSelection(next);
        if (next?.type === "text") setTab("text");
        else if (next?.type === "logo") setTab("logo");
        else if (next?.type === "countdown") setTab("countdown");
    };

    const targetUtc = state ? previewTargetUtc(state.game, state.manualDate, state.releaseTime, state.unconfirmed) : null;
    // Oyun secildi ama kesin tarih yok: ornek sure yerine bekleme plakasi (yayinda da boyle gorunur).
    const pending = state?.kind === "countdown" && state.game && !targetUtc ? { year: tentativeYear(state.game, state.unconfirmed) } : null;
    const link = state ? previewLink(state) : null;
    const title = state?.kind === "countdown" ? (state.game?.name ?? t("storyAdmin.kinds.countdown")) : "Pause Menu";
    const ringImage = state?.kind === "countdown" ? (state.game?.backgroundImage ?? state.game?.coverImage ?? null) : null;

    const countdownLayout = useMemo(
        () => (state?.kind === "countdown" && !state.countdownHidden ? { targetUtc, pending, ...state.countdown } : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [state?.kind, state?.countdown, state?.countdownHidden, targetUtc, pending?.year, pending === null],
    );

    const validate = (publishing: boolean): boolean => {
        if (!state) return false;
        if (state.kind === "countdown" && !state.game) {
            toast.error(t("storyAdmin.errors.gameRequired"));
            setTab("game");
            return false;
        }
        if (publishing && options.scheduled && !options.scheduleDate) {
            toast.error(t("storyAdmin.errors.scheduleRequired"));
            setTab("publish");
            return false;
        }
        return true;
    };

    const bake = async () => {
        if (!state) throw new Error("state");
        // Logolar yuklenmeden basilirsa gorselde eksik kalir: basimdan once beklenir.
        const assets = await loadStoryLogos();
        return bakeStoryDoc(state.doc, image?.element ?? null, image ? { width: image.width, height: image.height } : null, FAMILIES, assets);
    };

    const persist = async (publishing: boolean) => {
        if (!state || busy || !validate(publishing)) return;
        setBusy(publishing ? "publish" : "save");
        try {
            const baked = await bake();
            const media = await storyAdminApi.uploadImage(baked, 1920);

            let backgroundUrl: string | null = null;
            if (state.doc.background.source === "upload") {
                backgroundUrl = state.backgroundUrl;
                if (pendingFile.current) {
                    const original = await downscaleImage(pendingFile.current, 1920);
                    backgroundUrl = (await storyAdminApi.uploadImage(original, 1920)).url;
                    pendingFile.current = null;
                }
            }

            const dto = toSaveDto(state, media.url, backgroundUrl);
            let saved = story ? await storyAdminApi.update(story.id, dto) : await storyAdminApi.create(dto);

            if (publishing) {
                const publishAt =
                    options.scheduled && options.scheduleDate
                        ? new Date(`${format(options.scheduleDate, "yyyy-MM-dd")}T${options.scheduleTime || "12:00"}:00`).toISOString()
                        : null;
                saved = await storyAdminApi.publish(saved.id, { publishAt, lifetimeHours: state.kind === "free" ? options.lifetimeHours : null });
            }

            await queryClient.invalidateQueries({ queryKey: STORY_ADMIN_QUERY_KEY });
            setStory(saved);
            setState((current) => (current ? { ...current, backgroundUrl } : current));

            if (publishing) {
                toast.success(saved.state === "scheduled" ? t("storyAdmin.toasts.scheduled") : t("storyAdmin.toasts.published"));
                router.push(buildLocalizedPathname(`/story-admin?tab=${saved.state === "scheduled" ? "scheduled" : "live"}`, locale));
            } else {
                toast.success(t("storyAdmin.toasts.saved"));
                if (!storyId) router.replace(buildLocalizedPathname(`/story-admin/${saved.id}`, locale));
            }
        } catch (error) {
            fail(error, t("storyAdmin.errors.save"));
        } finally {
            setBusy(null);
        }
    };

    const openPreview = async () => {
        if (!state || busy) return;
        setBusy("preview");
        try {
            const baked = await bake();
            if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
            previewUrl.current = URL.createObjectURL(baked);
            setPreview(
                previewRing({
                    id: story?.id ?? 0,
                    kind: state.kind,
                    mediaUrl: previewUrl.current,
                    durationSeconds: state.durationSeconds,
                    title,
                    imageUrl: ringImage,
                    targetUtc,
                    pending,
                    countdownHidden: state.countdownHidden,
                    countdown: state.countdown,
                    link,
                }),
            );
        } catch (error) {
            fail(error, t("storyAdmin.errors.image"));
        } finally {
            setBusy(null);
        }
    };

    if (!state) {
        return (
            <div className="flex h-64 items-center justify-center">
                {existing.isError ? <p className="text-muted-foreground text-sm">{t("storyAdmin.errors.load")}</p> : <Loader2 className="text-muted-foreground size-6 animate-spin" />}
            </div>
        );
    }

    const isLive = story?.state === "live" || story?.state === "scheduled";
    const heading = story ? t("storyAdmin.editor.editTitle") : state.kind === "countdown" ? t("storyAdmin.editor.newCountdown") : t("storyAdmin.editor.newFree");
    const publishLabel = options.scheduled ? t("storyAdmin.actions.schedule") : story?.state === "archived" ? t("storyAdmin.actions.republish") : t("storyAdmin.actions.publish");

    const tabs: { id: string; label: string; icon: typeof Timer }[] = [
        ...(state.kind === "countdown" ? [{ id: "game", label: t("storyAdmin.tabs.game"), icon: Gamepad2 }] : []),
        { id: "background", label: t("storyAdmin.tabs.background"), icon: ImageIcon },
        ...(state.kind === "countdown" ? [{ id: "countdown", label: t("storyAdmin.tabs.countdown"), icon: Timer }] : []),
        { id: "text", label: t("storyAdmin.tabs.text"), icon: Type },
        { id: "logo", label: t("storyAdmin.tabs.logo"), icon: Stamp },
        { id: "link", label: t("storyAdmin.tabs.link"), icon: Link2 },
        { id: "publish", label: t("storyAdmin.tabs.publish"), icon: CalendarClock },
    ];

    return (
        <div className="mx-auto max-w-[1200px] p-4 md:p-6">
            <div className="mb-5 flex flex-wrap items-center gap-3">
                <Button variant="ghost" size="icon" asChild>
                    <Link href={buildLocalizedPathname("/story-admin", locale)} aria-label={t("storyAdmin.editor.back")}>
                        <ArrowLeft className="size-5" />
                    </Link>
                </Button>
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-xl font-bold">{heading}</h1>
                    <p className="text-muted-foreground text-sm">{state.kind === "countdown" ? t("storyAdmin.kinds.countdown") : t("storyAdmin.kinds.free")}</p>
                </div>
                {story ? <Badge variant={story.state === "live" ? "default" : "secondary"}>{t(`storyAdmin.states.${story.state}`)}</Badge> : null}
                <Button variant="outline" onClick={openPreview} disabled={busy !== null}>
                    {busy === "preview" ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
                    {t("storyAdmin.actions.preview")}
                </Button>
                <Button variant={isLive ? "default" : "outline"} onClick={() => persist(false)} disabled={busy !== null}>
                    {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : null}
                    {isLive ? t("storyAdmin.actions.saveLive") : t("storyAdmin.actions.saveDraft")}
                </Button>
                {isLive ? null : (
                    <Button onClick={() => persist(true)} disabled={busy !== null}>
                        {busy === "publish" ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                        {publishLabel}
                    </Button>
                )}
            </div>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
                <div className="flex flex-col items-center">
                    <div className="w-full max-w-[380px] rounded-[2.5rem] lg:max-w-[min(380px,calc((100dvh-12rem)*9/16))] bg-[#14101F] p-3 shadow-2xl ring-1 ring-black/10 lg:sticky lg:top-6 dark:ring-white/10">
                        <StoryStage
                            doc={state.doc}
                            image={image}
                            families={FAMILIES}
                            logoAssets={logoAssets}
                            onLogoChange={updateLogo}
                            countdown={countdownLayout}
                            selection={selection}
                            onSelect={select}
                            onTextChange={updateText}
                            onCountdownChange={updateCountdown}
                            onBackgroundChange={updateBackground}
                            chrome={<StageChrome title={title} imageUrl={ringImage} linkLabel={link ? link.label || (link.kind === "game" ? t("stories.linkGame") : t("stories.linkOpen")) : null} linkKind={link?.kind} />}
                        />
                    </div>
                    <p className="text-muted-foreground mt-3 max-w-[380px] text-center text-xs">{t("storyAdmin.editor.stageHint")}</p>
                </div>

                <Tabs value={tab} onValueChange={setTab} className="min-w-0">
                    <TabsList className="grid h-auto w-full" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
                        {tabs.map(({ id, label, icon: Icon }) => (
                            <TabsTrigger key={id} value={id} className="h-auto flex-col gap-1 px-1 py-2 text-[11px]">
                                <Icon className="size-4" />
                                <span className="max-w-full truncate">{label}</span>
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    <div className="bg-card rounded-xl border p-4">
                        {state.kind === "countdown" ? (
                            <TabsContent value="game">
                                <GamePanel state={state} update={update} onPickGame={pickGame} />
                            </TabsContent>
                        ) : null}
                        <TabsContent value="background">
                            <BackgroundPanel
                                background={state.doc.background}
                                hasImage={image !== null}
                                loading={imageLoading}
                                game={state.game}
                                onChange={updateBackground}
                                onUpload={uploadBackground}
                                onUseGameImage={() => applyGameImage(state.game)}
                                onRemoveImage={removeImage}
                            />
                        </TabsContent>
                        {state.kind === "countdown" ? (
                            <TabsContent value="countdown">
                                <CountdownPanel state={state} update={update} />
                            </TabsContent>
                        ) : null}
                        <TabsContent value="text">
                            <TextPanel
                                texts={state.doc.texts}
                                selectedId={selection?.type === "text" ? selection.id : null}
                                onSelect={(id) => setSelection({ type: "text", id })}
                                onAdd={addText}
                                onChange={updateText}
                                onRemove={removeText}
                            />
                        </TabsContent>
                        <TabsContent value="logo">
                            <LogoPanel
                                logos={state.doc.logos}
                                selectedId={selection?.type === "logo" ? selection.id : null}
                                onSelect={(id) => setSelection({ type: "logo", id })}
                                onAdd={addLogo}
                                onChange={updateLogo}
                                onRemove={removeLogo}
                            />
                        </TabsContent>
                        <TabsContent value="link">
                            <LinkPanel state={state} update={update} />
                        </TabsContent>
                        <TabsContent value="publish">
                            <PublishPanel state={state} update={update} options={options} onOptions={(patch) => setOptions((current) => ({ ...current, ...patch }))} />
                        </TabsContent>
                    </div>
                </Tabs>
            </div>

            {preview ? <StoryViewer rings={[preview]} startRing={0} seenIds={EMPTY_SEEN} onClose={() => setPreview(null)} preview /> : null}
        </div>
    );
}

const EMPTY_SEEN: ReadonlySet<number> = new Set();

/** Izleyicinin ust seridi ve baglanti dugmesinin taslagi. Tiklanmaz; yerlesime yol gosterir. */
function StageChrome({ title, imageUrl, linkLabel, linkKind }: { title: string; imageUrl: string | null; linkLabel: string | null; linkKind?: string }) {
    const avatar = imageUrl ? (getRingImageUrl(imageUrl) ?? imageUrl) : brandMark.src;
    return (
        <div className="pointer-events-none absolute inset-0">
            <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/55 to-transparent px-[3%] pt-[3%] pb-[8%]">
                <div className="h-[3px] overflow-hidden rounded-full bg-white/35">
                    <div className="h-full w-1/3 bg-white" />
                </div>
                <div className="mt-[3%] flex items-center gap-2">
                    <img src={avatar} alt="" className="size-6 shrink-0 rounded-full border border-white/40 bg-[#14101F] object-cover" />
                    <span className="truncate text-xs font-semibold text-white drop-shadow">{title}</span>
                </div>
            </div>
            {linkLabel ? (
                <div className="absolute inset-x-0 bottom-[5%] flex justify-center px-6">
                    <span className="flex max-w-full items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md">
                        {linkKind === "game" ? <Gamepad2 className="size-3.5 shrink-0" /> : <ArrowUpRight className="size-3.5 shrink-0" />}
                        <span className="truncate">{linkLabel}</span>
                    </span>
                </div>
            ) : null}
        </div>
    );
}
