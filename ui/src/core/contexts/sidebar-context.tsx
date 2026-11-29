"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";

interface SidebarContextValue {
    isCollapsed: boolean;
    isMobileOpen: boolean;
    toggleCollapsed: () => void;
    setMobileOpen: (open: boolean) => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

const STORAGE_KEY = "sidebar-collapsed";

/** Kayitli tercih "acik" ise genisligi hidrasyondan ONCE ayirir (globals.css html[data-sidebar]): icerik kaymaz. */
const OPEN_ATTRIBUTE = "data-sidebar";
const RESERVE_WIDTH_SCRIPT = `try{if(localStorage.getItem("${STORAGE_KEY}")==="false")document.documentElement.setAttribute("${OPEN_ATTRIBUTE}","open")}catch(e){}`;

// Sunucuda layout efekti uyari verir; orada hic calismaz.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function SidebarProvider({ children }: { children: React.ReactNode }) {
    // Ilk render sunucuyla AYNI olmali (daraltilmis). Tercih useState baslangicinda okununca kenar cubugunu
    // acik birakan herkeste hidrasyon uyusmuyor (#418), her sayfa istemcide bastan ciziliyor ve ana sayfa
    // acilis animasyonu yarida siliniyordu (29 Kas 2026). Tercih hidrasyondan sonra, boyamadan once uygulanir.
    const [isCollapsed, setIsCollapsed] = useState(true);

    useIsomorphicLayoutEffect(() => {
        try {
            if (localStorage.getItem(STORAGE_KEY) === "false") setIsCollapsed(false);
        } catch {}
    }, []);

    // Gercek genislik devralinca (ya da daraltilinca) yer tutucu kalkar.
    useIsomorphicLayoutEffect(() => {
        if (!isCollapsed) document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
    }, [isCollapsed]);
    const [isMobileOpen, setMobileOpen] = useState(false);
    const pathname = usePathname();

    // Auto-close mobile sidebar on route change
    useEffect(() => {
        setMobileOpen(false);
    }, [pathname]);

    // Persist collapsed state
    const toggleCollapsed = useCallback(() => {
        setIsCollapsed((prev) => {
            const next = !prev;
            try {
                localStorage.setItem(STORAGE_KEY, String(next));
            } catch {}
            return next;
        });
    }, []);

    return (
        <SidebarContext.Provider value={{ isCollapsed, isMobileOpen, toggleCollapsed, setMobileOpen }}>
            <script dangerouslySetInnerHTML={{ __html: RESERVE_WIDTH_SCRIPT }} />
            {children}
        </SidebarContext.Provider>
    );
}

export function useSidebar() {
    const context = useContext(SidebarContext);
    if (!context) {
        throw new Error("useSidebar must be used within SidebarProvider");
    }
    return context;
}
