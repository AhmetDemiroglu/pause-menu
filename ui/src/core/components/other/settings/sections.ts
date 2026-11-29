import { Bot, Contact, Database, KeyRound, LayoutGrid, Palette, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";

/** Ayarlar sayfasinin bolumleri. Adres: /profile?section=<key>. Sira, soldaki listenin sirasidir. */
export const SETTINGS_SECTIONS = [
    { key: "overview", icon: LayoutGrid },
    { key: "profile", icon: UserRound },
    { key: "contact", icon: Contact },
    { key: "privacy", icon: ShieldCheck },
    { key: "ai", icon: Bot },
    { key: "security", icon: KeyRound },
    { key: "appearance", icon: Palette },
    { key: "account", icon: Database },
] as const satisfies readonly { key: string; icon: LucideIcon }[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];

export const isSettingsSection = (value: string | null): value is SettingsSection => SETTINGS_SECTIONS.some((s) => s.key === value);

/** Dogum tarihi sunucuda 00:00 UTC. Gun kaymasin diye her iki yonde de yalniz gun parcalari tasinir. */
export const birthDateFromServer = (value: string | Date | null): Date | null => {
    if (!value) return null;
    const d = new Date(value);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};
export const birthDateToServer = (value: Date | null | undefined): Date | null =>
    value ? new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())) : null;
