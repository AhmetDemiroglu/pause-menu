namespace GGHub.Core.Specifications
{
    /// <summary>
    /// Hikaye duzenleyicisinin sunucu uzerinden cekebilecegi gorsel adresleri.
    ///
    /// Neden vekil: duzenleyici arka plani canvas'a basip disa aktariyor. Baska kokenden gelen gorsel
    /// canvas'i "kirletir" ve disa aktarim hata verir. Gorsel API'den (ayni koken izni olan tek yer)
    /// gecince sorun kalmaz. Liste dar tutulur: yalniz kendi depomuz ve katalogun gorsel kaynaklari.
    /// </summary>
    public static class StoryImageSource
    {
        public const long MaxBytes = 15 * 1024 * 1024;

        private static readonly string[] CatalogHosts =
        {
            "media.rawg.io",
            "images.igdb.com",
            "shared.akamai.steamstatic.com",
            "shared.cloudflare.steamstatic.com",
            "shared.fastly.steamstatic.com",
            "cdn.akamai.steamstatic.com",
            "cdn.cloudflare.steamstatic.com",
        };

        public static bool IsAllowed(string? url, string? ownPublicUrl, out Uri? uri)
        {
            uri = null;
            if (string.IsNullOrWhiteSpace(url) || url.Length > 1000) return false;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed)) return false;
            if (parsed.Scheme != Uri.UriSchemeHttps || !parsed.IsDefaultPort || !string.IsNullOrEmpty(parsed.UserInfo)) return false;

            var host = parsed.Host;
            var allowed = CatalogHosts.Contains(host, StringComparer.OrdinalIgnoreCase);
            if (!allowed && Uri.TryCreate(ownPublicUrl, UriKind.Absolute, out var own))
            {
                allowed = host.Equals(own.Host, StringComparison.OrdinalIgnoreCase);
            }

            if (!allowed) return false;
            uri = parsed;
            return true;
        }
    }
}
