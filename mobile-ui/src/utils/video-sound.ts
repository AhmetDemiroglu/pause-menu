import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';

import { StorageKeys } from '@/src/utils/storage-keys';

/**
 * Ses tercihi: bir videoda ses acilirsa butun videolar sesli, kapatilirsa hepsi sessiz oynar ve bu
 * tercih cihazda kalir. Okuma bitene kadar sessiz sayilir (beklenmedik ses cikmasin).
 */
let soundOn = false;
let touched = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

void (async () => {
  try {
    const stored = await SecureStore.getItemAsync(StorageKeys.videoSound);
    // Okuma surerken kullanici dugmeye bastiysa onun karari gecerli.
    if (!touched && stored === 'on') {
      soundOn = true;
      emit();
    }
  } catch {
    // Okunamadi: sessiz.
  }
})();

export function setSound(on: boolean): void {
  touched = true;
  soundOn = on;
  emit();
  SecureStore.setItemAsync(StorageKeys.videoSound, on ? 'on' : 'off').catch(() => undefined);
}

export const useSoundOn = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => soundOn,
  );
