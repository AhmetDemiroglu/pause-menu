using GGHub.Application.Dtos;
using GGHub.Application.Dtos.Home;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using System.Text.Json;

namespace GGHub.Infrastructure.Services
{
    public class HomeService : IHomeService
    {
        private readonly GGHubDbContext _context;
        private readonly IGameService _gameService;
        private readonly IMemoryCache _cache;
        private readonly ITopicService _topicService;
        private static readonly Random _random = new();
        private const int TopGamerCount = 10;

        public HomeService(GGHubDbContext context, IGameService gameService, IMemoryCache cache, ITopicService topicService)
        {
            _topicService = topicService;
            _context = context;
            _gameService = gameService;
            _cache = cache;
        }

        public async Task<HomeViewModel> GetHomeContentAsync(int? currentUserId, bool preferTurkish)
        {
            var viewModel = new HomeViewModel();
            var twoYearsAgo = DateTime.UtcNow.AddYears(-2).ToString("yyyy-MM-dd");

            // Hero adaylarını cache'den al (tüm listeyi her istekte DB'den çekmeyi önler)
            var heroCandidateIds = await _cache.GetOrCreateAsync("hero-candidate-ids", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(30);
                return await _context.Games
                    .AsNoTracking()
                    .Where(g => g.Released != null
                                && g.BackgroundImage != null
                                && string.Compare(g.Released, twoYearsAgo) >= 0
                                && g.Metacritic != null && g.Metacritic >= 75
                                && g.Rating != null && g.Rating >= 3.80
                                && (g.AverageRating == 0 || g.AverageRating >= 7.0))
                    .Select(g => g.Id)
                    .ToListAsync();
            });

            // Rastgele 5 ID seç (bellekte shuffle, DB'de değil)
            var selectedIds = heroCandidateIds!
                .OrderBy(_ => _random.Next())
                .Take(5)
                .ToList();

            var heroGames = await _context.Games
                .AsNoTracking()
                .Where(g => selectedIds.Contains(g.Id))
                .ToListAsync();

            viewModel.HeroGames = heroGames
                .Select(g =>
                {
                    var platforms = !string.IsNullOrEmpty(g.PlatformsJson)
                        ? JsonSerializer.Deserialize<List<PlatformDto>>(g.PlatformsJson)
                        : new List<PlatformDto>();

                    return new HomeGameDto
                    {
                        Id = g.Id,
                        RawgId = g.RawgId,
                        Name = g.Name,
                        Slug = g.Slug,
                        BackgroundImage = g.BackgroundImage,
                        ReleaseDate = g.Released,
                        MetacriticScore = g.Metacritic,
                        RawgRating = g.Rating,
                        GghubRating = g.AverageRating,
                        GghubRatingCount = g.RatingCount,
                        IgdbRating = g.IgdbRating,
                        Description = ResolveDescription(g.Description, g.DescriptionTr, preferTurkish),
                        Platforms = platforms ?? new List<PlatformDto>()
                    };
                })
                .ToList();

            // Trending oyunları da cache'le (5 dk): sık değişmez.
            // Zaman-ağırlıklı skor: son 7 gün x3, son 30 gün x2, son 90 gün x1.
            // Toplam sayı/puan tiebreaker olarak kalır ki az veri olsa da liste dolsun.
            var trendingGameIds = await _cache.GetOrCreateAsync("trending-game-ids", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5);
                var now = DateTime.UtcNow;
                var d7 = now.AddDays(-7);
                var d30 = now.AddDays(-30);
                var d90 = now.AddDays(-90);
                // Bot incelemeleri trende girmez (TrendScoreJob ve oyun ortalamalariyla ayni kural).
                return await _context.Reviews
                    .AsNoTracking()
                    .Where(r => !r.User.IsAiAgent)
                    .GroupBy(r => r.GameId)
                    .Select(g => new
                    {
                        GameId = g.Key,
                        TrendScore = g.Sum(r => r.CreatedAt >= d7 ? 3 : r.CreatedAt >= d30 ? 2 : r.CreatedAt >= d90 ? 1 : 0),
                        ReviewCount = g.Count(),
                        AvgRating = g.Average(r => r.Rating)
                    })
                    .Where(x => x.ReviewCount >= 1 && x.AvgRating >= 7.0)
                    .OrderByDescending(x => x.TrendScore)
                    .ThenByDescending(x => x.ReviewCount)
                    .ThenByDescending(x => x.AvgRating)
                    .Take(10)
                    .Select(x => x.GameId)
                    .ToListAsync();
            }) ?? new List<int>();

            var trending = await _context.Games
                .AsNoTracking()
                .Where(g => trendingGameIds.Contains(g.Id))
                .Select(g => new HomeGameDto
                {
                    Id = g.Id,
                    RawgId = g.RawgId,
                    Name = g.Name,
                    Slug = g.Slug,
                    BackgroundImage = g.CoverImage ?? g.BackgroundImage,
                    MetacriticScore = g.Metacritic,
                    RawgRating = g.Rating,
                    GghubRating = g.AverageRating,
                    GghubRatingCount = g.RatingCount,
                    IgdbRating = g.IgdbRating,
                    Description = ResolveDescription(g.Description, g.DescriptionTr, preferTurkish)
                })
                .ToListAsync();

            viewModel.TrendingLocal = trendingGameIds
                .Select(id => trending.FirstOrDefault(g => g.Id == id))
                .Where(g => g != null)
                .ToList()!;

            // Yeni cikanlar: son 30 gunun kalite kapili oyunlari. Iki frontend de
            // HomeContent.newReleases alanini bastan beri tipliyordu ama alan hic
            // doldurulmuyordu (hep [] donuyordu); Oyun Gundemi kartlari bunu kullaniyor.
            var newReleaseIds = await _cache.GetOrCreateAsync("new-release-ids", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(30);
                var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
                var monthAgo = DateTime.UtcNow.AddDays(-30).ToString("yyyy-MM-dd");
                return await _context.Games
                    .AsNoTracking()
                    .Where(g => g.Released != null
                        && string.Compare(g.Released, monthAgo) >= 0
                        && string.Compare(g.Released, today) <= 0
                        && g.BackgroundImage != null
                        && (g.Metacritic >= 60 || g.Rating >= 3.5 || g.RawgAdded >= 50
                            || g.ImportSource == "steam" || g.TrendScore > 0))
                    .OrderByDescending(g => g.Released)
                    .ThenByDescending(g => g.RawgAdded ?? 0)
                    .Take(10)
                    .Select(g => g.Id)
                    .ToListAsync();
            }) ?? new List<int>();

            var newReleases = await _context.Games
                .AsNoTracking()
                .Where(g => newReleaseIds.Contains(g.Id))
                .Select(g => new HomeGameDto
                {
                    Id = g.Id,
                    RawgId = g.RawgId,
                    Name = g.Name,
                    Slug = g.Slug,
                    BackgroundImage = g.CoverImage ?? g.BackgroundImage,
                    ReleaseDate = g.Released,
                    MetacriticScore = g.Metacritic,
                    RawgRating = g.Rating,
                    GghubRating = g.AverageRating,
                    GghubRatingCount = g.RatingCount,
                    IgdbRating = g.IgdbRating,
                    Description = ResolveDescription(g.Description, g.DescriptionTr, preferTurkish)
                })
                .ToListAsync();

            viewModel.NewReleases = newReleaseIds
                .Select(id => newReleases.FirstOrDefault(g => g.Id == id))
                .Where(g => g != null)
                .ToList()!;

            // Liderlik: GamificationService ile ayni kural (insan, aktif, tohum degil, profili acik;
            // esitlikte sabit sira). Seviye adi onbellekte degil, istek dilinde uretilir.
            var topGamers = await _cache.GetOrCreateAsync("top-gamers-v2", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(15);
                return await _context.UserStats
                    .AsNoTracking()
                    .Where(s => s.CurrentXp > 0 &&
                                !s.User.IsAiAgent && !s.User.IsDeleted && !s.User.IsBanned && !s.User.IsSeeded &&
                                s.User.ProfileVisibility == GGHub.Core.Enums.ProfileVisibilitySetting.Public)
                    .OrderByDescending(s => s.CurrentXp)
                    .ThenBy(s => s.UserId)
                    // 10 gosterilir; fazlasi, engelli kisiler elenince listenin dolu kalmasi icin.
                    .Take(TopGamerCount * 2)
                    .Select(s => new LeaderboardDto
                    {
                        UserId = s.UserId,
                        Username = s.User.Username,
                        ProfileImageUrl = s.User.ProfileImageUrl,
                        Level = s.CurrentLevel,
                        Xp = s.CurrentXp,
                    })
                    .ToListAsync();
            }) ?? new List<LeaderboardDto>();

            var leaderboardLocale = GGHub.Infrastructure.Localization.AppText.CurrentLocale();
            // Onbellek herkese ortak: engel suzgeci okunduktan sonra, izleyiciye gore uygulanir.
            var blockedIds = await _context.GetBlockedIdsAsync(currentUserId);
            viewModel.TopGamers = topGamers
                .Where(g => !blockedIds.Contains(g.UserId))
                .Take(TopGamerCount)
                .Select(g => new LeaderboardDto
                {
                    UserId = g.UserId,
                    Username = g.Username,
                    ProfileImageUrl = g.ProfileImageUrl,
                    Level = g.Level,
                    Xp = g.Xp,
                    LevelName = GGHub.Core.Gamification.GamificationCatalog.LevelName(g.Level, leaderboardLocale),
                })
                .ToList();

            viewModel.SiteStats = await GetSiteStatsAsync();

            // Trend konular: yeterli konu yoksa bos doner, istemci karti hic cizmez.
            viewModel.TrendingTopics = await _topicService.GetTrendingAsync();

            return viewModel;
        }

        /// <summary>
        /// Ana sayfa ve giris ekranindaki sayaclar. Katalog gun icinde surekli buyudugu icin onbellek
        /// kisa (60 sn): sayilar canli kalir, acik sekme sayisi ne olursa olsun veritabanina dakikada
        /// en fazla bir tur sayim gider.
        /// </summary>
        public async Task<SiteStatsDto> GetSiteStatsAsync()
        {
            var siteStats = await _cache.GetOrCreateAsync("site-stats", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
                return new SiteStatsDto
                {
                    TotalGames = await _context.Games.CountAsync(),
                    // AI botlari ve silinmis hesaplar herkese acik kullanici sayisina girmez.
                    TotalUsers = await _context.Users.CountAsync(u => !u.IsAiAgent && !u.IsDeleted),
                    TotalReviews = await _context.Reviews.CountAsync(r => !r.User.IsAiAgent),
                    TotalLists = await _context.UserLists.CountAsync()
                };
            }) ?? new SiteStatsDto();

            // Bot sayisi izleyicinin arayuz dilindeki acik botlar (AI Kulubu ve akisla ayni kume);
            // onbellekteki nesne diller arasinda paylasildigi icin kopyalanir. Sayi dil basina
            // 5 dk onbellekte: ucuz bir sorgu ama ana sayfanin her acilisinda kosuyordu ve
            // bot listesi gunde birkac kez degisir.
            var viewerLang = AiLanguage.Viewer();
            var totalAiAgents = await _cache.GetOrCreateAsync($"site-stats-ai-agents:{viewerLang}", async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5);
                return await _context.AiAgentProfiles.CountAsync(p =>
                    p.IsEnabled && p.Language == viewerLang && !p.User.IsDeleted && !p.User.IsBanned);
            });

            return new SiteStatsDto
            {
                TotalGames = siteStats.TotalGames,
                TotalUsers = siteStats.TotalUsers,
                TotalReviews = siteStats.TotalReviews,
                TotalLists = siteStats.TotalLists,
                TotalAiAgents = totalAiAgents
            };
        }

        /// <summary>
        /// Istenen dilde aciklama yoksa DIGER dile duser. Onceki hali Turkce isteyen icin
        /// DescriptionTr bossa null donuyordu; web hero'su da bu bosluklari doldurmak icin her
        /// oyun basina /games/{slug} cagiriyordu (5 slayt = 5 istek, hepsi ayni satiri okuyup
        /// yine null buluyordu). Cevirisi olmayan oyunda Ingilizce metin, bos slayttan iyidir.
        /// </summary>
        private static string? ResolveDescription(string? descriptionEn, string? descriptionTr, bool preferTurkish)
        {
            var primary = preferTurkish ? descriptionTr : descriptionEn;
            var fallback = preferTurkish ? descriptionEn : descriptionTr;

            if (!string.IsNullOrWhiteSpace(primary)) return primary;
            return !string.IsNullOrWhiteSpace(fallback) ? fallback : null;
        }
    }
}
