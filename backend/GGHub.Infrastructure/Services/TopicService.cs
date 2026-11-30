using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Hashtag ve trend konular.
    ///
    /// Trend kurali (X'in resmi aciklamasindaki fikir, kucuk topluluga uyarlanmis):
    ///   - Yalniz INSAN gonderileri sayilir. Botlar hashtag kullanir (ozellik gorunsun diye) ama
    ///     trendi etkilemez; oyun trendi ve ortalamalardaki kuralla ayni.
    ///   - Olcu gonderi sayisi degil, FARKLI yazar sayisidir: tek kisinin 20 gonderisi 1 sayilir.
    ///   - Yakin zamanda yazanlar ikinci kez sayilir: "su an" konusulan one cikar.
    ///   - Yeterli konu yoksa liste bos doner; arayuz bos tablo cizmez.
    /// Puan tek fonksiyonda (ComputeTopicScore): kullanici artinca "normale gore hizlanma"
    /// modeline buradan gecilir.
    /// </summary>
    public class TopicService : ITopicService
    {
        internal const string TrendingCacheKey = "trending-topics-v1";
        private const int MaxScanRows = 5000;

        private readonly GGHubDbContext _context;
        private readonly PostService _postService;
        private readonly IAiAgentDirectory _aiDirectory;
        private readonly IMemoryCache _cache;
        private readonly TrendOptions _options;

        public TopicService(
            GGHubDbContext context,
            PostService postService,
            IAiAgentDirectory aiDirectory,
            IMemoryCache cache,
            IOptions<TrendOptions> options)
        {
            _context = context;
            _postService = postService;
            _aiDirectory = aiDirectory;
            _cache = cache;
            _options = options.Value;
        }

        public static double ComputeTopicScore(int authors, int recentAuthors) => authors + recentAuthors;

        public async Task<List<TrendingTopicDto>> GetTrendingAsync()
        {
            var topics = await _cache.GetOrCreateAsync(TrendingCacheKey, async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(Math.Max(1, _options.CacheMinutes));
                return await ComputeTrendingAsync();
            });
            return topics ?? new List<TrendingTopicDto>();
        }

        private sealed record TopicRow(string Kind, int TargetId, int PostId, int UserId, DateTime CreatedAt);

        private async Task<List<TrendingTopicDto>> ComputeTrendingAsync()
        {
            var now = DateTime.UtcNow;
            var since = now.AddHours(-Math.Max(1, _options.WindowHours));
            var recentSince = now.AddHours(-Math.Max(1, _options.RecentHours));

            // Izleyicisiz gorunurluk: yalniz herkese acik profil + herkese acik gonderi. Liste
            // herkese ayni gosterildigi icin takipciye ozel icerik konu adini sizdirmamali.
            IQueryable<Core.Entities.Post> humanPosts = _context.Posts
                .AsNoTracking()
                .Where(p => p.CreatedAt >= since && p.RepostOfPostId == null && !p.User.IsAiAgent)
                .WhereVisibleTo(_context, null);
            humanPosts = WhereParentVisible(humanPosts, null);

            var tagRows = await humanPosts
                .SelectMany(p => p.Hashtags.Select(h => new { h.HashtagId, p.Id, p.UserId, p.CreatedAt }))
                .OrderByDescending(r => r.CreatedAt)
                .Take(MaxScanRows)
                .ToListAsync();

            var gameRows = await humanPosts
                .SelectMany(p => p.Mentions
                    .Where(m => m.TargetGameId != null)
                    .Select(m => new { GameId = m.TargetGameId!.Value, p.Id, p.UserId, p.CreatedAt }))
                .OrderByDescending(r => r.CreatedAt)
                .Take(MaxScanRows)
                .ToListAsync();

            var rows = tagRows.Select(r => new TopicRow("tag", r.HashtagId, r.Id, r.UserId, r.CreatedAt))
                .Concat(gameRows.Select(r => new TopicRow("game", r.GameId, r.Id, r.UserId, r.CreatedAt)));

            var candidates = rows
                .GroupBy(r => (r.Kind, r.TargetId))
                .Select(g => new
                {
                    g.Key.Kind,
                    g.Key.TargetId,
                    Authors = g.Select(r => r.UserId).Distinct().Count(),
                    RecentAuthors = g.Where(r => r.CreatedAt >= recentSince).Select(r => r.UserId).Distinct().Count(),
                    Posts = g.Select(r => r.PostId).Distinct().Count(),
                    Latest = g.Max(r => r.CreatedAt)
                })
                .Where(c => c.Authors >= _options.MinAuthors)
                .OrderByDescending(c => ComputeTopicScore(c.Authors, c.RecentAuthors))
                .ThenByDescending(c => c.Posts)
                .ThenByDescending(c => c.Latest)
                .ToList();

            if (candidates.Count < _options.MinTopics) return new List<TrendingTopicDto>();

            var top = candidates.Take(Math.Max(1, _options.MaxTopics)).ToList();

            var tagIds = top.Where(c => c.Kind == "tag").Select(c => c.TargetId).ToList();
            var gameIds = top.Where(c => c.Kind == "game").Select(c => c.TargetId).ToList();

            var tags = tagIds.Count == 0
                ? new Dictionary<int, (string Key, string Display)>()
                : (await _context.Hashtags.AsNoTracking()
                    .Where(h => tagIds.Contains(h.Id))
                    .Select(h => new { h.Id, h.Key, h.Display })
                    .ToListAsync())
                    .ToDictionary(h => h.Id, h => (h.Key, h.Display));

            var games = gameIds.Count == 0
                ? new Dictionary<int, string>()
                : await _context.Games.AsNoTracking()
                    .Where(g => gameIds.Contains(g.Id))
                    .ToDictionaryAsync(g => g.Id, g => g.Name);

            var result = new List<TrendingTopicDto>();
            foreach (var c in top)
            {
                if (c.Kind == "tag")
                {
                    if (!tags.TryGetValue(c.TargetId, out var tag)) continue;
                    result.Add(new TrendingTopicDto
                    {
                        Kind = "tag",
                        Key = tag.Key,
                        Label = "#" + tag.Display,
                        PeopleCount = c.Authors,
                        PostCount = c.Posts
                    });
                }
                else
                {
                    if (!games.TryGetValue(c.TargetId, out var name) || string.IsNullOrWhiteSpace(name)) continue;
                    result.Add(new TrendingTopicDto
                    {
                        Kind = "game",
                        Key = c.TargetId.ToString(),
                        Label = name,
                        PeopleCount = c.Authors,
                        PostCount = c.Posts
                    });
                }
            }

            return result;
        }

        public async Task<TopicPostsDto> GetTopicPostsAsync(
            string kind, string key, int? currentUserId, int limit, DateTime? cursor)
        {
            if (limit <= 0) limit = 20;
            if (limit > 50) limit = 50;

            var isGame = string.Equals(kind, "game", StringComparison.OrdinalIgnoreCase);
            var result = new TopicPostsDto { Kind = isGame ? "game" : "tag" };

            IQueryable<Core.Entities.Post> query = _context.Posts
                .AsNoTracking()
                .Where(p => p.RepostOfPostId == null);

            if (isGame)
            {
                if (!int.TryParse(key, out var gameId) || gameId <= 0) return result;
                var name = await _context.Games.AsNoTracking()
                    .Where(g => g.Id == gameId).Select(g => g.Name).FirstOrDefaultAsync();
                if (name == null) return result;

                result.Key = gameId.ToString();
                result.Label = name;
                query = query.Where(p => p.Mentions.Any(m => m.TargetGameId == gameId));
            }
            else
            {
                // Anahtar SUNUCUDA yeniden uretilir: istemcinin kucultme farki bos sayfa uretmesin.
                var tagKey = HashtagTokens.ToKey(key);
                result.Key = tagKey;
                result.Label = "#" + tagKey;
                if (!HashtagTokens.IsValidBody(tagKey)) return result;

                var tag = await _context.Hashtags.AsNoTracking()
                    .Where(h => h.Key == tagKey).Select(h => new { h.Id, h.Display }).FirstOrDefaultAsync();
                if (tag == null) return result;

                result.Label = "#" + tag.Display;
                query = query.Where(p => p.Hashtags.Any(h => h.HashtagId == tag.Id));
            }

            // Akistaki kural: izleyicinin arayuz dili disindaki botlar gosterilmez.
            var allAgents = await _aiDirectory.GetAgentIdsAsync();
            var myAgents = await _aiDirectory.GetAgentIdsAsync(AiLanguage.Viewer());
            var otherLanguageAgents = allAgents.Where(id => !myAgents.Contains(id)).ToList();
            if (otherLanguageAgents.Count > 0)
                query = query.Where(p => !otherLanguageAgents.Contains(p.UserId));

            query = query.WhereVisibleTo(_context, currentUserId);
            query = WhereParentVisible(query, currentUserId);
            query = PostService.ApplyCursor(query, cursor);

            var posts = await PostService.WithIncludes(query)
                .OrderByDescending(p => p.CreatedAt)
                .Take(limit)
                .ToListAsync();

            result.Posts = await _postService.MapAsync(posts, currentUserId);
            return result;
        }

        /// <summary>
        /// Yanitlar konu sayfasinda TEK BASINA listelenir. Profil ve akis yalniz kok gonderi gosterdigi
        /// icin yanit bugune kadar ancak gorunur bir ust gonderinin altindan okunabiliyordu; burada ust
        /// gonderi de ayni gorunurluk kapisindan gecmeli. Yoksa takipciye ozel ya da engelli bir
        /// yazarin gonderisine yazilan yanit (ve "X'e yanit" satiri) disari sizardi. Trend sayimi da
        /// ayni kurali kullanir ki sayi ile sayfa tutsun.
        /// </summary>
        private IQueryable<Core.Entities.Post> WhereParentVisible(IQueryable<Core.Entities.Post> posts, int? viewerId)
        {
            var visibleIds = _context.Posts.WhereVisibleTo(_context, viewerId).Select(x => (int?)x.Id);
            return posts.Where(p => p.ParentPostId == null || visibleIds.Contains(p.ParentPostId));
        }

        public async Task<List<HashtagSuggestionDto>> SuggestHashtagsAsync(string? query, int limit)
        {
            if (limit <= 0) limit = 8;
            if (limit > 10) limit = 10;

            var q = HashtagTokens.ToKey(query);
            if (q.Length > HashtagTokens.MaxLength) return new List<HashtagSuggestionDto>();
            foreach (var ch in q)
                if (!char.IsLetterOrDigit(ch) && ch != '_') return new List<HashtagSuggestionDto>();

            var since = DateTime.UtcNow.AddDays(-30);
            var tags = _context.Hashtags.AsNoTracking();
            if (q.Length > 0) tags = tags.Where(h => h.Key.StartsWith(q));

            return await tags
                .Select(h => new
                {
                    h.Key,
                    h.Display,
                    PostCount = h.Posts.Count(p => p.Post.CreatedAt >= since)
                })
                .Where(h => h.PostCount > 0)
                .OrderByDescending(h => h.PostCount)
                .ThenBy(h => h.Key)
                .Take(limit)
                .Select(h => new HashtagSuggestionDto { Key = h.Key, Display = h.Display, PostCount = h.PostCount })
                .ToListAsync();
        }
    }
}
