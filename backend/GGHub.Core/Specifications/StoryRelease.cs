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
    /// </summary>
    public static class StoryRelease
    {
        /// <summary>Sistemde tam tarih varsa o gecerlidir; elle girilen yalniz sistem tarihi yokken kullanilir.</summary>
        public static DateOnly? EffectiveDate(string? gameReleased, DateOnly? manualDate) =>
            GameRelease.TryParseFullDate(gameReleased, out var date) ? date : manualDate;

        public static bool UsesSystemDate(string? gameReleased) =>
            GameRelease.TryParseFullDate(gameReleased, out _);

        /// <summary>Geri sayimin biteceği an (UTC). Tarih cozulemiyorsa null.</summary>
        public static DateTime? TargetUtc(string? gameReleased, DateOnly? manualDate, TimeOnly? releaseTime)
        {
            if (EffectiveDate(gameReleased, manualDate) is not { } date) return null;

            var local = date.ToDateTime(releaseTime ?? TimeOnly.MinValue, DateTimeKind.Unspecified);
            return DateTime.SpecifyKind(local.AddHours(-GameRelease.TurkeyUtcOffsetHours), DateTimeKind.Utc);
        }

        public static DateTime? TargetUtc(Story story, string? gameReleased) =>
            story.Kind == StoryKind.Countdown
                ? TargetUtc(gameReleased, story.ManualReleaseDate, story.ReleaseTime)
                : null;

        /// <summary>Hikaye su an izleyiciye gosterilir mi. Gorunurluk salteri ve dil ayri suzulur.</summary>
        public static bool IsActive(Story story, string? gameReleased, DateTime utcNow)
        {
            if (story.Status != StoryStatus.Published) return false;
            if (story.PublishedAt is not { } publishedAt || publishedAt > utcNow) return false;
            if (string.IsNullOrEmpty(story.MediaUrl)) return false;

            if (story.Kind == StoryKind.Countdown)
            {
                return TargetUtc(story, gameReleased) is { } target
                    && utcNow < target.AddHours(Math.Max(0, story.KeepAfterReleaseHours));
            }

            return story.ExpiresAt is { } expiresAt && expiresAt > utcNow;
        }
    }
}
