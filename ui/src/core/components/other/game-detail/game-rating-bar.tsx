"use client";

import { Smile, Meh, Frown, Trophy, CircleDashed } from "lucide-react";
import { useI18n } from "@/core/contexts/locale-context";
import React from "react";

interface GameRatingBarProps {
    rating: number;
    onRateClick?: () => void;
    actionLabel?: string;
}

export const GameRatingBar = ({ rating, onRateClick, actionLabel }: GameRatingBarProps) => {
    const t = useI18n();
    const getRatingInfo = (score: number) => {
        if (score === 0) return {
            label: t("gameRating.none"),
            text: "text-zinc-400",
            icon: CircleDashed,
            gradient: "from-zinc-700 via-zinc-600 to-zinc-500 shadow-none"
        };

        if (score >= 9.0) return {
            label: t("gameRating.outstanding"),
            text: "text-emerald-400",
            icon: Trophy,
            gradient: "from-emerald-500 via-green-500 to-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.4)]"
        };

        if (score >= 7.0) return {
            label: t("gameRating.recommended"),
            text: "text-pink-400",
            icon: Smile,
            gradient: "from-pink-600 via-pink-500 to-orange-400 shadow-[0_0_20px_rgba(255,46,136,0.4)]"
        };

        if (score >= 5.0) return {
            label: t("gameRating.average"),
            text: "text-yellow-400",
            icon: Meh,
            gradient: "from-orange-500 via-yellow-500 to-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.4)]"
        };

        return {
            label: t("gameRating.weak"),
            text: "text-red-400",
            icon: Frown,
            gradient: "from-red-600 via-red-500 to-orange-500 shadow-[0_0_20px_rgba(239,68,68,0.4)]"
        };
    };

    const info = getRatingInfo(rating);
    const Icon = info.icon;
    const percentage = rating === 0 ? 0 : (rating / 10) * 100;

    return (
        <div className="group w-full">
            {/* Üst Bilgi: Etiket ve Puan */}
            <div className="flex items-end justify-between mb-2 px-1">
                <div className="flex items-center gap-2">
                    <Icon size={24} className={`${info.text} drop-shadow-md`} />
                    {/* Baslik degil, puan etiketi: h3 iken sayfada h1'den sonra h2'siz h3 kaliyordu (heading-order). */}
                    <p className={`whitespace-nowrap text-lg font-black tracking-tight sm:text-xl ${info.text} drop-shadow-sm`}>
                        {info.label}
                    </p>
                </div>
                <div className="flex max-w-24 flex-col items-end text-right leading-none sm:max-w-none">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">{t("gameRating.scoreLabel")}</span>
                    <span className={`text-xl font-bold ${info.text}`}>{rating.toFixed(1)}</span>
                </div>
            </div>

            {/* Renkli Bar Tasarımı */}
            <div
                onClick={onRateClick}
                className="relative h-5 w-full cursor-pointer overflow-hidden rounded-full border border-white/10 bg-white/10 shadow-inner transition-all hover:border-white/20"
            >
                {/* Noise dokusu kaldirildi: grainy-gradients.vercel.app 402 donuyordu, doku hic
                    gorunmuyordu ve her oyun sayfasinda konsol hatasi birakiyordu. */}

                {/* Ana Puan Barı */}
                <div
                    className={`h-full bg-linear-to-r ${info.gradient} transition-all duration-1000 ease-out relative`}
                    style={{ width: `${percentage}%` }}
                >
                    {/* Parlama Efekti */}
                    <div className="absolute top-0 right-0 bottom-0 w-px bg-white/50 shadow-[0_0_10px_#fff]" />
                </div>

                {/* Dekoratif Segment Çizgileri (RAWG tarzı) */}
                <div className="absolute inset-0 flex pointer-events-none">
                    <div className="w-[20%] border-r border-black/20 h-full"></div>
                    <div className="w-[30%] border-r border-black/20 h-full"></div>
                    <div className="w-[30%] border-r border-black/20 h-full"></div>
                </div>
            </div>

            {/* Alt Link (Call to Action) */}
            <div className="mt-3 flex justify-between items-center">
                {/* Dugme: cubuk fareyle, bu satir klavyeyle de acilir. */}
                <button
                    type="button"
                    onClick={onRateClick}
                    className="cursor-pointer text-left text-xs font-medium text-zinc-300 underline decoration-zinc-500 underline-offset-4 transition-colors group-hover:text-white group-hover:decoration-white"
                >
                    {actionLabel ?? t("gameRating.clickToRate")}
                </button>
                <span className="text-[10px] text-zinc-400">{t("gameRating.outOfTen")}</span>
            </div>
        </div>
    );
}; 