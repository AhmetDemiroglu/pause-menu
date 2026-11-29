"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/core/components/ui/dialog";
import { Skeleton } from "@/core/components/ui/skeleton";
import { useI18n } from "@/core/contexts/locale-context";
import { useAuth } from "@/core/hooks/use-auth";

const PostComposer = dynamic(
    () => import("@/core/components/other/posts/post-composer").then((m) => m.PostComposer),
    { ssr: false, loading: () => <Skeleton className="h-28 w-full rounded-xl" /> },
);

interface ComposeDialogContextValue {
    openComposer: () => void;
}

const ComposeDialogContext = createContext<ComposeDialogContextValue | null>(null);

export function useComposeDialog(): ComposeDialogContextValue {
    const value = useContext(ComposeDialogContext);
    if (!value) throw new Error("useComposeDialog, ComposeDialogProvider icinde kullanilmali.");
    return value;
}

/** Bahis onerileri acikken PostComposer kokune konur (post-composer.tsx). */
const MENTION_OPEN_SELECTOR = "[data-composer-mention-open='true']";

/**
 * Her sayfadan acilan gonderi penceresi. Kenar cubugunun ICINDE degil kabukta durur: masaustu cubugu
 * overflow-hidden ve backdrop-blur tasiyor, mobil cekmece ise kapaninca icerigini soker.
 */
export function ComposeDialogProvider({ children }: { children: React.ReactNode }) {
    const t = useI18n();
    const { isAuthenticated } = useAuth();
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [dirty, setDirty] = useState(false);

    const openComposer = useCallback(() => setOpen(true), []);
    const value = useMemo(() => ({ openComposer }), [openComposer]);

    // Sayfa degisirse (bahis baglantisi, geri tusu) pencere eski sayfada asili kalmasin.
    useEffect(() => setOpen(false), [pathname]);

    const handleOpenChange = (next: boolean) => {
        setOpen(next);
        if (!next) setDirty(false);
    };

    return (
        <ComposeDialogContext.Provider value={value}>
            {children}
            <Dialog open={open && isAuthenticated} onOpenChange={handleOpenChange}>
                {/* overflow verilmez: bahis onerileri pencerenin altina tasarak acilir. Ustten konumlanir ki
                    anket ve gorsel eklendikce pencere asagi buyusun, yazi alani yerinden oynamasin. */}
                <DialogContent
                    className="top-4 translate-y-0 gap-3 rounded-2xl p-4 pt-3 sm:top-[12vh] sm:max-w-xl"
                    onEscapeKeyDown={(event) => {
                        // Radix Escape'i document'te yakalar: oneri listesini kapatan tus pencereyi de kapatirdi.
                        // Yazilmis taslak da tek tusla kaybolmasin; kapatma carpiyla.
                        if (dirty || document.querySelector(MENTION_OPEN_SELECTOR)) event.preventDefault();
                    }}
                    onInteractOutside={(event) => {
                        if (dirty) event.preventDefault();
                    }}
                >
                    <DialogTitle className="flex h-6 items-center text-sm font-bold">{t("posts.newTitle")}</DialogTitle>
                    <DialogDescription className="sr-only">{t("posts.placeholder")}</DialogDescription>
                    <PostComposer
                        autoFocus
                        className="rounded-none border-0 bg-transparent p-0"
                        onDirtyChange={setDirty}
                        onCreated={() => handleOpenChange(false)}
                    />
                </DialogContent>
            </Dialog>
        </ComposeDialogContext.Provider>
    );
}
