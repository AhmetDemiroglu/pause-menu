using GGHub.Application.Dtos;
using GGHub.Application.DTOs.Common;
using GGHub.Application.Interfaces;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using System.Globalization;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// DB-merkezli discover servisi. RAWG live API kullanmaz; tüm veri local Games tablosundan gelir.
    /// Default (filtresiz) modda kalite skoru + haftalık rotasyon uygular.
    /// Filtreli modda deterministik, sayfalanabilir sonuçlar döner.
    /// </summary>
    public class DiscoverService : IDiscoverService
    {
        private readonly GGHubDbContext _context;
        private readonly IMemoryCache _cache;
        private readonly IGameService _gameService;

        // Default feed için minimum kalite eşikleri.
        // Bu değerlerden EN AZ BİRİ sağlanmalı.
        private const double DEFAULT_MIN_RATING = 3.0;
        private const int DEFAULT_MIN_METACRITIC = 60;
        private const int DEFAULT_MIN_ADDED = 500;

        // Haftalık rotasyon için asal sayı çarpanı.
        // Her hafta farklı bir offset üretir; aynı hafta içinde sonuçlar kararlı kalır.
        private const int ROTATION_MODULUS = 97;

        // Genre numeric RAWG ID → slug eşlemesi (web numeric ID gönderir, DB slug saklar)
        // internal: RawgGameService de bu tabloyu kullanır
        internal static readonly IReadOnlyDictionary<string, string> GenreIdToSlug =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["4"]  = "action",
                ["51"] = "indie",
                ["3"]  = "adventure",
                ["5"]  = "role-playing-games-rpg",
                ["10"] = "strategy",
                ["2"]  = "shooter",
                ["7"]  = "puzzle",
                ["11"] = "arcade",
                ["83"] = "platformer",
                ["1"]  = "racing",
                ["59"] = "massively-multiplayer",
                ["15"] = "sports",
                ["6"]  = "fighting",
                ["14"] = "simulation",
            };

        // Platform numeric RAWG ID → slug eşlemesi
        // internal: RawgGameService de bu tabloyu kullanır
        internal static readonly IReadOnlyDictionary<string, string> PlatformIdToSlug =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["4"]   = "pc",
                ["187"] = "playstation5",
                ["18"]  = "playstation4",
                ["186"] = "xbox-series-x",
                ["1"]   = "xbox-one",
                ["7"]   = "nintendo-switch",
                ["3"]   = "ios",
                ["21"]  = "android",
                ["5"]   = "macos",
                ["6"]   = "linux",
            };

        public DiscoverService(GGHubDbContext context, IMemoryCache cache, IGameService gameService)
        {
            _context = context;
            _cache = cache;
            _gameService = gameService;
        }

        public async Task<PaginatedResult<GameDto>> DiscoverAsync(DiscoverQueryParams q, int? userId = null)
        {
            // Aramali kesfet, sitenin tek oyun aramasina gider (GameSearchEngine, GetGamesAsync
            // uzerinden). Burada eskiden ayri bir arama vardi: adin icinde ham harf dizisi ariyordu,
            // "marvels" yazan "Marvel's ..." oyunlarini bulamiyordu ve ust cubukla farkli sonuc
            // veriyordu (3 Aralik 2026). Tur, platform, tarih ve sira secimi aynen gecer.
            // Kesfet DB-merkezli kalir: canli katalog adimi kapali (eksik oyunu ust cubuk aramasi,
            // haber botu ve Worker'in taramalari getirir).
            if (!string.IsNullOrWhiteSpace(q.Search))
            {
                return await _gameService.SearchGamesAsync(new GameQueryParams
                {
                    Page = q.Page,
                    PageSize = q.PageSize,
                    Search = q.Search,
                    Genres = q.Genres,
                    Platforms = q.Platforms,
                    Ordering = q.Ordering,
                    Dates = q.Dates,
                }, userId, allowLiveCatalog: false);
            }

            var query = BuildBaseQuery(q);

            int totalCount = await query.CountAsync();

            var ordered = ApplyOrdering(query, q);

            var games = await ordered
                .Skip((q.Page - 1) * q.PageSize)
                .Take(q.PageSize)
                .Select(g => new
                {
                    g.Id,
                    g.RawgId,
                    g.Slug,
                    g.Name,
                    g.Released,
                    g.BackgroundImage,
                    g.Rating,
                    g.Metacritic,
                    g.AverageRating,
                    g.RatingCount,
                    g.IgdbRating,
                    g.IgdbRatingCount,
                    g.GenresJson,
                    g.PlatformsJson,
                })
                .ToListAsync();

            var wishlistSet = await GetWishlistSetAsync(userId);

            var items = games.Select(g => new GameDto
            {
                Id = g.Id,
                RawgId = g.RawgId,
                Slug = g.Slug,
                Name = g.Name,
                Released = g.Released,
                BackgroundImage = g.BackgroundImage,
                Rating = g.Rating,
                Metacritic = g.Metacritic,
                GghubRating = g.AverageRating,
                GghubRatingCount = g.RatingCount,
                IgdbRating = g.IgdbRating,
                IgdbRatingCount = g.IgdbRatingCount,
                IsInWishlist = wishlistSet.Contains(g.RawgId),
                Platforms = DeserializePlatforms(g.PlatformsJson),
                Genres = DeserializeGenres(g.GenresJson),
            }).ToList();

            return new PaginatedResult<GameDto>
            {
                Items = items,
                TotalCount = totalCount,
                Page = q.Page,
                PageSize = q.PageSize,
            };
        }

        // ------------------------------------------------------------------ //
        //  Query builder                                                       //
        // ------------------------------------------------------------------ //

        private IQueryable<GGHub.Core.Entities.Game> BuildBaseQuery(DiscoverQueryParams q)
        {
            var query = _context.Games.AsNoTracking();

            // Görüntü olmayan oyunları her zaman dışla (kart gösterimi için zorunlu)
            query = query.Where(g => g.BackgroundImage != null);

            // Arama buraya gelmez (DiscoverAsync basinda ortak aramaya yonlenir).
            bool hasActiveFilters =
                !string.IsNullOrWhiteSpace(q.Genres)
                || !string.IsNullOrWhiteSpace(q.Platforms)
                || !string.IsNullOrWhiteSpace(q.Dates);

            if (!hasActiveFilters)
            {
                // Filtresiz default feed: minimum kalite eşiğini uygula.
                // Metacritic, RAWG rating veya popülerlik sinyallerinden biri yeterli.
                // Steam kaynaklı oyunlar istisna: Steam'in öne çıkanlar listesi veya kullanıcı
                // aramasıyla girdiler (küratörlü/talep edilmiş) ve henüz RAWG sinyalleri yok.
                query = query.Where(g =>
                    (g.Metacritic != null && g.Metacritic >= DEFAULT_MIN_METACRITIC)
                    || (g.Rating != null && g.Rating >= DEFAULT_MIN_RATING)
                    || (g.RawgAdded != null && g.RawgAdded >= DEFAULT_MIN_ADDED)
                    || g.ImportSource == "steam"
                    // IGDB kaynakli buyuk yapimlarin (konsol ozel, henuz cikmamis) RAWG/Steam
                    // sinyali hic yok; populerlik kaniti TrendScore'dur.
                    || g.TrendScore > 0);
            }

            if (!string.IsNullOrWhiteSpace(q.Genres))
            {
                var slug = NormalizeToSlug(q.Genres.Trim(), GenreIdToSlug);
                if (!string.IsNullOrEmpty(slug))
                {
                    // GenresJson formatı: [{"Name":"Action","Slug":"action"},...]
                    query = query.Where(g =>
                        g.GenresJson != null
                        && EF.Functions.Like(g.GenresJson, $"%\"Slug\":\"{slug}\"%"));
                }
            }

            if (!string.IsNullOrWhiteSpace(q.Platforms))
            {
                var slug = NormalizeToSlug(q.Platforms.Trim(), PlatformIdToSlug);
                if (!string.IsNullOrEmpty(slug))
                {
                    // PlatformsJson formatı: [{"Name":"PC","Slug":"pc"},...]
                    query = query.Where(g =>
                        g.PlatformsJson != null
                        && EF.Functions.Like(g.PlatformsJson, $"%\"Slug\":\"{slug}\"%"));
                }
            }

            if (!string.IsNullOrWhiteSpace(q.Dates))
            {
                var parts = q.Dates.Split(',');
                if (parts.Length == 2)
                {
                    var start = parts[0].Trim();
                    var end = parts[1].Trim();
                    // Released "yyyy-MM-dd" formatındaki string; ISO formatı string karşılaştırması ile doğru çalışır
                    if (!string.IsNullOrEmpty(start))
                        query = query.Where(g => g.Released != null && string.Compare(g.Released, start) >= 0);
                    if (!string.IsNullOrEmpty(end))
                        query = query.Where(g => g.Released != null && string.Compare(g.Released, end) <= 0);
                }
            }

            return query;
        }

        // ------------------------------------------------------------------ //
        //  Ordering                                                            //
        // ------------------------------------------------------------------ //

        private IOrderedQueryable<GGHub.Core.Entities.Game> ApplyOrdering(
            IQueryable<GGHub.Core.Entities.Game> query,
            DiscoverQueryParams q)
        {
            return q.Ordering switch
            {
                "-metacritic" => query
                    .OrderByDescending(g => g.Metacritic ?? 0)
                    .ThenByDescending(g => g.Rating ?? 0),

                "-released" => query
                    .OrderByDescending(g => g.Released ?? "0000-00-00")
                    .ThenByDescending(g => g.Rating ?? 0),

                "-added" => query
                    .OrderByDescending(g => g.RawgAdded ?? 0)
                    .ThenByDescending(g => g.Rating ?? 0),

                "-rating" => query
                    .OrderByDescending(g => g.Rating ?? 0)
                    .ThenByDescending(g => g.RawgAdded ?? 0),

                "name" => query
                    .OrderBy(g => g.Name)
                    .ThenByDescending(g => g.Rating ?? 0),

                "-name" => query
                    .OrderByDescending(g => g.Name)
                    .ThenByDescending(g => g.Rating ?? 0),

                // Canlı trend sırası (TrendScoreJob hesaplar, 3 saatte bir tazelenir)
                "-trending" => query
                    .OrderByDescending(g => g.TrendScore)
                    .ThenByDescending(g => g.Metacritic ?? 0),

                // "relevance", null, "" → canlı trend + kalite karışımı
                _ => ApplyDefaultOrdering(query),
            };
        }

        private IOrderedQueryable<GGHub.Core.Entities.Game> ApplyDefaultOrdering(
            IQueryable<GGHub.Core.Entities.Game> query)
        {
            // ÖNEMLİ: Bu sıralamanın ilk sürümü tamamen sabit alanlara (metacritic/rating/added)
            // dayanıyordu ve rotasyon HAFTALIK olduğu için keşfet listesi haftalarca aynı
            // kalıyordu. Artık ana bileşen TrendScoreJob'ın 3 saatte bir hesapladığı canlı
            // TrendScore; kalite alanları yalnızca skoru olmayan (henüz hesaplanmamış) oyunlar
            // için yedek olarak duruyor ve rotasyon da GÜNLÜK.
            //
            // Composite scoring: popülarite ağırlıklı bir öneri kuyruğu.
            // Ağırlıklar: Pop %40, Metacritic %25, RAWG Rating %15, Recency %15, Rotation %5.
            //
            // Popülarite fallback zinciri: RawgAdded → RawgRatingsCount*10 → RatingCount*50 →
            // (Metacritic≥75 ve son 2 yıl içindeyse 200 yapay puan, aksi halde 0).
            //
            // Recency: son 2 yıl = 100, 3–5 yıl = 50, daha eski = 0 (ISO 'yyyy-MM-dd' lexicographic compare).
            //
            // Rotation: aynı hafta içinde sayfalama kararlı, haftadan haftaya üst sıralama döner.
            // Rotasyon tohumu GÜNLÜK: haftalık tohum listeyi 7 gün boyunca dondurup
            // "hep aynı oyunlar" hissi veriyordu.
            int weekSeed = DateTime.UtcNow.DayOfYear;
            string twoYearsAgoIso = DateTime.UtcNow.AddYears(-2).ToString("yyyy-MM-dd");
            string fiveYearsAgoIso = DateTime.UtcNow.AddYears(-5).ToString("yyyy-MM-dd");
            const int POP_CAP = 10000;

            return query
                .OrderByDescending(g =>
                    // Canlı trend skoru (TrendScoreJob). Bileşenlerin en ağırlıklısı: keşfet
                    // listesinin gerçekten hareket etmesini sağlayan tek sinyal budur.
                    // Tavan yüksek tutuluyor; düşük tavan güncel çıkışları eski klasiklerle
                    // aynı seviyeye çekip listeyi yine donduruyordu.
                    Math.Min(g.TrendScore, 1200) * 0.85
                    // Pop signal (capped & normalized to 0-100)
                    + (
                        (g.RawgAdded != null && g.RawgAdded > 0
                            ? (g.RawgAdded.Value > POP_CAP ? 100.0 : g.RawgAdded.Value / 100.0)
                            : g.RawgRatingsCount != null && g.RawgRatingsCount > 0
                                ? (g.RawgRatingsCount.Value * 10 > POP_CAP ? 100.0 : g.RawgRatingsCount.Value * 10 / 100.0)
                                : g.RatingCount > 0
                                    ? (g.RatingCount * 50 > POP_CAP ? 100.0 : g.RatingCount * 50 / 100.0)
                                    : ((g.Metacritic ?? 0) >= 75
                                        && g.Released != null
                                        && g.Released.CompareTo(twoYearsAgoIso) >= 0
                                        ? 20.0 : 0.0)
                        ) * 0.40
                    )
                    // Metacritic component
                    + (g.Metacritic ?? 0) * 0.25
                    // RAWG rating component (0-5 → 0-100)
                    + (g.Rating ?? 0) * 20 * 0.15
                    // Recency boost
                    + (g.Released != null && g.Released.CompareTo(twoYearsAgoIso) >= 0
                        ? 100.0
                        : g.Released != null && g.Released.CompareTo(fiveYearsAgoIso) >= 0
                            ? 50.0
                            : 0.0) * 0.15
                    // Weekly rotation nudge
                    + ((g.Id + weekSeed) % ROTATION_MODULUS) * 0.05);
        }

        // ------------------------------------------------------------------ //
        //  Helpers                                                             //
        // ------------------------------------------------------------------ //

        /// <summary>
        /// Numeric RAWG ID ise slug eşlemesi yap; slug ise doğrudan kullan.
        /// Bilinmeyen numeric ID → boş string döner (filtre uygulanmaz).
        /// </summary>
        private static string NormalizeToSlug(
            string value,
            IReadOnlyDictionary<string, string> idToSlug)
        {
            if (int.TryParse(value, out _))
                return idToSlug.TryGetValue(value, out var mapped) ? mapped : string.Empty;
            return value;
        }

        private async Task<HashSet<int>> GetWishlistSetAsync(int? userId)
        {
            if (!userId.HasValue) return new HashSet<int>();

            var rawgIds = await _context.UserLists
                .Where(l => l.UserId == userId && l.Type == UserListType.Wishlist)
                .SelectMany(l => l.UserListGames)
                .Select(ulg => ulg.Game.RawgId)
                .ToListAsync();

            return new HashSet<int>(rawgIds);
        }

        private static List<PlatformDto> DeserializePlatforms(string? json)
        {
            if (string.IsNullOrEmpty(json)) return new List<PlatformDto>();
            try
            {
                return System.Text.Json.JsonSerializer.Deserialize<List<PlatformDto>>(json)
                    ?? new List<PlatformDto>();
            }
            catch
            {
                return new List<PlatformDto>();
            }
        }

        private static List<GenreDto> DeserializeGenres(string? json)
        {
            if (string.IsNullOrEmpty(json)) return new List<GenreDto>();
            try
            {
                return System.Text.Json.JsonSerializer.Deserialize<List<GenreDto>>(json)
                    ?? new List<GenreDto>();
            }
            catch
            {
                return new List<GenreDto>();
            }
        }
    }
}
