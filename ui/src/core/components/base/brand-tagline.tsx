"use client";

import { brandFont } from "@/core/assets/fonts/brand-font";
import { useI18n } from "@/core/contexts/locale-context";
import { cn } from "@/core/lib/utils";

/** Marka slogani, videolarin kapanisindaki haliyle: Anton, ikinci cumle marka pembesi. */
export function BrandTagline({ className }: { className?: string }) {
    const t = useI18n();
    return (
        <p className={cn(brandFont.className, "leading-[1.25] tracking-[0.01em] text-[#14101F] dark:text-[#FBF6EA]", className)}>
            {t("footer.taglineLead")} <span className="text-[#FF2E88]">{t("footer.taglineHighlight")}</span>
        </p>
    );
}
