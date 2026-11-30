"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { RotateCw } from "lucide-react";

import { StoryCountdownView, type StoryCountdownLayout } from "@/core/components/other/stories/story-countdown";
import { STORY_STAGE_WIDTH } from "@/core/lib/story-logic";
import {
    loadStoryFonts,
    measureStoryText,
    renderStoryDoc,
    storyLogoSize,
    type StoryBackground,
    type StoryDoc,
    type StoryFontFamilies,
    type StoryLogoAssets,
    type StoryLogoLayer,
    type StoryTextLayer,
} from "@/core/lib/story-render";
import { cn } from "@/core/lib/utils";

export type StorySelection = { type: "text"; id: string } | { type: "logo"; id: string } | { type: "countdown" } | null;

export interface StoryStageImage {
    element: CanvasImageSource;
    width: number;
    height: number;
}

interface StoryStageProps {
    doc: StoryDoc;
    image: StoryStageImage | null;
    families: StoryFontFamilies;
    logoAssets: StoryLogoAssets;
    onLogoChange: (id: string, patch: Partial<StoryLogoLayer>) => void;
    /** Geri sayim hikayesinde sayacin yerlesimi; serbest hikayede null. */
    countdown: StoryCountdownLayout | null;
    selection: StorySelection;
    onSelect: (selection: StorySelection) => void;
    onTextChange: (id: string, patch: Partial<StoryTextLayer>) => void;
    onCountdownChange: (patch: Partial<StoryCountdownLayout>) => void;
    onBackgroundChange: (patch: Partial<StoryBackground>) => void;
    /** Izleyicinin ust seridi ve baglanti dugmesinin taslagi: yerlesim buna gore yapilir. */
    chrome?: ReactNode;
    className?: string;
}

type DragMode = "move" | "scale" | "rotate";

interface Transformable {
    x: number;
    y: number;
    scalar: number;
    rotation: number;
    minScalar: number;
    maxScalar: number;
    apply: (next: { x?: number; y?: number; scalar?: number; rotation?: number }) => void;
}

const SNAP = 0.012;
const ROTATE_SNAP = 3;
/** Izleyicide ust serit ve baglanti dugmesinin kapladigi pay. Onemli icerik bunlarin disinda kalmali. */
const SAFE_TOP = 0.1;
const SAFE_BOTTOM = 0.14;

/**
 * Duzenleyici sahnesi: 9:16 canvas + secim kutulari.
 *
 * Yazilar canvas'ta cizilir (basimla ayni fonksiyon). DOM katmani yalniz secim kutularini ve
 * tutamaclari tasir; kutu olcusu canvas'in olctugu metinden gelir, ikisi ust uste oturur.
 * Surukleme elle pointer capture ile yapilir (video-trimmer deseni), kutuphane yok.
 */
export function StoryStage({
    doc,
    image,
    families,
    logoAssets,
    onLogoChange,
    countdown,
    selection,
    onSelect,
    onTextChange,
    onCountdownChange,
    onBackgroundChange,
    chrome,
    className,
}: StoryStageProps) {
    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const countdownRef = useRef<HTMLDivElement>(null);
    const [stageWidth, setStageWidth] = useState(0);
    const [textSizes, setTextSizes] = useState<Record<string, { width: number; height: number }>>({});
    const [countdownSize, setCountdownSize] = useState({ width: 0, height: 0 });
    const [guides, setGuides] = useState({ vertical: false, horizontal: false });
    const [dragging, setDragging] = useState(false);
    const renderToken = useRef(0);

    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const update = () => setStageWidth(stage.clientWidth);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(stage);
        return () => observer.disconnect();
    }, []);

    // Cizim: once fontlar (metnin gercek harfleriyle), sonra olcum ve boyama. Eski cagri sonucu atilir.
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || stageWidth === 0) return;
        const token = ++renderToken.current;
        let frame = 0;

        void loadStoryFonts(doc, families).then(() => {
            if (token !== renderToken.current) return;
            frame = requestAnimationFrame(() => {
                const ratio = Math.min(window.devicePixelRatio || 1, 2);
                const width = Math.round(stageWidth * ratio);
                const height = Math.round((width * 16) / 9);
                if (canvas.width !== width || canvas.height !== height) {
                    canvas.width = width;
                    canvas.height = height;
                }
                const ctx = canvas.getContext("2d");
                if (!ctx) return;
                renderStoryDoc(ctx, doc, image?.element ?? null, image ? { width: image.width, height: image.height } : null, width, families, logoAssets);

                const sizes: Record<string, { width: number; height: number }> = {};
                for (const layer of doc.texts) {
                    const metrics = measureStoryText(ctx, layer, families);
                    sizes[layer.id] = { width: metrics.width, height: metrics.height };
                }
                setTextSizes(sizes);
            });
        });

        return () => cancelAnimationFrame(frame);
    }, [doc, families, image, logoAssets, stageWidth]);

    // Sayacin secim kutusu gercek DOM olcusunden: birim sayisi degistikce (gun bitti, saat kaldi) kutu da degisir.
    useEffect(() => {
        const element = countdownRef.current;
        if (!element) return;
        const update = () => setCountdownSize({ width: element.offsetWidth, height: element.offsetHeight });
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [countdown === null, countdown?.style, countdown?.showLabel, stageWidth]);

    const startDrag = useCallback((event: ReactPointerEvent<HTMLElement>, mode: DragMode, target: Transformable) => {
        const stage = stageRef.current;
        if (!stage || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();

        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const box = stage.getBoundingClientRect();
        const centerX = box.left + target.x * box.width;
        const centerY = box.top + target.y * box.height;
        const startX = event.clientX;
        const startY = event.clientY;
        const startDistance = Math.max(8, Math.hypot(startX - centerX, startY - centerY));
        const startAngle = Math.atan2(startY - centerY, startX - centerX);
        setDragging(true);

        const onMove = (move: PointerEvent) => {
            if (mode === "move") {
                let x = Math.min(1, Math.max(0, target.x + (move.clientX - startX) / box.width));
                let y = Math.min(1, Math.max(0, target.y + (move.clientY - startY) / box.height));
                const snapX = Math.abs(x - 0.5) < SNAP;
                const snapY = Math.abs(y - 0.5) < SNAP;
                if (snapX) x = 0.5;
                if (snapY) y = 0.5;
                setGuides({ vertical: snapX, horizontal: snapY });
                target.apply({ x, y });
            } else if (mode === "scale") {
                const distance = Math.hypot(move.clientX - centerX, move.clientY - centerY);
                target.apply({ scalar: Math.min(target.maxScalar, Math.max(target.minScalar, (target.scalar * distance) / startDistance)) });
            } else {
                const angle = Math.atan2(move.clientY - centerY, move.clientX - centerX);
                let rotation = target.rotation + ((angle - startAngle) * 180) / Math.PI;
                rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
                if (Math.abs(rotation) < ROTATE_SNAP) rotation = 0;
                target.apply({ rotation });
            }
        };

        const onEnd = () => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onEnd);
            handle.removeEventListener("pointercancel", onEnd);
            setGuides({ vertical: false, horizontal: false });
            setDragging(false);
        };

        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("pointercancel", onEnd);
    }, []);

    // Bos sahne: surukleme arka plan gorselini kaydirir, tik secimi kaldirir.
    const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        const stage = stageRef.current;
        if (!stage || event.button !== 0) return;
        onSelect(null);
        if (!image) return;

        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const box = stage.getBoundingClientRect();
        const scale = Math.max(box.width / image.width, box.height / image.height) * doc.background.zoom;
        const maxPanX = (image.width * scale - box.width) / 2;
        const maxPanY = (image.height * scale - box.height) / 2;
        const startX = event.clientX;
        const startY = event.clientY;
        const start = { x: doc.background.offsetX, y: doc.background.offsetY };

        const onMove = (move: PointerEvent) => {
            onBackgroundChange({
                offsetX: maxPanX > 1 ? Math.min(1, Math.max(-1, start.x + (move.clientX - startX) / maxPanX)) : 0,
                offsetY: maxPanY > 1 ? Math.min(1, Math.max(-1, start.y + (move.clientY - startY) / maxPanY)) : 0,
            });
        };
        const onEnd = () => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onEnd);
            handle.removeEventListener("pointercancel", onEnd);
        };
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("pointercancel", onEnd);
    };

    const unit = stageWidth / STORY_STAGE_WIDTH;

    return (
        <div ref={stageRef} className={cn("story-stage relative aspect-[9/16] touch-none overflow-hidden rounded-[1.75rem] bg-[#14101F] select-none", className)}>
            <canvas ref={canvasRef} className="absolute inset-0 size-full" />
            <div className={cn("absolute inset-0", image ? "cursor-grab active:cursor-grabbing" : "cursor-default")} onPointerDown={onStagePointerDown} />

            {countdown ? <StoryCountdownView layout={countdown} elementRef={countdownRef} /> : null}

            {chrome}

            {/* Guvenli alan: surukleme sirasinda izleyicinin ust seridi ve baglanti dugmesinin yeri gorunur. */}
            <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-150", dragging ? "opacity-100" : "opacity-0")}>
                <div className="absolute inset-x-0 top-0 border-b border-dashed border-white/60 bg-black/35" style={{ height: `${SAFE_TOP * 100}%` }} />
                <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-white/60 bg-black/35" style={{ height: `${SAFE_BOTTOM * 100}%` }} />
                {guides.vertical ? <div className="absolute inset-y-0 left-1/2 w-px bg-[#FF2E88]" /> : null}
                {guides.horizontal ? <div className="absolute inset-x-0 top-1/2 h-px bg-[#FF2E88]" /> : null}
            </div>

            {doc.texts.map((layer) => {
                const size = textSizes[layer.id];
                if (!size) return null;
                const selected = selection?.type === "text" && selection.id === layer.id;
                const target: Transformable = {
                    x: layer.x,
                    y: layer.y,
                    scalar: layer.size,
                    rotation: layer.rotation,
                    minScalar: 24,
                    maxScalar: 320,
                    apply: (next) =>
                        onTextChange(layer.id, {
                            ...(next.x !== undefined ? { x: next.x } : null),
                            ...(next.y !== undefined ? { y: next.y } : null),
                            ...(next.scalar !== undefined ? { size: Math.round(next.scalar) } : null),
                            ...(next.rotation !== undefined ? { rotation: Math.round(next.rotation) } : null),
                        }),
                };
                return (
                    <SelectionBox
                        key={layer.id}
                        x={layer.x}
                        y={layer.y}
                        width={size.width * unit}
                        height={size.height * unit}
                        rotation={layer.rotation}
                        selected={selected}
                        onSelect={() => onSelect({ type: "text", id: layer.id })}
                        onDrag={(event, mode) => startDrag(event, mode, target)}
                    />
                );
            })}

            {doc.logos.map((layer) => {
                const asset = logoAssets[layer.logo];
                if (!asset) return null;
                const size = storyLogoSize(layer, asset);
                return (
                    <SelectionBox
                        key={layer.id}
                        x={layer.x}
                        y={layer.y}
                        width={size.width * unit}
                        height={size.height * unit}
                        rotation={layer.rotation}
                        selected={selection?.type === "logo" && selection.id === layer.id}
                        onSelect={() => onSelect({ type: "logo", id: layer.id })}
                        onDrag={(event, mode) =>
                            startDrag(event, mode, {
                                x: layer.x,
                                y: layer.y,
                                scalar: layer.width,
                                rotation: layer.rotation,
                                minScalar: 60,
                                maxScalar: 1000,
                                apply: (next) =>
                                    onLogoChange(layer.id, {
                                        ...(next.x !== undefined ? { x: next.x } : null),
                                        ...(next.y !== undefined ? { y: next.y } : null),
                                        ...(next.scalar !== undefined ? { width: Math.round(next.scalar) } : null),
                                        ...(next.rotation !== undefined ? { rotation: Math.round(next.rotation) } : null),
                                    }),
                            })
                        }
                    />
                );
            })}

            {countdown && countdownSize.width > 0 ? (
                <SelectionBox
                    x={countdown.x}
                    y={countdown.y}
                    width={countdownSize.width * countdown.scale}
                    height={countdownSize.height * countdown.scale}
                    rotation={countdown.rotation}
                    selected={selection?.type === "countdown"}
                    onSelect={() => onSelect({ type: "countdown" })}
                    onDrag={(event, mode) =>
                        startDrag(event, mode, {
                            x: countdown.x,
                            y: countdown.y,
                            scalar: countdown.scale,
                            rotation: countdown.rotation,
                            minScalar: 0.3,
                            maxScalar: 3,
                            apply: (next) =>
                                onCountdownChange({
                                    ...(next.x !== undefined ? { x: next.x } : null),
                                    ...(next.y !== undefined ? { y: next.y } : null),
                                    ...(next.scalar !== undefined ? { scale: Math.round(next.scalar * 100) / 100 } : null),
                                    ...(next.rotation !== undefined ? { rotation: Math.round(next.rotation) } : null),
                                }),
                        })
                    }
                />
            ) : null}
        </div>
    );
}

function SelectionBox({
    x,
    y,
    width,
    height,
    rotation,
    selected,
    onSelect,
    onDrag,
}: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    selected: boolean;
    onSelect: () => void;
    onDrag: (event: ReactPointerEvent<HTMLElement>, mode: DragMode) => void;
}) {
    return (
        <div
            className={cn(
                "absolute cursor-move rounded-md border border-dashed",
                selected ? "border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]" : "border-transparent hover:border-white/60",
            )}
            style={{
                left: `${x * 100}%`,
                top: `${y * 100}%`,
                width,
                height,
                transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
            }}
            onPointerDown={(event) => {
                onSelect();
                onDrag(event, "move");
            }}
        >
            {selected ? (
                <>
                    {/* Dondurme tutamaci: kutunun ustunde, bir sapla bagli. */}
                    <span className="pointer-events-none absolute -top-6 left-1/2 h-6 w-px -translate-x-1/2 bg-white" />
                    <span
                        className="absolute -top-11 left-1/2 flex size-6 -translate-x-1/2 cursor-grab items-center justify-center rounded-full bg-white text-[#14101F] shadow-md active:cursor-grabbing"
                        onPointerDown={(event) => onDrag(event, "rotate")}
                    >
                        <RotateCw className="size-3.5" />
                    </span>
                    {/* Boyut tutamaci: sag alt kose. */}
                    <span
                        className="absolute -right-2.5 -bottom-2.5 size-5 cursor-nwse-resize rounded-full border-2 border-white bg-[#FF2E88] shadow-md"
                        onPointerDown={(event) => onDrag(event, "scale")}
                    />
                </>
            ) : null}
        </div>
    );
}
