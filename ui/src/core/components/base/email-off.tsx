/**
 * Cloudflare "Email Address Obfuscation" HTML'deki e-posta adreslerini kendi baglantisina cevirip sayfaya
 * betik ekler. Sunucu HTML'i degistigi icin React hidrasyonu uyusmazlik verir (#418) ve TUM sayfa istemcide
 * bastan cizilir: her sayfada fazladan is, ana sayfada acilis animasyonunun yarida silinmesi (29 Kas 2026).
 * Cloudflare bu yorum ciftinin arasina dokunmaz; React yorum basamadigi icin yorumlar span icinde verilir.
 * E-posta adresi basan her yer bununla sarilir (JSON-LD ve input placeholder'lari etkilenmez).
 */
export function EmailOff({ children }: { children: React.ReactNode }) {
    return (
        <>
            <span hidden dangerouslySetInnerHTML={{ __html: "<!--email_off-->" }} />
            {children}
            <span hidden dangerouslySetInnerHTML={{ __html: "<!--/email_off-->" }} />
        </>
    );
}
