import { AxiosError } from "axios";

/**
 * Sunucu "bu icerik sana kapali" mi dedi (403), ya da kayit yok/gizli mi (404)?
 *
 * Detay sayfalari ilk HTML'i ANONIM veriyle cizer; giris yapmis kullanicinin yetkili istegi reddedilince
 * react-query eldeki veriyi tutar. Ag hatasinda dogru olan budur (Googlebot API'ye gidemez, icerik silinmez)
 * ama engelleyen kullanicinin listesi ekranda kaliyordu. Bu iki durumda eldeki veri GOSTERILMEZ.
 */
export function isAccessDenied(error: unknown): boolean {
    const status = error instanceof AxiosError ? error.response?.status : undefined;
    return status === 403 || status === 404;
}
