import type { StoryFeed } from "@/models/story/story.model";
import type { AppLocale } from "@/i18n/config";
import { serverGet } from "@/api/server-fetch";

/**
 * Hikaye sirasinin ANONIM hali, ilk HTML icin.
 *
 * Neden sunucuda: sira hero'nun ustunde. Istemcide cekilseydi hero yuklendikten sonra asagi
 * kayardi (CLS). Burada daireler ilk HTML'de gelir; hikaye yoksa sira hic cizilmez.
 *
 * Neden /home/content icinde degil: o yanit 5 dk onbellekli, yeni paylasim 5 dk gorunmezdi.
 * Bu uc 60 sn. Next Data Cache suresi dolunca eskiyi verip arkada tazeler, yani istek yalniz
 * onbellek BOSKEN (deploy sonrasi) bekler; o durumda ust sinir 600 ms.
 *
 * "Yalniz adminler" modunda anonim yanit bostur. Admin sirayi istemci sorgusuyla gorur.
 */
export async function getStoryFeedServer(locale: AppLocale): Promise<StoryFeed | null> {
    const { data } = await serverGet<StoryFeed>("/api/stories", {
        locale,
        revalidate: 60,
        tags: [`stories-${locale}`],
        timeoutMs: 600,
    });
    return data;
}
