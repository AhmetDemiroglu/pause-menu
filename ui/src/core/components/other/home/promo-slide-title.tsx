import { cn } from "@/core/lib/utils";
import { displayFont } from "@/core/assets/fonts/display-font";

/**
 * Hero tanitim slaytlarinin (AI Kulubu, Gundem, Mobil uygulama) ortak basligi: Shrikhand yazi ve
 * sonunda hafif egik pembe etiket.
 *
 * Satir araligi genis ve etiketin dikey payi var: Turkce buyuk harf noktasi/cengeli ve egik etiket
 * ust satirin harflerine degmesin. Boyut slayt genisligine bagli (cqw, ust elemanda @container
 * sart): etiket tek satirda kalsin, dar slaytta bile metin sutununu asmasin.
 */
export function PromoSlideTitle({ lead, highlight, className }: { lead: string; highlight: string; className?: string }) {
    return (
        <h2
            className={cn(
                displayFont.className,
                "text-[1.4rem] leading-[1.18] text-[#14101F] md:text-[clamp(1.3rem,3.3cqw,2.35rem)] md:leading-[1.3] dark:text-white",
                className,
            )}
        >
            {lead}{" "}
            <span className="my-0.5 inline-block -rotate-2 md:my-1 rounded-[0.35em] bg-[#FF2E88] px-[0.3em] pb-[0.08em] text-white shadow-[0.12em_0.14em_0_0_#14101F] dark:shadow-[0.12em_0.14em_0_0_#000]">
                {highlight}
            </span>
        </h2>
    );
}
