import type { Post } from "@/models/post/post.model";

/**
 * Yeni kok gonderinin acik listelere (ana sayfa akisi, profildeki Gonderiler) ANINDA dusmesi icin olay yolu.
 *
 * Gonderi artik her sayfadan (kenar cubugundaki "Gonderi Yayinla" penceresi) yazilabiliyor; listeler
 * ise yerel state tutuyor ve birbirini tanimiyor. Mobildeki post-created-bus ile ayni desen.
 * Yanitlar buraya girmez: akis ve profil yalniz kok gonderi listeler.
 */
type Listener = (post: Post) => void;

const listeners = new Set<Listener>();

export function emitPostCreated(post: Post): void {
    listeners.forEach((listener) => listener(post));
}

export function onPostCreated(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
