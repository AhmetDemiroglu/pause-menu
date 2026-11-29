"use client";

import { useQuery } from "@tanstack/react-query";
import { getSiteStats } from "@/api/home/home.api";
import { useCurrentLocale } from "@/core/contexts/locale-context";
import { SiteStats } from "@/models/home/home.model";

const REFRESH_MS = 60_000;

/**
 * Site sayaclari, canli. Ilk deger sunucudan gelen HTML'dedir; sayfa acilinca ve sekme onde kaldigi
 * surece dakikada bir tazelenir (API tarafinda da 60 sn onbellek var, sekme sayisi yuk yapmaz).
 * Istek basarisizsa eldeki deger kalir.
 */
export function useSiteStats(initial: SiteStats | null | undefined): SiteStats | null {
    const locale = useCurrentLocale();
    const { data } = useQuery({
        // Bot sayisi dile gore degisir.
        queryKey: ["site-stats", locale],
        queryFn: getSiteStats,
        placeholderData: initial ?? undefined,
        staleTime: REFRESH_MS,
        refetchInterval: REFRESH_MS,
        refetchOnWindowFocus: true,
        retry: false,
    });

    return data ?? initial ?? null;
}
