/**
 * "Misafir olarak devam et" secimi. Yalniz bellekte durur: uygulama kapanip acilinca ya da cikis
 * yapilinca sifirlanir ve giris ekrani yeniden ilk ekran olur.
 */
let guest = false;
const listeners = new Set<() => void>();

export function setGuestSession(value: boolean) {
  if (guest === value) return;
  guest = value;
  listeners.forEach((listener) => listener());
}

export const guestSessionStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get: () => guest,
};
