import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TopicView } from "@/core/components/other/topics/topic-view";
import type { TopicKind } from "@/models/topic/topic.model";

/**
 * Konu sayfasi: bir hashtag'in ya da gonderide etiketlenen oyunun gonderileri.
 *
 * Arama motorlarina KAPALI: etiket adresleri sinirsizdir ve her biri sunucuda ayri bir istek
 * demek. robots.ts taramayi kapatir, buradaki noindex adres baska yoldan bulunursa dizine girmesini
 * engeller, sitemap'te de yer almaz. Bu yuzden sunucuda veri cekilmez; liste istemcide yuklenir.
 */
type Props = { params: Promise<{ kind: string; key: string; locale?: string }> };

const isTopicKind = (kind: string): kind is TopicKind => kind === "tag" || kind === "game";

const safeDecode = (value: string): string => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { kind, key } = await params;
    return {
        title: kind === "tag" ? `#${safeDecode(key)}` : "Pause Menu",
        robots: { index: false, follow: false },
    };
}

export default async function Page({ params }: Props) {
    const { kind, key } = await params;
    if (!isTopicKind(kind)) notFound();

    return <TopicView kind={kind} topicKey={safeDecode(key)} />;
}
