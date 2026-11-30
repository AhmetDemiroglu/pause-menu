"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { UserLink } from "@/core/components/base/user-link";
import { useLocalizedHref } from "@/core/hooks/use-localized-href";
import { splitHashtags } from "@/core/lib/hashtags";
import { cn } from "@/core/lib/utils";

/**
 * Backend'in mention semantigi ile ayni: "@" oncesinde harf/rakam/alt-cizgi/nokta OLMAMALI,
 * handle 3-30 karakter. Bastaki karakter guvencesi "a@b.com" gibi e-postalarin eslesmesini engeller.
 * Lookbehind tasinabilirlik icin BILEREK kullanilmiyor; onceki karakter yakalanip aynen geri basiliyor.
 * Grup 1 = onceki karakter, Grup 2 = handle.
 */
export const MENTION_PATTERN_SOURCE = "(^|[^\\p{L}\\p{N}_.])@([\\p{L}\\p{N}_.]{3,30})";

interface MentionTextProps {
    /** Yorum/inceleme govdesi. */
    text: string;
    className?: string;
    /** Mention linkine ekstra sinif. */
    mentionClassName?: string;
    /** Mention'a tiklaninca popover/dialog kapatmak isteyenler icin. */
    onNavigate?: () => void;
    /**
     * false ise mention boyanir ama TIKLANABILIR OLMAZ. Tikanabilir bir kartin
     * icindeki kirpilmis onizlemeler icin: orada ic ice link, kartin kendi
     * tiklamasiyla catisir ve kullanici yanlislikla profile dusar.
     */
    linkify?: boolean;
    /**
     * Verilirse "#konu" etiketleri de boyanir ve konu sayfasina baglanir. Yalniz GONDERILERDE
     * verilir (PostText): inceleme ve yorumlarda etiket saklanmaz, orada duz metin kalir.
     * Kume gonderi genelinde paylasilir (splitHashtags'teki sinir).
     */
    hashtags?: Set<string>;
}

export function MentionText({ text, className, mentionClassName, onNavigate, linkify = true, hashtags }: MentionTextProps) {
    const localizeHref = useLocalizedHref();

    // Regex her cagride yeniden uretiliyor: /g bayrakli paylasimli bir instance'in lastIndex'i
    // eszamanli render'larda birbirine karisirdi.
    const pattern = new RegExp(MENTION_PATTERN_SOURCE, "gu");

    const nodes: ReactNode[] = [];
    let lastIndex = 0;
    let key = 0;
    let match: RegExpExecArray | null;

    const pushPlain = (chunk: string) => {
        if (!chunk) return;
        if (!hashtags) {
            nodes.push(chunk);
            return;
        }
        for (const segment of splitHashtags(chunk, hashtags)) {
            if (segment.kind === "text") {
                nodes.push(segment.value);
            } else if (linkify) {
                nodes.push(
                    <Link
                        key={`hashtag-${key++}`}
                        href={localizeHref(`/topics/tag/${encodeURIComponent(segment.key)}`)}
                        // Konu sayfalari taranmaz (robots.ts); botlara baglanti da verilmez.
                        rel="nofollow"
                        className="font-medium text-mention hover:underline"
                        onClick={onNavigate}
                    >
                        {segment.value}
                    </Link>,
                );
            } else {
                nodes.push(
                    <span key={`hashtag-${key++}`} className="font-medium text-mention">
                        {segment.value}
                    </span>,
                );
            }
        }
    };

    while ((match = pattern.exec(text)) !== null) {
        const [full, precedingChar, handle] = match;

        // Eslesme oncesi duz metin + yakalanan onceki karakter aynen geri basilir.
        pushPlain(`${text.slice(lastIndex, match.index)}${precedingChar}`);

        // Istemci hangi handle'in gercek oldugunu BILMEZ, iyimser linkleriz. Bu guvenli:
        // /profiles/{olmayan} ile /profiles/{gizli} AYNI 404'u doner, yani sizinti olmaz.
        nodes.push(
            linkify ? (
                <UserLink
                    key={`mention-${key++}`}
                    user={{ username: handle }}
                    variant="inline"
                    className={cn("font-medium text-mention hover:underline", mentionClassName)}
                    onNavigate={onNavigate}
                />
            ) : (
                <span key={`mention-${key++}`} className={cn("font-medium text-mention", mentionClassName)}>
                    @{handle}
                </span>
            )
        );

        lastIndex = match.index + full.length;
    }

    pushPlain(text.slice(lastIndex));

    return <span className={className}>{nodes}</span>;
}
