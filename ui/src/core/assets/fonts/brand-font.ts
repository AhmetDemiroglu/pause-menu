import { Anton } from "next/font/google";

/**
 * Marka yazisi (Anton, SIL OFL): logodaki harflerle ve videolarin kapanisindaki slogan ile ayni.
 * On yuklenmez: alt bilgi her sayfada ve ekranin cok altinda, ana icerikle yaris etmesin. "block":
 * Turkce harfler ayri dosyada (latin-ext) geldigi icin iki fontun karistigi bir son durum olmaz.
 */
export const brandFont = Anton({
    weight: "400",
    subsets: ["latin", "latin-ext"],
    display: "block",
    preload: false,
});
