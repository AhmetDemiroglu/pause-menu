"use client";

import { PenLine } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/core/components/ui/tooltip";
import { useComposeDialog } from "@/core/components/other/posts/compose-dialog";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";

interface PublishButtonProps {
    collapsed?: boolean;
    className?: string;
    /** Pencere acilmadan once (mobil cekmeceyi kapatmak icin). */
    onBeforeOpen?: () => void;
}

/**
 * "Gonderi Yayinla": kenar cubugundaki tek birincil eylem. Gezinme satirlarindan bilerek ayri durur
 * (dolu kapsul, marka pembesinden turuncuya gecis, hafif isima); gorunum globals.css "publish-cta".
 */
export function PublishButton({ collapsed = false, className, onBeforeOpen }: PublishButtonProps) {
    const t = useI18n();
    const { openComposer } = useComposeDialog();
    const label = t("nav.publishPost");

    const button = (
        <button
            type="button"
            onClick={() => {
                onBeforeOpen?.();
                openComposer();
            }}
            aria-label={label}
            className={cn(
                "publish-cta group relative flex cursor-pointer items-center justify-center overflow-hidden rounded-full font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                collapsed ? "mx-auto size-10" : "h-11 w-full gap-2 px-4 text-sm",
                className,
            )}
        >
            <PenLine className="relative size-[1.1rem] shrink-0 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110" />
            {collapsed ? null : <span className="sidebar-label relative truncate">{label}</span>}
        </button>
    );

    if (!collapsed) return button;

    return (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="right">{label}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
