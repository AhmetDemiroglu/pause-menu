using GGHub.Core.Entities;

namespace GGHub.Core.Specifications
{
    /// <summary>
    /// Hikayenin geri sayim hedefi ve "su an yayinda mi" sorusunun tek cevabi.
    ///
    /// Tarih hikayeye KOPYALANMAZ: katalog isleri (RAWG, IGDB, Steam) Game.Released'i dogrudan
    /// veritabaninda guncelliyor. Hedef her okumada cozulur, cikis ertelenince geri sayim da kayar.
    /// Gun siniri GameRelease ile ayni (Turkiye, UTC+3): "cikti" rozeti ile geri sayimin sifiri
    /// ayni anda olur.
    ///
    /// Kesin olmayan tarih (yalniz yil duyurusu ya da admin'in "kesin degil" isareti) sayac
    /// hedefi OLMAZ: hikaye "tarih bekleniyor" haliyle kalir, katalog gercek gunu yazinca sayac
    /// kendiliginden baslar.
    /// </summary>
    public static class StoryRelease
    {
        /// <summary>
        /// Sistem tarihi kesin degil mi. Iki durum:
        /// 1) Gelecekteki 31 Aralik: IGDB ve Steam yalniz yili duyurulan oyunda yilin son gununu
        ///    veriyor. Bu tarihler 3 Ara 2026'dan once kataloga yazildi ve orada duruyor.
        /// 2) Admin bu degeri "kesin degil" diye isaretledi (Story.UnconfirmedRelease). Katalog
        ///    tarihi degistirince isaret tutmaz, yeni tarih kesin sayilir.
        /// Gecmisteki tarih her zaman kesin sayilir: site de o gun oyunu "cikti" sayiyor
        /// (GameRelease.IsUnreleased); hikaye ile site ayni cevabi verir.
        /// </summary>
        public static bool IsTentative(string? gameReleased, string? unconfirmedRelease, DateTime utcNow)
        {
            if (!GameRelease.TryParseFullDate(gameReleased, out var date)) return false;
            if (date <= Today(utcNow)) return false;
            if (date.Month == 12 && date.Day == 31) return true;
            return !string.IsNullOrEmpty(unconfirmedRelease) && string.Equals(gameReleased![..10], unconfirmedRelease, StringComparison.Ordinal);
        }

        /// <summary>Sistemdeki kesin tam tarih. Tarih yoksa ya da kesin degilse null.</summary>
        public static DateOnly? SystemDate(string? gameReleased, string? unconfirmedRelease, DateTime utcNow) =>
            GameRelease.TryParseFullDate(gameReleased, out var date) && !IsTentative(gameReleased, unconfirmedRelease, utcNow)
                ? date
                : null;

        /// <summary>
        /// Kesin sistem tarihi varsa o gecerlidir; elle girilen yalniz kesin sistem tarihi yokken
        /// kullanilir (sistemde yalniz yil varken admin'in bildigi gun one gecer).
        /// </summary>
        public static DateOnly? EffectiveDate(string? gameReleased, string? unconfirmedRelease, DateOnly? manualDate, DateTime utcNow) =>
            SystemDate(gameReleased, unconfirmedRelease, utcNow) ?? manualDate;

        public static bool UsesSystemDate(string? gameReleased, string? unconfirmedRelease, DateTime utcNow) =>
            SystemDate(gameReleased, unconfirmedRelease, utcNow) != null;

        /// <summary>Kesin olmayan sistem tarihinin yili ("2027'de"). Yoksa null.</summary>
        public static int? TentativeYear(string? gameReleased, string? unconfirmedRelease, DateTime utcNow) =>
            IsTentative(gameReleased, unconfirmedRelease, utcNow) && GameRelease.TryParseFullDate(gameReleased, out var date)
                ? date.Year
                : null;

        /// <summary>Geri sayimin biteceği an (UTC). Kesin tarih yoksa null: sayac "tarih bekleniyor" der.</summary>
        public static DateTime? TargetUtc(string? gameReleased, string? unconfirmedRelease, DateOnly? manualDate, TimeOnly? releaseTime, DateTime utcNow)
        {
            if (EffectiveDate(gameReleased, unconfirmedRelease, manualDate, utcNow) is not { } date) return null;

            var local = date.ToDateTime(releaseTime ?? TimeOnly.MinValue, DateTimeKind.Unspecified);
            return DateTime.SpecifyKind(local.AddHours(-GameRelease.TurkeyUtcOffsetHours), DateTimeKind.Utc);
        }

        public static DateTime? TargetUtc(Story story, string? gameReleased, DateTime utcNow) =>
            story.Kind == StoryKind.Countdown
                ? TargetUtc(gameReleased, story.UnconfirmedRelease, story.ManualReleaseDate, story.ReleaseTime, utcNow)
                : null;

        /// <summary>
        /// Hikaye su an izleyiciye gosterilir mi. Gorunurluk salteri ve dil ayri suzulur.
        /// Geri sayimda kesin tarih varsa cikistan (ve istenen bekleme suresinden) sonra kalkar;
        /// kesin tarih yoksa durur. Sayacin gizli olmasi bu kurali degistirmez.
        /// </summary>
        public static bool IsActive(Story story, string? gameReleased, DateTime utcNow)
        {
            if (story.Status != StoryStatus.Published) return false;
            if (story.PublishedAt is not { } publishedAt || publishedAt > utcNow) return false;
            if (string.IsNullOrEmpty(story.MediaUrl)) return false;

            if (story.Kind == StoryKind.Countdown)
            {
                return TargetUtc(story, gameReleased, utcNow) is not { } target
                    || utcNow < target.AddHours(Math.Max(0, story.KeepAfterReleaseHours));
            }

            return story.ExpiresAt is { } expiresAt && expiresAt > utcNow;
        }

        private static DateOnly Today(DateTime utcNow) =>
            DateOnly.FromDateTime(utcNow.AddHours(GameRelease.TurkeyUtcOffsetHours));
    }
}
