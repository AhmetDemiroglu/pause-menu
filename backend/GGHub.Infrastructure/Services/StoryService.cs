using System.Globalization;
using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Ana sayfa hikayeleri (faz 1: yalniz admin paylasir).
    ///
    /// - Geri sayim hedefi okurken cozulur (StoryRelease), hikayeye kopyalanmaz.
    /// - Yayindaki satirlar 60 sn bellekte tutulur; AKTIFLIK SUZGECI ONBELLEKTEN SONRA uygulanir,
    ///   yoksa biten bir geri sayim onbellek suresince ekranda kalirdi.
    /// - Daireleri sunucu kurar: geri sayimlar oyun basina bir daire, serbest paylasimlar tek
    ///   "official" dairesi. Faz 2'de kullanici daireleri ayni listeye eklenir.
    /// </summary>
    public class StoryService : IStoryService
    {
        internal const string FeedCacheKey = "stories-feed-v1";
        internal const string SettingsCacheKey = "story-settings";

        private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(60);
        private static readonly string[] Styles = { "glass", "neon", "minimal" };
        private static readonly string[] Accents = { "pink", "orange", "purple", "white" };

        private const int MinDuration = 5;
        private const int MaxDuration = 30;
        private const int MaxKeepHours = 168;
        private const int DefaultLifetimeHours = 48;
        private const int MaxLifetimeHours = 24 * 30;
        private const int MaxScheduleDays = 90;
        private const int MaxLayersLength = 200_000;
        private const int MaxViewBatch = 50;
        private const string SiteHost = "pausemenu.app";

        private readonly GGHubDbContext _context;
        private readonly IMemoryCache _cache;
        private readonly IPhotoService _photos;

        public StoryService(GGHubDbContext context, IMemoryCache cache, IPhotoService photos)
        {
            _context = context;
            _cache = cache;
            _photos = photos;
        }

        /// <summary>Hikaye + okurken gereken oyun alanlari. Onbellekte izlenmeyen (detached) kopya durur.</summary>
        private sealed record StoryRow(Story Story, StoryGameDto? Game);

        // ------------------------------------------------------------------ izleyici

        public async Task<StoryFeedDto> GetFeedAsync(int? viewerId, bool viewerIsAdmin, string? language, CancellationToken ct = default)
        {
            var now = DateTime.UtcNow;
            var feed = new StoryFeedDto { ServerTime = now };

            var active = await ActiveRowsAsync(viewerIsAdmin, language, now, ct);
            if (active.Count == 0) return feed;

            var free = active.Where(r => r.Story.Kind == StoryKind.Free)
                .OrderBy(r => r.Story.PublishedAt)
                .ToList();
            if (free.Count > 0)
            {
                feed.Rings.Add(new StoryRingDto
                {
                    Id = "official",
                    Kind = "official",
                    Title = "Pause Menu",
                    Items = free.Select(r => ToItem(r, now)).ToList(),
                });
            }

            var games = active
                .Where(r => r.Story.Kind == StoryKind.Countdown && r.Game != null)
                .GroupBy(r => r.Game!.Id)
                .Select(g =>
                {
                    var rows = g.OrderBy(r => r.Story.PublishedAt).ToList();
                    var newest = rows[^1];
                    var items = rows.Select(r => ToItem(r, now)).ToList();
                    // Rozet yalniz gorunen canli sayaclardan: gizli ya da kesin olmayan tarih "23 gun" yazdirmaz.
                    var target = items.Where(i => i.Countdown != null).Select(i => (DateTime?)i.Countdown!.TargetUtc).Min();
                    return new StoryRingDto
                    {
                        Id = $"game-{g.Key}",
                        Kind = "game",
                        Title = newest.Game!.Name,
                        ImageUrl = rows.Select(r => r.Story.RingImageUrl).LastOrDefault(u => !string.IsNullOrEmpty(u))
                            ?? newest.Game.BackgroundImage
                            ?? newest.Game.CoverImage
                            ?? newest.Story.MediaUrl,
                        TargetUtc = target,
                        ReleaseYear = target == null ? items.Select(i => i.CountdownPending?.Year).Where(y => y != null).Min() : null,
                        Items = items,
                    };
                })
                .ToList();
            feed.Rings.AddRange(games);

            // Daire sirasi: yayinlanma sirasi (ilk yayinlanan once), dairenin en eski hikayesine gore.
            // Izlenmeyenleri one almak istemcinin isidir, o da izleyici kapaninca yapilir.
            feed.Rings = feed.Rings
                .OrderBy(r => r.Items.Min(i => i.PublishedAt))
                .ThenBy(r => r.Id, StringComparer.Ordinal)
                .ToList();

            if (viewerId is { } userId)
            {
                var published = active.ToDictionary(r => r.Story.Id, r => r.Story.PublishedAt!.Value);
                var ids = published.Keys.ToList();
                var views = await _context.StoryViews.AsNoTracking()
                    .Where(v => v.UserId == userId && ids.Contains(v.StoryId))
                    .Select(v => new { v.StoryId, v.LastViewedAt })
                    .ToListAsync(ct);
                feed.SeenIds = views.Where(v => v.LastViewedAt >= published[v.StoryId]).Select(v => v.StoryId).ToList();
            }

            return feed;
        }

        public async Task RecordViewsAsync(int viewerId, bool viewerIsAdmin, IReadOnlyCollection<int> storyIds, CancellationToken ct = default)
        {
            if (storyIds.Count == 0) return;

            var now = DateTime.UtcNow;
            // Dil suzgeci yok: izleyici dil degistirmis olabilir, izledigi hikaye yine sayilir.
            var active = await ActiveRowsAsync(viewerIsAdmin, language: null, now, ct, anyLanguage: true);
            var allowed = active.Select(r => r.Story.Id).ToHashSet();

            foreach (var id in storyIds.Distinct().Where(allowed.Contains).Take(MaxViewBatch))
            {
                // ON CONFLICT: ayni hikaye iki sekmeden ayni anda izlenirse ikinci satir dusmez, zaman guncellenir.
                await _context.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO "StoryViews" ("StoryId", "UserId", "FirstViewedAt", "LastViewedAt")
                    VALUES ({id}, {viewerId}, {now}, {now})
                    ON CONFLICT ("StoryId", "UserId") DO UPDATE SET "LastViewedAt" = EXCLUDED."LastViewedAt"
                    """, ct);
            }
        }

        private async Task<List<StoryRow>> ActiveRowsAsync(bool viewerIsAdmin, string? language, DateTime now, CancellationToken ct, bool anyLanguage = false)
        {
            var settings = await SettingsAsync(ct);
            if (settings.Visibility == StoryVisibility.Off) return new List<StoryRow>();
            if (settings.Visibility == StoryVisibility.AdminsOnly && !viewerIsAdmin) return new List<StoryRow>();

            var lang = NormalizeViewerLanguage(language);
            var rows = await PublishedRowsAsync(ct);
            return rows
                .Where(r => StoryRelease.IsActive(r.Story, r.Game?.Released, now))
                .Where(r => anyLanguage || r.Story.Language == null || r.Story.Language == lang)
                .ToList();
        }

        private async Task<List<StoryRow>> PublishedRowsAsync(CancellationToken ct)
        {
            if (_cache.TryGetValue(FeedCacheKey, out List<StoryRow>? cached) && cached is not null) return cached;

            var rows = await _context.Stories.AsNoTracking()
                .Where(s => s.Status == StoryStatus.Published && s.IsOfficial && s.MediaUrl != null)
                .Select(s => new StoryRow(s, s.Game == null ? null : new StoryGameDto
                {
                    Id = s.Game.Id,
                    Slug = s.Game.Slug,
                    Name = s.Game.Name,
                    Released = s.Game.Released,
                    BackgroundImage = s.Game.BackgroundImage,
                    CoverImage = s.Game.CoverImage,
                }))
                .ToListAsync(ct);

            _cache.Set(FeedCacheKey, rows, CacheTtl);
            return rows;
        }

        private static StoryItemDto ToItem(StoryRow row, DateTime now)
        {
            var story = row.Story;
            var item = new StoryItemDto
            {
                Id = story.Id,
                Kind = KindName(story.Kind),
                MediaType = story.MediaType == StoryMediaType.Video ? "video" : "image",
                MediaUrl = story.MediaUrl ?? string.Empty,
                DurationSeconds = story.DurationSeconds,
                PublishedAt = story.PublishedAt ?? now,
                Link = BuildLink(story, row.Game),
            };

            if (story.Kind != StoryKind.Countdown || story.CountdownHidden) return item;

            var released = row.Game?.Released;
            if (StoryRelease.TargetUtc(story, released, now) is { } target)
            {
                item.Countdown = Layout(new StoryCountdownDto { TargetUtc = target }, story, row.Game);
            }
            else
            {
                // Hedefsiz Countdown GONDERILMEZ: mobil 2.5.0 hedefi cozemeyince "CIKTI" yazar.
                item.CountdownPending = Layout(new StoryPendingCountdownDto
                {
                    Year = StoryRelease.TentativeYear(released, story.UnconfirmedRelease, now),
                }, story, row.Game);
            }

            return item;
        }

        private static T Layout<T>(T dto, Story story, StoryGameDto? game) where T : StoryCountdownLayoutDto
        {
            dto.X = story.CountdownX;
            dto.Y = story.CountdownY;
            dto.Scale = story.CountdownScale;
            dto.Rotation = story.CountdownRotation;
            dto.Style = story.CountdownStyle;
            dto.Accent = story.CountdownAccent;
            dto.ShowLabel = story.CountdownShowLabel;
            dto.GameName = game?.Name;
            return dto;
        }

        private static StoryLinkDto? BuildLink(Story story, StoryGameDto? game)
        {
            if (story.Kind == StoryKind.Countdown && story.LinkToGame && !string.IsNullOrEmpty(game?.Slug))
            {
                return new StoryLinkDto { Kind = "game", Url = $"/games/{game.Slug}", Label = story.LinkLabel };
            }

            if (string.IsNullOrEmpty(story.LinkUrl)) return null;

            return new StoryLinkDto
            {
                Kind = story.LinkUrl.StartsWith('/') ? "internal" : "external",
                Url = story.LinkUrl,
                Label = story.LinkLabel,
            };
        }

        private static string NormalizeViewerLanguage(string? language) =>
            language != null && language.TrimStart().StartsWith("tr", StringComparison.OrdinalIgnoreCase) ? "tr" : "en";

        private static string KindName(StoryKind kind) => kind == StoryKind.Countdown ? "countdown" : "free";

        // ------------------------------------------------------------------ admin: okuma

        public async Task<StoryAdminListDto> ListAsync(string? state, int page, int pageSize, CancellationToken ct = default)
        {
            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 1, 60);
            var now = DateTime.UtcNow;

            // Durum (yayinda / arsiv) oyunun guncel tarihine bagli, SQL'de hesaplanamiyor. Faz 1'de
            // hikaye sayisi kucuk (yalniz admin paylasir); katman ve gorsel haric satirlar bellekte siniflanir.
            var rows = await _context.Stories.AsNoTracking()
                .Where(s => s.IsOfficial)
                .Select(s => new StoryRow(
                    new Story
                    {
                        Id = s.Id,
                        Kind = s.Kind,
                        Status = s.Status,
                        MediaType = s.MediaType,
                        GameId = s.GameId,
                        ManualReleaseDate = s.ManualReleaseDate,
                        ReleaseTime = s.ReleaseTime,
                        KeepAfterReleaseHours = s.KeepAfterReleaseHours,
                        CountdownX = s.CountdownX,
                        CountdownY = s.CountdownY,
                        CountdownScale = s.CountdownScale,
                        CountdownRotation = s.CountdownRotation,
                        CountdownStyle = s.CountdownStyle,
                        CountdownAccent = s.CountdownAccent,
                        CountdownShowLabel = s.CountdownShowLabel,
                        CountdownHidden = s.CountdownHidden,
                        UnconfirmedRelease = s.UnconfirmedRelease,
                        MediaUrl = s.MediaUrl,
                        BackgroundUrl = s.BackgroundUrl,
                        RingImageUrl = s.RingImageUrl,
                        LinkUrl = s.LinkUrl,
                        LinkLabel = s.LinkLabel,
                        LinkToGame = s.LinkToGame,
                        DurationSeconds = s.DurationSeconds,
                        Language = s.Language,
                        PublishedAt = s.PublishedAt,
                        ExpiresAt = s.ExpiresAt,
                        CreatedAt = s.CreatedAt,
                        UpdatedAt = s.UpdatedAt,
                    },
                    s.Game == null ? null : new StoryGameDto
                    {
                        Id = s.Game.Id,
                        Slug = s.Game.Slug,
                        Name = s.Game.Name,
                        Released = s.Game.Released,
                        BackgroundImage = s.Game.BackgroundImage,
                        CoverImage = s.Game.CoverImage,
                    }))
                .ToListAsync(ct);

            var all = rows.Select(r => ToAdminDto(r, now)).ToList();
            var result = new StoryAdminListDto
            {
                LiveCount = all.Count(s => s.State == "live"),
                ScheduledCount = all.Count(s => s.State == "scheduled"),
                DraftCount = all.Count(s => s.State == "draft"),
                ArchivedCount = all.Count(s => s.State == "archived"),
            };

            var wanted = state is "live" or "scheduled" or "draft" or "archived" ? state : "live";
            var filtered = all.Where(s => s.State == wanted);
            var ordered = wanted switch
            {
                "draft" => filtered.OrderByDescending(s => s.UpdatedAt),
                "scheduled" => filtered.OrderBy(s => s.PublishedAt),
                _ => filtered.OrderByDescending(s => s.PublishedAt ?? s.CreatedAt),
            };

            var list = ordered.ToList();
            result.TotalCount = list.Count;
            result.Items = list.Skip((page - 1) * pageSize).Take(pageSize).ToList();

            var counts = await ViewCountsAsync(result.Items.Select(s => s.Id).ToList(), ct);
            foreach (var item in result.Items) item.ViewCount = counts.GetValueOrDefault(item.Id);

            return result;
        }

        public async Task<StoryAdminDto> GetAsync(int id, CancellationToken ct = default)
        {
            var story = await _context.Stories.AsNoTracking().Include(s => s.Game).FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw new KeyNotFoundException(AppText.Get("story.notFound"));

            var dto = ToAdminDto(new StoryRow(story, ToGameDto(story.Game)), DateTime.UtcNow);
            dto.LayersJson = story.LayersJson;
            dto.ViewCount = (await ViewCountsAsync(new List<int> { id }, ct)).GetValueOrDefault(id);
            return dto;
        }

        public async Task<StoryViewerListDto> GetViewersAsync(int id, int page, int pageSize, CancellationToken ct = default)
        {
            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 1, 100);

            var query = _context.StoryViews.AsNoTracking().Where(v => v.StoryId == id && v.User.Role != "Admin");
            return new StoryViewerListDto
            {
                TotalCount = await query.CountAsync(ct),
                Items = await query
                    .OrderByDescending(v => v.LastViewedAt)
                    .Skip((page - 1) * pageSize)
                    .Take(pageSize)
                    .Select(v => new StoryViewerDto
                    {
                        UserId = v.UserId,
                        Username = v.User.Username,
                        FirstName = v.User.FirstName,
                        ProfileImageUrl = v.User.ProfileImageUrl,
                        FirstViewedAt = v.FirstViewedAt,
                        LastViewedAt = v.LastViewedAt,
                    })
                    .ToListAsync(ct),
            };
        }

        /// <summary>Tekil izleyici sayisi. Admin izlemeleri sayilmaz (test izlemeleri sayiyi sisirmesin).</summary>
        private async Task<Dictionary<int, int>> ViewCountsAsync(List<int> ids, CancellationToken ct)
        {
            if (ids.Count == 0) return new Dictionary<int, int>();

            return await _context.StoryViews.AsNoTracking()
                .Where(v => ids.Contains(v.StoryId) && v.User.Role != "Admin")
                .GroupBy(v => v.StoryId)
                .Select(g => new { g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        }

        private static StoryGameDto? ToGameDto(Game? game) => game == null ? null : new StoryGameDto
        {
            Id = game.Id,
            Slug = game.Slug,
            Name = game.Name,
            Released = game.Released,
            BackgroundImage = game.BackgroundImage,
            CoverImage = game.CoverImage,
        };

        private static StoryAdminDto ToAdminDto(StoryRow row, DateTime now)
        {
            var story = row.Story;
            var released = row.Game?.Released;
            var target = StoryRelease.TargetUtc(story, released, now);

            string state;
            string? reason = null;
            if (story.Status == StoryStatus.Draft) state = "draft";
            else if (story.Status == StoryStatus.Published && story.PublishedAt > now) state = "scheduled";
            else if (StoryRelease.IsActive(story, released, now)) state = "live";
            else
            {
                state = "archived";
                reason = story.Status == StoryStatus.Unpublished ? "unpublished"
                    : story.Kind == StoryKind.Free ? "expired"
                    : target == null ? "noDate" : "released";
            }

            return new StoryAdminDto
            {
                Id = story.Id,
                Kind = KindName(story.Kind),
                State = state,
                ArchiveReason = reason,
                MediaUrl = story.MediaUrl,
                BackgroundUrl = story.BackgroundUrl,
                RingImageUrl = story.RingImageUrl,
                Game = row.Game,
                ManualReleaseDate = story.ManualReleaseDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ReleaseTime = story.ReleaseTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
                UsesSystemDate = story.Kind == StoryKind.Countdown && StoryRelease.UsesSystemDate(released, story.UnconfirmedRelease, now),
                TargetUtc = target,
                DatePending = story.Kind == StoryKind.Countdown && target == null,
                TentativeYear = story.Kind == StoryKind.Countdown ? StoryRelease.TentativeYear(released, story.UnconfirmedRelease, now) : null,
                CountdownHidden = story.CountdownHidden,
                UnconfirmedRelease = story.UnconfirmedRelease,
                KeepAfterReleaseHours = story.KeepAfterReleaseHours,
                CountdownX = story.CountdownX,
                CountdownY = story.CountdownY,
                CountdownScale = story.CountdownScale,
                CountdownRotation = story.CountdownRotation,
                CountdownStyle = story.CountdownStyle,
                CountdownAccent = story.CountdownAccent,
                CountdownShowLabel = story.CountdownShowLabel,
                LinkUrl = story.LinkUrl,
                LinkLabel = story.LinkLabel,
                LinkToGame = story.LinkToGame,
                DurationSeconds = story.DurationSeconds,
                Language = story.Language,
                PublishedAt = story.PublishedAt,
                ExpiresAt = story.ExpiresAt,
                CreatedAt = story.CreatedAt,
                UpdatedAt = story.UpdatedAt,
            };
        }

        // ------------------------------------------------------------------ admin: yazma

        public async Task<StoryAdminDto> CreateAsync(int adminId, StorySaveDto dto, CancellationToken ct = default)
        {
            var story = new Story
            {
                OwnerUserId = adminId,
                IsOfficial = true,
                Audience = StoryAudience.Public,
                Kind = ParseKind(dto.Kind),
                Status = StoryStatus.Draft,
                CreatedAt = DateTime.UtcNow,
            };

            await ApplyAsync(story, dto, ct);
            _context.Stories.Add(story);
            await _context.SaveChangesAsync(ct);
            _cache.Remove(FeedCacheKey);
            return await GetAsync(story.Id, ct);
        }

        public async Task<StoryAdminDto> UpdateAsync(int id, StorySaveDto dto, CancellationToken ct = default)
        {
            var story = await _context.Stories.FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw new KeyNotFoundException(AppText.Get("story.notFound"));
            if (ParseKind(dto.Kind) != story.Kind) throw new ArgumentException(AppText.Get("story.kindLocked"));

            var replaced = new[] { story.MediaUrl, story.BackgroundUrl, story.RingImageUrl };
            await ApplyAsync(story, dto, ct);
            await _context.SaveChangesAsync(ct);
            _cache.Remove(FeedCacheKey);

            // Yeni adres kaydedildikten SONRA eskisi silinir: kayit hatasinda hikaye gorselsiz kalmasin.
            var kept = new[] { story.MediaUrl, story.BackgroundUrl, story.RingImageUrl };
            foreach (var url in replaced.Where(u => !string.IsNullOrEmpty(u) && !kept.Contains(u)))
            {
                await _photos.DeleteStoryImageAsync(url);
            }

            return await GetAsync(id, ct);
        }

        public async Task<StoryAdminDto> PublishAsync(int id, StoryPublishDto dto, CancellationToken ct = default)
        {
            var story = await _context.Stories.Include(s => s.Game).FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw new KeyNotFoundException(AppText.Get("story.notFound"));
            if (string.IsNullOrEmpty(story.MediaUrl)) throw new ArgumentException(AppText.Get("story.mediaRequired"));

            var now = DateTime.UtcNow;
            var publishAt = dto.PublishAt is { } wanted ? ToUtc(wanted) : now;
            if (publishAt < now) publishAt = now;
            if (publishAt > now.AddDays(MaxScheduleDays)) throw new ArgumentException(AppText.Get("story.publishTooFar"));

            if (story.Kind == StoryKind.Countdown)
            {
                // Kesin tarih yoksa da yayinlanir: hikaye "tarih bekleniyor" haliyle durur.
                if (StoryRelease.TargetUtc(story, story.Game?.Released, now) is { } target
                    && target.AddHours(story.KeepAfterReleaseHours) <= publishAt)
                    throw new ArgumentException(AppText.Get("story.alreadyReleased"));
                story.ExpiresAt = null;
            }
            else
            {
                var expiresAt = dto.ExpiresAt is { } until
                    ? ToUtc(until)
                    : publishAt.AddHours(dto.LifetimeHours ?? DefaultLifetimeHours);
                if (expiresAt <= publishAt.AddMinutes(5) || expiresAt > publishAt.AddHours(MaxLifetimeHours))
                    throw new ArgumentException(AppText.Get("story.invalidLifetime"));
                story.ExpiresAt = expiresAt;
            }

            story.Status = StoryStatus.Published;
            story.PublishedAt = publishAt;
            story.UpdatedAt = now;
            await _context.SaveChangesAsync(ct);
            _cache.Remove(FeedCacheKey);
            return await GetAsync(id, ct);
        }

        public async Task<StoryAdminDto> UnpublishAsync(int id, CancellationToken ct = default)
        {
            var story = await _context.Stories.FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw new KeyNotFoundException(AppText.Get("story.notFound"));

            if (story.Status == StoryStatus.Published)
            {
                story.Status = StoryStatus.Unpublished;
                story.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync(ct);
                _cache.Remove(FeedCacheKey);
            }

            return await GetAsync(id, ct);
        }

        public async Task DeleteAsync(int id, CancellationToken ct = default)
        {
            var story = await _context.Stories.FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw new KeyNotFoundException(AppText.Get("story.notFound"));

            var urls = new[] { story.MediaUrl, story.BackgroundUrl, story.RingImageUrl };
            _context.Stories.Remove(story);
            await _context.SaveChangesAsync(ct);
            _cache.Remove(FeedCacheKey);

            foreach (var url in urls.Where(u => !string.IsNullOrEmpty(u)).Distinct())
            {
                await _photos.DeleteStoryImageAsync(url);
            }
        }

        private async Task ApplyAsync(Story story, StorySaveDto dto, CancellationToken ct)
        {
            if (story.Kind == StoryKind.Countdown)
            {
                if (dto.GameId is not { } gameId) throw new ArgumentException(AppText.Get("story.gameRequired"));
                if (!await _context.Games.AnyAsync(g => g.Id == gameId, ct))
                    throw new ArgumentException(AppText.Get("story.gameNotFound"));

                story.GameId = gameId;
                story.ManualReleaseDate = ParseDate(dto.ManualReleaseDate);
                story.ReleaseTime = ParseTime(dto.ReleaseTime);
                story.KeepAfterReleaseHours = Math.Clamp(dto.KeepAfterReleaseHours, 0, MaxKeepHours);
                story.LinkToGame = dto.LinkToGame;
                story.CountdownHidden = dto.CountdownHidden;
                story.UnconfirmedRelease = ParseDate(dto.UnconfirmedRelease)?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            }
            else
            {
                story.GameId = null;
                story.ManualReleaseDate = null;
                story.ReleaseTime = null;
                story.KeepAfterReleaseHours = 0;
                story.LinkToGame = false;
                story.CountdownHidden = false;
                story.UnconfirmedRelease = null;
            }

            if (dto.DurationSeconds < MinDuration || dto.DurationSeconds > MaxDuration)
            {
                throw new ArgumentException(AppText.Get("story.invalidDuration", new Dictionary<string, object?>
                {
                    ["min"] = MinDuration,
                    ["max"] = MaxDuration,
                }));
            }

            story.DurationSeconds = dto.DurationSeconds;
            story.MediaUrl = OwnImage(dto.MediaUrl);
            story.BackgroundUrl = OwnImage(dto.BackgroundUrl);
            story.RingImageUrl = OwnImage(dto.RingImageUrl);

            if (dto.LayersJson is { Length: > MaxLayersLength }) throw new ArgumentException(AppText.Get("story.layersTooLarge"));
            story.LayersJson = string.IsNullOrWhiteSpace(dto.LayersJson) ? null : dto.LayersJson;

            story.CountdownX = Clamp(dto.CountdownX, 0, 1, 0.5);
            story.CountdownY = Clamp(dto.CountdownY, 0, 1, 0.62);
            story.CountdownScale = Clamp(dto.CountdownScale, 0.3, 3, 1);
            story.CountdownRotation = Clamp(dto.CountdownRotation, -180, 180, 0);
            story.CountdownStyle = Styles.Contains(dto.CountdownStyle) ? dto.CountdownStyle : Styles[0];
            story.CountdownAccent = Accents.Contains(dto.CountdownAccent) ? dto.CountdownAccent : Accents[0];
            story.CountdownShowLabel = dto.CountdownShowLabel;

            story.LinkUrl = NormalizeLink(dto.LinkUrl);
            var label = dto.LinkLabel?.Trim();
            if (label is { Length: > 40 }) throw new ArgumentException(AppText.Get("story.linkLabelTooLong"));
            story.LinkLabel = string.IsNullOrEmpty(label) ? null : label;

            story.Language = NormalizeLanguage(dto.Language);
            story.UpdatedAt = DateTime.UtcNow;
        }

        private string? OwnImage(string? url)
        {
            if (string.IsNullOrWhiteSpace(url)) return null;
            if (!_photos.IsStoryImageUrl(url)) throw new ArgumentException(AppText.Get("story.invalidMedia"));
            return url;
        }

        private static StoryKind ParseKind(string? kind) => kind switch
        {
            "countdown" => StoryKind.Countdown,
            "free" => StoryKind.Free,
            _ => throw new ArgumentException(AppText.Get("story.invalidKind")),
        };

        private static DateOnly? ParseDate(string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return null;
            return DateOnly.TryParseExact(value.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
                ? date
                : throw new ArgumentException(AppText.Get("story.invalidDate"));
        }

        private static TimeOnly? ParseTime(string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return null;
            return TimeOnly.TryParseExact(value.Trim(), "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time)
                ? time
                : throw new ArgumentException(AppText.Get("story.invalidTime"));
        }

        private static string? NormalizeLanguage(string? value)
        {
            var v = value?.Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(v) || v == "all") return null;
            if (v == "tr") return "tr";
            if (v is "en" or "en-us") return "en";
            throw new ArgumentException(AppText.Get("story.invalidLanguage"));
        }

        /// <summary>
        /// Baglanti: uygulama ici yol ("/news/x") ya da https adresi. Kendi alan adimiz yola cevrilir,
        /// boylece mobilde tarayici acmak yerine uygulama icinde gezilir.
        /// </summary>
        public static string? NormalizeLink(string? value)
        {
            var v = value?.Trim();
            if (string.IsNullOrEmpty(v)) return null;
            if (v.Length > 500) throw new ArgumentException(AppText.Get("story.invalidLink"));

            if (v.StartsWith('/'))
            {
                if (v.StartsWith("//") || v.Contains('\\')) throw new ArgumentException(AppText.Get("story.invalidLink"));
                return v;
            }

            if (!Uri.TryCreate(v, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
                throw new ArgumentException(AppText.Get("story.invalidLink"));

            if (uri.Host.Equals(SiteHost, StringComparison.OrdinalIgnoreCase) || uri.Host.Equals($"www.{SiteHost}", StringComparison.OrdinalIgnoreCase))
            {
                var path = uri.PathAndQuery;
                return string.IsNullOrEmpty(path) ? "/" : path;
            }

            return uri.AbsoluteUri;
        }

        private static double Clamp(double value, double min, double max, double fallback) =>
            double.IsFinite(value) ? Math.Clamp(value, min, max) : fallback;

        private static DateTime ToUtc(DateTime value) =>
            DateTime.SpecifyKind(value.Kind == DateTimeKind.Unspecified ? value : value.ToUniversalTime(), DateTimeKind.Utc);

        // ------------------------------------------------------------------ ayarlar

        public async Task<StorySettingsDto> GetSettingsAsync(CancellationToken ct = default) =>
            new() { Visibility = VisibilityName((await SettingsAsync(ct)).Visibility) };

        public async Task<StorySettingsDto> UpdateSettingsAsync(StorySettingsDto dto, CancellationToken ct = default)
        {
            var visibility = dto.Visibility switch
            {
                "off" => StoryVisibility.Off,
                "admins" => StoryVisibility.AdminsOnly,
                "everyone" => StoryVisibility.Everyone,
                _ => throw new ArgumentException(AppText.Get("story.invalidVisibility")),
            };

            await EnsureSettingsRowAsync(ct);
            await _context.StorySettings.Where(s => s.Id == 1).ExecuteUpdateAsync(s => s
                .SetProperty(x => x.Visibility, visibility)
                .SetProperty(x => x.UpdatedAt, DateTime.UtcNow), ct);

            _cache.Remove(SettingsCacheKey);
            return await GetSettingsAsync(ct);
        }

        private static string VisibilityName(StoryVisibility visibility) => visibility switch
        {
            StoryVisibility.Off => "off",
            StoryVisibility.Everyone => "everyone",
            _ => "admins",
        };

        private async Task<StorySettings> SettingsAsync(CancellationToken ct)
        {
            if (_cache.TryGetValue(SettingsCacheKey, out StorySettings? cached) && cached is not null) return cached;

            var row = await _context.StorySettings.AsNoTracking().FirstOrDefaultAsync(s => s.Id == 1, ct);
            if (row == null)
            {
                await EnsureSettingsRowAsync(ct);
                row = await _context.StorySettings.AsNoTracking().FirstAsync(s => s.Id == 1, ct);
            }

            _cache.Set(SettingsCacheKey, row, CacheTtl);
            return row;
        }

        /// <summary>Varsayilan satir. ON CONFLICT: es zamanli ilk okumalar ikinci eklemeyi sessizce dusurur.</summary>
        private Task EnsureSettingsRowAsync(CancellationToken ct)
        {
            var visibility = (int)new StorySettings().Visibility;
            return _context.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "StorySettings" ("Id", "Visibility", "UpdatedAt")
                VALUES (1, {visibility}, {DateTime.UtcNow})
                ON CONFLICT ("Id") DO NOTHING
                """, ct);
        }
    }
}
