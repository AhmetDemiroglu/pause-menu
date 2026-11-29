/**
 * "Uygulama gosterilmeye hazir" isareti. Oturum okunup navigator mount olunca (RootLayoutNav) ya da
 * surum kapisi engel ekranini gosterince (AppReleaseGate) verilir; acilis animasyonu perdesini bunu
 * bekleyerek acar. React agacinin iki ayri dalindan verildigi icin context degil, modul durumu.
 */
let ready = false;
const listeners = new Set<() => void>();

export function markBootReady() {
  if (ready) return;
  ready = true;
  listeners.forEach((listener) => listener());
}

export const bootReadyStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get: () => ready,
};
