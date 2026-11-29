"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GameCardDialog } from "./game-card-dialog";
import { COVER_WALL_COLUMNS, coverUrl, coverWallGames, type CoverWallGame } from "./cover-wall.data";
import "./cover-wall.css";

const PER_COLUMN = coverWallGames.length / COVER_WALL_COLUMNS;

/**
 * Egik sutunlar halinde kayan oyun kapaklari. Hareket CSS animasyonudur (compositor), kapak basina
 * JS yok. Bir kapagin ustune gelince butun duvar yavaslayip DURUR (adimiz Pause Menu), kapak dogrulup
 * one cikar; ayrilinca duvar yeniden akar. Tiklayinca oyun karti acilir ve kart acikken duvar durur.
 * Duvar dekoratiftir (aria-hidden): ayni oyunlara Kesfet'ten klavyeyle ulasilir.
 */
export default function CoverWall({ flowing }: { flowing: boolean }) {
    const wallRef = useRef<HTMLDivElement>(null);
    const activeRef = useRef<HTMLElement | null>(null);
    const rateRef = useRef({ current: 1, target: 1, frame: 0, ease: 0.14 });
    // Sunucu tek kopya basar: kapaklar HTML okunurken, acilis oynarken inmeye baslar. Dikissiz dongunun
    // ikinci kopyasi istemcide eklenir (ayni adresler, yeni istek yok).
    const [copies, setCopies] = useState([0]);
    const [selected, setSelected] = useState<CoverWallGame | null>(null);
    const [open, setOpen] = useState(false);

    const columns = useMemo(
        () => Array.from({ length: COVER_WALL_COLUMNS }, (_, i) => coverWallGames.slice(i * PER_COLUMN, (i + 1) * PER_COLUMN)),
        [],
    );

    const setRate = (target: number, ease = 0.14) => {
        const rate = rateRef.current;
        rate.target = target;
        rate.ease = ease;
        if (rate.frame) return;
        const step = () => {
            rate.current += (rate.target - rate.current) * rate.ease;
            if (Math.abs(rate.target - rate.current) < 0.01) rate.current = rate.target;
            wallRef.current?.querySelectorAll(".cw-track").forEach((track) => {
                track.getAnimations().forEach((animation) => animation.updatePlaybackRate(rate.current));
            });
            rate.frame = rate.current === rate.target ? 0 : requestAnimationFrame(step);
        };
        rate.frame = requestAnimationFrame(step);
    };

    // Perde kalkinca duvar hizli akarak gelir ve normal hizina oturur.
    useEffect(() => {
        const wall = wallRef.current;
        if (!wall || !flowing) return;
        wall.dataset.on = "true";
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            rateRef.current.current = 5;
            setRate(1, 0.03);
        }
    }, [flowing]);

    useEffect(() => {
        setCopies([0, 1]);
        // Hidrasyondan once inen gorsellerin load olayini React gormez.
        wallRef.current?.querySelectorAll("img").forEach((img) => {
            if (img.complete && img.naturalWidth > 0) img.setAttribute("data-loaded", "true");
        });
    }, []);

    useEffect(() => {
        const rate = rateRef.current;
        return () => {
            cancelAnimationFrame(rate.frame);
            rate.frame = 0;
        };
    }, []);

    const activate = (slot: HTMLElement | null) => {
        if (slot === activeRef.current) return;
        activeRef.current?.removeAttribute("data-active");
        activeRef.current?.closest(".cw-col")?.removeAttribute("data-active");
        activeRef.current = slot;
        slot?.setAttribute("data-active", "true");
        slot?.closest(".cw-col")?.setAttribute("data-active", "true");
        wallRef.current?.toggleAttribute("data-paused", !!slot);
        setRate(slot ? 0 : 1);
    };

    const slotOf = (target: EventTarget) => (target as HTMLElement).closest<HTMLElement>(".cw-slot");

    const handleClick = (event: React.MouseEvent) => {
        const slot = slotOf(event.target);
        if (!slot) return;
        const game = coverWallGames[Number(slot.dataset.i)];
        activate(slot);
        setSelected(game);
        setOpen(true);
    };

    const handleOpenChange = (next: boolean) => {
        setOpen(next);
        if (!next) activate(null);
    };

    return (
        <>
            <div
                ref={wallRef}
                aria-hidden
                className="cw-wall"
                onPointerOver={(event) => {
                    if (event.pointerType === "mouse" && !open) activate(slotOf(event.target));
                }}
                onPointerLeave={() => {
                    if (!open) activate(null);
                }}
                onClick={handleClick}
                onLoadCapture={(event) => (event.target as HTMLElement).setAttribute("data-loaded", "true")}
            >
                {columns.map((column, columnIndex) => (
                    <div key={columnIndex} className="cw-col" style={{ "--cw-t": `${64 + ((columnIndex * 23) % 37)}s` } as React.CSSProperties}>
                        <div className="cw-track">
                            {copies.map((copy) =>
                                column.map((game, row) => (
                                    <div key={`${copy}-${game.slug}`} className={row < 8 ? "cw-slot" : "cw-slot cw-extra"} data-i={columnIndex * PER_COLUMN + row}>
                                        <div className="cw-card" style={{ backgroundColor: game.color }}>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={coverUrl(game.cover)}
                                                alt=""
                                                width={132}
                                                height={198}
                                                // Telefonda da cizilen ilk 6 sutunun ekrana giren kapaklari beklemeden iner;
                                                // genis ekran sutunlari ve alt siralar yerlesimden sonra (lazy).
                                                loading={columnIndex < 6 && row < 7 ? "eager" : "lazy"}
                                                decoding="async"
                                                draggable={false}
                                            />
                                            <div className="cw-cap">
                                                <b>{game.name}</b>
                                                {game.year ? <span>{game.year}</span> : null}
                                            </div>
                                        </div>
                                    </div>
                                )),
                            )}
                        </div>
                    </div>
                ))}
            </div>
            <GameCardDialog game={selected} open={open} onOpenChange={handleOpenChange} />
        </>
    );
}
