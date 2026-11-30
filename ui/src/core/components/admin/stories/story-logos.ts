import appIcon from "@core/assets/app-icon.png";
import brandMark from "@core/assets/brand-mark.png";
import horizontalOnDark from "@core/assets/logo-horizontal-on-dark.png";
import horizontalOnLight from "@core/assets/logo-horizontal-on-light.png";
import primaryOnDark from "@core/assets/logo-primary-on-dark.png";
import primaryOnLight from "@core/assets/logo-primary-on-light.png";
import type { StoryLogoAssets } from "@/core/lib/story-render";

/**
 * Hikayeye eklenebilen hazir marka logolari. Kimlikler belgeye yazilir (story-render STORY_LOGO_IDS);
 * dosyalar sitenin kendi varliklaridir, ayni kokenden gelir ve canvas'i kirletmez.
 * "Light": acik renk yazi, koyu zemin icin. "Dark": koyu yazi, acik zemin icin.
 */
export const STORY_LOGOS: { id: string; src: string; width: number; height: number; onDark: boolean }[] = [
    { id: "horizontalLight", src: horizontalOnDark.src, width: horizontalOnDark.width, height: horizontalOnDark.height, onDark: true },
    { id: "horizontalDark", src: horizontalOnLight.src, width: horizontalOnLight.width, height: horizontalOnLight.height, onDark: false },
    { id: "primaryLight", src: primaryOnDark.src, width: primaryOnDark.width, height: primaryOnDark.height, onDark: true },
    { id: "primaryDark", src: primaryOnLight.src, width: primaryOnLight.width, height: primaryOnLight.height, onDark: false },
    { id: "mark", src: brandMark.src, width: brandMark.width, height: brandMark.height, onDark: true },
    { id: "appIcon", src: appIcon.src, width: appIcon.width, height: appIcon.height, onDark: true },
];

let pending: Promise<StoryLogoAssets> | null = null;

/** Logo gorsellerini bir kez yukler. Yuklenemeyen logo atlanir, digerleri kullanilir. */
export function loadStoryLogos(): Promise<StoryLogoAssets> {
    pending ??= Promise.all(
        STORY_LOGOS.map(async (logo) => {
            const element = new window.Image();
            element.decoding = "async";
            element.src = logo.src;
            try {
                await element.decode();
                return [logo.id, { element, width: element.naturalWidth, height: element.naturalHeight }] as const;
            } catch {
                return null;
            }
        }),
    ).then((entries) => Object.fromEntries(entries.filter((entry) => entry !== null)));
    return pending;
}
