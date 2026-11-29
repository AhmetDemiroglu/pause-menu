import { useSyncExternalStore } from "react";

/**
 * Ses tercihi: kullanici bir videoda sesi acarsa butun videolar sesli, kapatirsa hepsi sessiz oynar.
 * Tercih cihazda saklanir. Ilk deger kapali.
 *
 * "blocked" tercih DEGILDIR: tarayici, sayfada hicbir dokunus olmadan sesli oynatmayi reddeder. O durumda
 * video sessiz baslar, tercih oldugu gibi kalir ve ilk dokunusta ses acilir.
 */
const STORAGE_KEY = "pm-video-sound";

let preference: boolean | null = null;
let blocked = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

function readPreference(): boolean {
    if (preference === null) {
        try {
            preference = localStorage.getItem(STORAGE_KEY) === "on";
        } catch {
            preference = false;
        }
    }
    return preference;
}

/** Su an gercekten ses cikmali mi? */
export const isSoundOn = (): boolean => readPreference() && !blocked;

export function setSound(on: boolean): void {
    preference = on;
    blocked = false;
    try {
        localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
        // Gizli pencere: tercih bu sayfa boyunca gecerli.
    }
    emit();
}

const unblock = (event: Event) => {
    // Ses dugmesinin kendisine dokunuldu: kararini dugme verir. Yoksa dokunus sesi once acar, tiklama geri kapatirdi.
    if (event.target instanceof Element && event.target.closest("[data-sound-toggle]")) return;
    window.removeEventListener("pointerdown", unblock, true);
    window.removeEventListener("keydown", unblock, true);
    if (!blocked) return;
    blocked = false;
    emit();
};

/** Tarayici sesli oynatmayi reddetti: sessiz devam, ilk dokunusta ses. */
export function reportSoundBlocked(): void {
    if (blocked) return;
    blocked = true;
    window.addEventListener("pointerdown", unblock, true);
    window.addEventListener("keydown", unblock, true);
    emit();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY) return;
        preference = event.newValue === "on";
        listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

/** Sunucuda ve ilk cizimde kapali: hidrasyon farki olusmaz. */
export const useSoundOn = (): boolean => useSyncExternalStore(subscribe, isSoundOn, () => false);
