"use client";

import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlignCenter, AlignLeft, AlignRight, ImagePlus, Loader2, Plus, Search, Trash2, X } from "lucide-react";

import { storyAdminApi } from "@/api/admin/story-admin.api";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";
import { useDebounce } from "@/core/hooks/use-debounce";
import { Button } from "@/core/components/ui/button";
import { DatePicker } from "@/core/components/ui/date-picker";
import { Input } from "@/core/components/ui/input";
import { Label } from "@/core/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/core/components/ui/select";
import { Slider } from "@/core/components/ui/slider";
import { Switch } from "@/core/components/ui/switch";
import { Textarea } from "@/core/components/ui/textarea";
import { STORY_ACCENT_COLORS } from "@/core/components/other/stories/story-countdown";
import { getGameImageUrl } from "@/core/lib/get-image-url";
import { STORY_COUNTDOWN_ACCENTS, STORY_COUNTDOWN_STYLES } from "@/core/lib/story-logic";
import { STORY_GRADIENTS, STORY_MAX_LOGOS, STORY_TEXT_COLORS, type StoryBackground, type StoryFontId, type StoryLogoLayer, type StoryTextLayer } from "@/core/lib/story-render";
import { STORY_LOGOS } from "./story-logos";
import { cn } from "@/core/lib/utils";
import type { StoryGame } from "@/models/story/story.model";
import { hasSystemDate, isTentativeDate, isYearOnlyDate, previewTargetUtc, STORY_KEEP_HOURS, STORY_LIFETIMES, type StoryEditorState } from "./story-editor-model";

type Update = (patch: Partial<StoryEditorState>) => void;

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs font-semibold">{label}</Label>
            {children}
            {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
        </div>
    );
}

function SliderField({
    label,
    value,
    min,
    max,
    step,
    suffix = "",
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    suffix?: string;
    onChange: (value: number) => void;
}) {
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">{label}</Label>
                <span className="text-muted-foreground text-xs tabular-nums">
                    {Math.round(value * 100) / 100}
                    {suffix}
                </span>
            </div>
            <Slider value={[value]} min={min} max={max} step={step} onValueChange={([next]) => onChange(next)} />
        </div>
    );
}

function Choice({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: ReactNode; className?: string }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={cn(
                "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                active ? "border-[#FF2E88] bg-[#FF2E88]/10 text-foreground" : "hover:bg-muted text-muted-foreground",
                className,
            )}
        >
            {children}
        </button>
    );
}

function Swatch({ color, active, onClick, label }: { color: string; active: boolean; onClick: () => void; label: string }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-pressed={active}
            className={cn("size-8 rounded-full border-2 transition-transform hover:scale-110", active ? "border-[#FF2E88] ring-2 ring-[#FF2E88]/40" : "border-border")}
            style={{ background: color }}
        />
    );
}

// ------------------------------------------------------------------ oyun

export function GamePanel({ state, update, onPickGame }: { state: StoryEditorState; update: Update; onPickGame: (game: StoryGame) => void }) {
    const t = useI18n();
    const locale = useCurrentLocale();
    const [query, setQuery] = useState("");
    const debounced = useDebounce(query.trim(), 300);

    const search = useQuery({
        queryKey: ["story-game-search", debounced],
        queryFn: () => storyAdminApi.searchGames(debounced),
        enabled: debounced.length >= 2,
        staleTime: 60_000,
        meta: { suppressGlobalToast: true },
    });

    const formatDate = (value: string) =>
        new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-US", { dateStyle: "long" }).format(new Date(`${value.slice(0, 10)}T00:00:00`));
    // Yalniz yili duyurulan oyunda katalog yilin son gununu tutuyor: "31 Aralik" yerine "2027 (gun belli degil)".
    const dateText = (released: string | null | undefined) =>
        !released || !hasSystemDate({ released })
            ? t("storyAdmin.game.noDate")
            : isYearOnlyDate({ released })
              ? t("storyAdmin.game.yearOnly", { year: released.slice(0, 4) })
              : formatDate(released);

    const systemDate = hasSystemDate(state.game);
    const certain = systemDate && !isTentativeDate(state.game, state.unconfirmed);
    // Isaret yalniz gelecekteki, yil sonu olmayan tarihte anlamli (gecmis tarih her zaman kesin sayilir).
    const canMark = systemDate && !isYearOnlyDate(state.game) && isTentativeDate(state.game, true);
    const waiting = !previewTargetUtc(state.game, state.manualDate, state.releaseTime, state.unconfirmed);

    return (
        <div className="space-y-4">
            {state.game ? (
                <div className="flex items-center gap-3 rounded-xl border p-2.5">
                    <img
                        src={getGameImageUrl(state.game.backgroundImage ?? state.game.coverImage, 200) ?? ""}
                        alt=""
                        className="bg-muted h-12 w-20 shrink-0 rounded-md object-cover"
                    />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{state.game.name}</p>
                        <p className="text-muted-foreground text-xs">{dateText(state.game.released)}</p>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => update({ game: null })} aria-label={t("storyAdmin.game.change")}>
                        <X className="size-4" />
                    </Button>
                </div>
            ) : (
                <div className="space-y-2">
                    <div className="relative">
                        <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("storyAdmin.game.searchPlaceholder")} className="pl-9" autoFocus />
                    </div>
                    {search.isFetching ? (
                        <div className="text-muted-foreground flex items-center gap-2 px-1 py-2 text-xs">
                            <Loader2 className="size-3.5 animate-spin" /> {t("storyAdmin.game.searching")}
                        </div>
                    ) : null}
                    {debounced.length >= 2 && search.data && search.data.length === 0 ? (
                        <p className="text-muted-foreground px-1 py-2 text-xs">{t("storyAdmin.game.empty")}</p>
                    ) : null}
                    <div className="max-h-72 space-y-1 overflow-y-auto">
                        {(search.data ?? []).map((game) => (
                            <button
                                key={game.id}
                                type="button"
                                onClick={() =>
                                    onPickGame({
                                        id: game.id,
                                        slug: game.slug,
                                        name: game.name,
                                        released: game.released ?? null,
                                        backgroundImage: game.backgroundImage ?? null,
                                        coverImage: game.coverImage ?? null,
                                    })
                                }
                                className="hover:bg-muted flex w-full items-center gap-3 rounded-lg p-1.5 text-left"
                            >
                                <img src={getGameImageUrl(game.backgroundImage ?? game.coverImage, 200) ?? ""} alt="" className="bg-muted h-10 w-16 shrink-0 rounded object-cover" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium">{game.name}</span>
                                    <span className="text-muted-foreground block text-xs">{dateText(game.released)}</span>
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {state.game ? (
                <>
                    {certain ? (
                        <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">{t("storyAdmin.game.systemDate")}</p>
                    ) : waiting ? (
                        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{t("storyAdmin.game.pending")}</p>
                    ) : null}

                    {canMark ? (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3">
                                <Label htmlFor="story-date-unconfirmed" className="text-xs font-semibold">
                                    {t("storyAdmin.game.unconfirmed")}
                                </Label>
                                <Switch id="story-date-unconfirmed" checked={state.unconfirmed} onCheckedChange={(unconfirmed) => update({ unconfirmed })} />
                            </div>
                            <p className="text-muted-foreground text-xs">{t("storyAdmin.game.unconfirmedHint")}</p>
                        </div>
                    ) : null}

                    {certain ? null : (
                        <Field label={t("storyAdmin.game.manualDate")} hint={t("storyAdmin.game.manualDateHint")}>
                            <DatePicker
                                date={state.manualDate ? new Date(`${state.manualDate}T00:00:00`) : undefined}
                                onDateChange={(date) => update({ manualDate: date ? format(date, "yyyy-MM-dd") : "" })}
                                placeholder={t("storyAdmin.game.pickDate")}
                                className="w-full"
                            />
                        </Field>
                    )}

                    <Field label={t("storyAdmin.game.time")} hint={t("storyAdmin.game.timeHint")}>
                        <Input type="time" value={state.releaseTime} onChange={(event) => update({ releaseTime: event.target.value })} className="w-36" />
                    </Field>

                    <Field label={t("storyAdmin.game.afterRelease")}>
                        <Select value={String(state.keepHours)} onValueChange={(value) => update({ keepHours: Number(value) })}>
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {STORY_KEEP_HOURS.map((hours) => (
                                    <SelectItem key={hours} value={String(hours)}>
                                        {hours === 0 ? t("storyAdmin.game.keepNone") : t("storyAdmin.game.keepHours", { count: hours })}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                </>
            ) : null}
        </div>
    );
}

// ------------------------------------------------------------------ arka plan

export function BackgroundPanel({
    background,
    hasImage,
    loading,
    game,
    onChange,
    onUpload,
    onUseGameImage,
    onRemoveImage,
}: {
    background: StoryBackground;
    hasImage: boolean;
    loading: boolean;
    game: StoryGame | null;
    onChange: (patch: Partial<StoryBackground>) => void;
    onUpload: (file: File) => void;
    onUseGameImage: () => void;
    onRemoveImage: () => void;
}) {
    const t = useI18n();
    const input = useRef<HTMLInputElement>(null);

    return (
        <div className="space-y-4">
            <input
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onUpload(file);
                    event.target.value = "";
                }}
            />
            <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => input.current?.click()} disabled={loading}>
                    {loading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                    {t("storyAdmin.background.upload")}
                </Button>
                {game && (game.backgroundImage || game.coverImage) && background.source !== "game" ? (
                    <Button variant="outline" onClick={onUseGameImage} disabled={loading}>
                        {t("storyAdmin.background.useGame")}
                    </Button>
                ) : null}
                {hasImage ? (
                    <Button variant="ghost" onClick={onRemoveImage}>
                        <Trash2 className="size-4" /> {t("storyAdmin.background.remove")}
                    </Button>
                ) : null}
            </div>
            <p className="text-muted-foreground text-xs">{t("storyAdmin.background.hint")}</p>

            {hasImage ? (
                <>
                    <SliderField label={t("storyAdmin.background.zoom")} value={background.zoom} min={1} max={3} step={0.01} suffix="x" onChange={(zoom) => onChange({ zoom })} />
                    <Button variant="ghost" size="sm" onClick={() => onChange({ zoom: 1, offsetX: 0, offsetY: 0 })}>
                        {t("storyAdmin.center")}
                    </Button>
                </>
            ) : null}

            <SliderField
                label={t("storyAdmin.background.dim")}
                value={Math.round(background.dim * 100)}
                min={0}
                max={80}
                step={1}
                suffix="%"
                onChange={(value) => onChange({ dim: value / 100 })}
            />

            <Field label={t("storyAdmin.background.gradient")} hint={hasImage ? t("storyAdmin.background.gradientHint") : undefined}>
                <div className="flex flex-wrap gap-2">
                    {Object.entries(STORY_GRADIENTS).map(([id, stops]) => (
                        <Swatch
                            key={id}
                            color={`linear-gradient(160deg, ${stops[0]}, ${stops[1]} 55%, ${stops[2]})`}
                            active={background.gradient === id}
                            onClick={() => onChange({ gradient: id })}
                            label={id}
                        />
                    ))}
                </div>
            </Field>
        </div>
    );
}

// ------------------------------------------------------------------ sayac

export function CountdownPanel({ state, update }: { state: StoryEditorState; update: Update }) {
    const t = useI18n();
    const set = (patch: Partial<StoryEditorState["countdown"]>) => update({ countdown: { ...state.countdown, ...patch } });

    const visibleSwitch = (
        <div className="flex items-center justify-between gap-3">
            <Label htmlFor="story-countdown-visible" className="text-xs font-semibold">
                {t("storyAdmin.countdown.visible")}
            </Label>
            <Switch id="story-countdown-visible" checked={!state.countdownHidden} onCheckedChange={(visible) => update({ countdownHidden: !visible })} />
        </div>
    );

    if (state.countdownHidden) {
        return (
            <div className="space-y-4">
                {visibleSwitch}
                <p className="text-muted-foreground text-xs">{t("storyAdmin.countdown.hiddenHint")}</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {visibleSwitch}

            <Field label={t("storyAdmin.countdown.style")}>
                <div className="grid grid-cols-3 gap-2">
                    {STORY_COUNTDOWN_STYLES.map((style) => (
                        <Choice key={style} active={state.countdown.style === style} onClick={() => set({ style })}>
                            {t(`storyAdmin.countdown.styles.${style}`)}
                        </Choice>
                    ))}
                </div>
            </Field>

            <Field label={t("storyAdmin.countdown.accent")}>
                <div className="flex gap-2">
                    {STORY_COUNTDOWN_ACCENTS.map((accent) => (
                        <Swatch
                            key={accent}
                            color={STORY_ACCENT_COLORS[accent]}
                            active={state.countdown.accent === accent}
                            onClick={() => set({ accent })}
                            label={t(`storyAdmin.countdown.accents.${accent}`)}
                        />
                    ))}
                </div>
            </Field>

            <div className="flex items-center justify-between gap-3">
                <Label htmlFor="story-countdown-label" className="text-xs font-semibold">
                    {t("storyAdmin.countdown.showLabel")}
                </Label>
                <Switch id="story-countdown-label" checked={state.countdown.showLabel} onCheckedChange={(showLabel) => set({ showLabel })} />
            </div>

            <SliderField label={t("storyAdmin.size")} value={state.countdown.scale} min={0.3} max={2} step={0.01} suffix="x" onChange={(scale) => set({ scale })} />
            <SliderField label={t("storyAdmin.rotation")} value={state.countdown.rotation} min={-45} max={45} step={1} suffix="°" onChange={(rotation) => set({ rotation })} />
            <Button variant="ghost" size="sm" onClick={() => set({ x: 0.5, rotation: 0 })}>
                {t("storyAdmin.center")}
            </Button>
            <p className="text-muted-foreground text-xs">{t("storyAdmin.countdown.hint")}</p>
        </div>
    );
}

// ------------------------------------------------------------------ yazi

const FONTS: StoryFontId[] = ["anton", "inter", "shrikhand"];

export function TextPanel({
    texts,
    selectedId,
    onSelect,
    onAdd,
    onChange,
    onRemove,
}: {
    texts: StoryTextLayer[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    onAdd: () => void;
    onChange: (id: string, patch: Partial<StoryTextLayer>) => void;
    onRemove: (id: string) => void;
}) {
    const t = useI18n();
    const layer = texts.find((item) => item.id === selectedId) ?? null;

    return (
        <div className="space-y-4">
            <Button variant="outline" onClick={onAdd} disabled={texts.length >= 12}>
                <Plus className="size-4" /> {t("storyAdmin.text.add")}
            </Button>

            {texts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                    {texts.map((item, index) => (
                        <Choice key={item.id} active={item.id === selectedId} onClick={() => onSelect(item.id)} className="max-w-40 truncate px-2.5 py-1 text-xs">
                            {item.text.trim().split("\n")[0] || t("storyAdmin.text.untitled", { count: index + 1 })}
                        </Choice>
                    ))}
                </div>
            ) : (
                <p className="text-muted-foreground text-xs">{t("storyAdmin.text.empty")}</p>
            )}

            {layer ? (
                <div className="space-y-4 border-t pt-4">
                    <Textarea
                        value={layer.text}
                        onChange={(event) => onChange(layer.id, { text: event.target.value.slice(0, 400) })}
                        placeholder={t("storyAdmin.text.placeholder")}
                        rows={3}
                    />

                    <Field label={t("storyAdmin.text.font")}>
                        <div className="grid grid-cols-3 gap-2">
                            {FONTS.map((font) => (
                                <Choice key={font} active={layer.font === font} onClick={() => onChange(layer.id, { font })}>
                                    {t(`storyAdmin.text.fonts.${font}`)}
                                </Choice>
                            ))}
                        </div>
                    </Field>

                    <Field label={t("storyAdmin.text.color")}>
                        <div className="flex flex-wrap items-center gap-2">
                            {STORY_TEXT_COLORS.map((color) => (
                                <Swatch key={color} color={color} active={layer.color.toUpperCase() === color} onClick={() => onChange(layer.id, { color })} label={color} />
                            ))}
                            <input
                                type="color"
                                value={layer.color}
                                onChange={(event) => onChange(layer.id, { color: event.target.value.toUpperCase() })}
                                aria-label={t("storyAdmin.text.customColor")}
                                className="size-8 cursor-pointer rounded-full border bg-transparent p-0"
                            />
                        </div>
                    </Field>

                    <Field label={t("storyAdmin.text.box")}>
                        <div className="grid grid-cols-3 gap-2">
                            {(["none", "soft", "solid"] as const).map((box) => (
                                <Choice key={box} active={layer.box === box} onClick={() => onChange(layer.id, { box })}>
                                    {t(`storyAdmin.text.boxes.${box}`)}
                                </Choice>
                            ))}
                        </div>
                    </Field>

                    <Field label={t("storyAdmin.text.align")}>
                        <div className="flex gap-2">
                            {(
                                [
                                    ["left", AlignLeft],
                                    ["center", AlignCenter],
                                    ["right", AlignRight],
                                ] as const
                            ).map(([align, Icon]) => (
                                <Choice key={align} active={layer.align === align} onClick={() => onChange(layer.id, { align })} className="px-3">
                                    <Icon className="size-4" aria-label={t(`storyAdmin.text.aligns.${align}`)} />
                                </Choice>
                            ))}
                        </div>
                    </Field>

                    <SliderField label={t("storyAdmin.size")} value={layer.size} min={24} max={240} step={1} onChange={(size) => onChange(layer.id, { size })} />
                    <SliderField label={t("storyAdmin.text.width")} value={layer.maxWidth} min={200} max={1000} step={10} onChange={(maxWidth) => onChange(layer.id, { maxWidth })} />
                    <SliderField label={t("storyAdmin.rotation")} value={layer.rotation} min={-45} max={45} step={1} suffix="°" onChange={(rotation) => onChange(layer.id, { rotation })} />

                    <div className="flex gap-2">
                        <Button variant="ghost" size="sm" onClick={() => onChange(layer.id, { x: 0.5, rotation: 0 })}>
                            {t("storyAdmin.center")}
                        </Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => onRemove(layer.id)}>
                            <Trash2 className="size-4" /> {t("storyAdmin.text.remove")}
                        </Button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

// ------------------------------------------------------------------ logo

export function LogoPanel({
    logos,
    selectedId,
    onSelect,
    onAdd,
    onChange,
    onRemove,
}: {
    logos: StoryLogoLayer[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    onAdd: (logo: string) => void;
    onChange: (id: string, patch: Partial<StoryLogoLayer>) => void;
    onRemove: (id: string) => void;
}) {
    const t = useI18n();
    const layer = logos.find((item) => item.id === selectedId) ?? null;
    const full = logos.length >= STORY_MAX_LOGOS;

    return (
        <div className="space-y-4">
            <Field label={t("storyAdmin.logo.add")} hint={t("storyAdmin.logo.hint")}>
                <div className="grid grid-cols-3 gap-2">
                    {STORY_LOGOS.map((logo) => (
                        <button
                            key={logo.id}
                            type="button"
                            onClick={() => onAdd(logo.id)}
                            disabled={full}
                            aria-label={t(`storyAdmin.logo.names.${logo.id}`)}
                            title={t(`storyAdmin.logo.names.${logo.id}`)}
                            className={cn(
                                "flex h-16 items-center justify-center rounded-lg border p-2 transition-transform hover:scale-[1.04] disabled:opacity-40",
                                logo.onDark ? "bg-[#14101F]" : "bg-[#FFF6EE]",
                            )}
                        >
                            <img src={logo.src} alt="" className="max-h-full max-w-full object-contain" />
                        </button>
                    ))}
                </div>
            </Field>

            {logos.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                    {logos.map((item) => (
                        <Choice key={item.id} active={item.id === selectedId} onClick={() => onSelect(item.id)} className="px-2.5 py-1 text-xs">
                            {t(`storyAdmin.logo.names.${item.logo}`)}
                        </Choice>
                    ))}
                </div>
            ) : null}

            {layer ? (
                <div className="space-y-4 border-t pt-4">
                    <SliderField label={t("storyAdmin.size")} value={layer.width} min={60} max={1000} step={5} onChange={(width) => onChange(layer.id, { width })} />
                    <SliderField label={t("storyAdmin.rotation")} value={layer.rotation} min={-45} max={45} step={1} suffix="°" onChange={(rotation) => onChange(layer.id, { rotation })} />
                    <div className="flex gap-2">
                        <Button variant="ghost" size="sm" onClick={() => onChange(layer.id, { x: 0.5, rotation: 0 })}>
                            {t("storyAdmin.center")}
                        </Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => onRemove(layer.id)}>
                            <Trash2 className="size-4" /> {t("storyAdmin.logo.remove")}
                        </Button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

// ------------------------------------------------------------------ baglanti

export function LinkPanel({ state, update }: { state: StoryEditorState; update: Update }) {
    const t = useI18n();
    const gameLink = state.kind === "countdown" && state.linkToGame;

    return (
        <div className="space-y-4">
            {state.kind === "countdown" ? (
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <Label htmlFor="story-link-game" className="text-xs font-semibold">
                            {t("storyAdmin.link.toGame")}
                        </Label>
                        <p className="text-muted-foreground text-xs">{t("storyAdmin.link.toGameHint")}</p>
                    </div>
                    <Switch id="story-link-game" checked={state.linkToGame} onCheckedChange={(linkToGame) => update({ linkToGame })} />
                </div>
            ) : null}

            {gameLink ? null : (
                <Field label={t("storyAdmin.link.url")} hint={t("storyAdmin.link.urlHint")}>
                    <Input value={state.linkUrl} onChange={(event) => update({ linkUrl: event.target.value })} placeholder="https://" inputMode="url" />
                </Field>
            )}

            <Field label={t("storyAdmin.link.label")} hint={t("storyAdmin.link.labelHint")}>
                <Input
                    value={state.linkLabel}
                    onChange={(event) => update({ linkLabel: event.target.value.slice(0, 40) })}
                    placeholder={gameLink ? t("stories.linkGame") : t("stories.linkOpen")}
                    maxLength={40}
                />
            </Field>
        </div>
    );
}

// ------------------------------------------------------------------ yayin

export interface StoryPublishOptions {
    lifetimeHours: number;
    scheduled: boolean;
    scheduleDate: Date | undefined;
    scheduleTime: string;
}

export function PublishPanel({
    state,
    update,
    options,
    onOptions,
}: {
    state: StoryEditorState;
    update: Update;
    options: StoryPublishOptions;
    onOptions: (patch: Partial<StoryPublishOptions>) => void;
}) {
    const t = useI18n();

    return (
        <div className="space-y-4">
            <SliderField
                label={t("storyAdmin.publish.duration")}
                value={state.durationSeconds}
                min={5}
                max={30}
                step={1}
                suffix={` ${t("storyAdmin.publish.seconds")}`}
                onChange={(durationSeconds) => update({ durationSeconds })}
            />

            {state.kind === "free" ? (
                <Field label={t("storyAdmin.publish.lifetime")} hint={t("storyAdmin.publish.lifetimeHint")}>
                    <LifetimeSelect value={options.lifetimeHours} onChange={(lifetimeHours) => onOptions({ lifetimeHours })} />
                </Field>
            ) : (
                <p className="bg-muted rounded-lg px-3 py-2 text-xs">{t("storyAdmin.publish.countdownLifetime")}</p>
            )}

            <Field label={t("storyAdmin.publish.language")} hint={t("storyAdmin.publish.languageHint")}>
                <Select value={state.language} onValueChange={(language) => update({ language: language as StoryEditorState["language"] })}>
                    <SelectTrigger className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">{t("storyAdmin.publish.languages.all")}</SelectItem>
                        <SelectItem value="tr">{t("storyAdmin.publish.languages.tr")}</SelectItem>
                        <SelectItem value="en">{t("storyAdmin.publish.languages.en")}</SelectItem>
                    </SelectContent>
                </Select>
            </Field>

            <div className="space-y-3 border-t pt-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <Label htmlFor="story-schedule" className="text-xs font-semibold">
                            {t("storyAdmin.publish.schedule")}
                        </Label>
                        <p className="text-muted-foreground text-xs">{t("storyAdmin.publish.scheduleHint")}</p>
                    </div>
                    <Switch id="story-schedule" checked={options.scheduled} onCheckedChange={(scheduled) => onOptions({ scheduled })} />
                </div>
                {options.scheduled ? (
                    <div className="flex flex-wrap gap-2">
                        <DatePicker
                            date={options.scheduleDate}
                            onDateChange={(scheduleDate) => onOptions({ scheduleDate })}
                            placeholder={t("storyAdmin.game.pickDate")}
                            className="w-auto flex-1"
                        />
                        <Input type="time" value={options.scheduleTime} onChange={(event) => onOptions({ scheduleTime: event.target.value })} className="w-32" />
                    </div>
                ) : null}
            </div>
        </div>
    );
}

export function LifetimeSelect({ value, onChange }: { value: number; onChange: (hours: number) => void }) {
    const t = useI18n();
    return (
        <Select value={String(value)} onValueChange={(next) => onChange(Number(next))}>
            <SelectTrigger className="w-full">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {STORY_LIFETIMES.map((hours) => (
                    <SelectItem key={hours} value={String(hours)}>
                        {hours >= 72 ? t("storyAdmin.publish.days", { count: hours / 24 }) : t("storyAdmin.publish.hours", { count: hours })}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
