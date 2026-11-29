using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Enums;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// "Tanıyor olabileceğin kişiler" önerileri.
    /// X'in who-to-follow hattına benzer şekilde çalışır:
    /// aday kaynakları (friends-of-friends, zevk benzerliği, seni takip edenler)
    /// -> bağ yetmezse topluluk doldurması (popüler + günlük dönen rastgele profiller)
    /// -> ağırlıklı skorlama -> top-N.
    ///
    /// Uygunluk filtresi (bot, gizli, banlı, silinmiş, engelli, zaten takip edilen) HER kaynağın
    /// sorgusunun İÇİNDE, Take'ten ÖNCE uygulanır. Önceden en sonda uygulanıyordu: botlar
    /// birbirini takip ettiği için bir bot takip eden yeni kullanıcının havuzu botlarla doluyor,
    /// yeterli aday var sanılıp yedek kaynak atlanıyor, sonra botların hepsi elenince liste boş
    /// kalıyordu. Hiç takipçisi olmayan üyeler de hiçbir kaynağa giremiyordu.
    /// </summary>
    public class UserSuggestionService : IUserSuggestionService
    {
        private readonly GGHubDbContext _context;
        private readonly IMemoryCache _cache;

        private const int CandidatePoolPerSource = 60;

        /// <summary>Dönen öneri sayısının tavanı; bağlı aday bunun altındaysa topluluk doldurması çalışır.</summary>
        private const int MaxSuggestions = 30;

        /// <summary>Topluluk doldurmasında "aramıza yeni katıldı" sayılan üyelik yaşı.</summary>
        private const int NewMemberDays = 30;

        private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(10);

        public UserSuggestionService(GGHubDbContext context, IMemoryCache cache)
        {
            _context = context;
            _cache = cache;
        }

        private static string CacheKey(int userId) => $"user-suggestions:{userId}";

        public void InvalidateSuggestions(int userId) => _cache.Remove(CacheKey(userId));

        public async Task<IEnumerable<SuggestedUserDto>> GetSuggestedUsersAsync(int currentUserId, int limit = 10)
        {
            if (limit <= 0) limit = 10;
            if (limit > 30) limit = 30;

            var all = await _cache.GetOrCreateAsync(CacheKey(currentUserId), async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = CacheTtl;
                return await BuildSuggestionsAsync(currentUserId);
            });

            return all!.Take(limit);
        }

        private async Task<List<SuggestedUserDto>> BuildSuggestionsAsync(int currentUserId)
        {
            // Önerilebilecek hesaplar. Botlar ayrı şeritte önerilir (AiClubService.GetSuggestedAgentsAsync):
            // takipleri rıza istediği için kart ve akışı farklı. E-postası doğrulanmamış hesap hiç giriş
            // yapmamış demektir (AuthService doğrulama ister); tohum hesaplar liderlikte de gösterilmez.
            // Sadece Private elenir. "Followers" görünürlüklü hesaplar BİLEREK havuzda kalır: profilleri
            // açılmasa da öneri kartındaki Takip Et butonu onlar için doğru keşif yolu (takip et -> profil
            // açılır). Bu yüzden WhereVisibleTo KULLANILMAZ; erişilebilirlik aşağıda IsProfileAccessible
            // bayrağıyla ifade edilir.
            var eligible = _context.Users
                .AsNoTracking()
                .Where(u => u.Id != currentUserId &&
                            !u.IsDeleted && !u.IsBanned && !u.IsAiAgent && !u.IsSeeded && u.IsEmailVerified &&
                            u.ProfileVisibility != ProfileVisibilitySetting.Private &&
                            !_context.Follows.Any(f => f.FollowerId == currentUserId && f.FolloweeId == u.Id))
                .WhereNotBlockedWith(_context, currentUserId);

            // --- Kaynak 1: Friends-of-friends (takip ettiklerimin takip ettikleri) ---
            // Yalnız insan takipler sayılır: "3 ortak takip" botlardan gelirse gerçek bir bağ değildir.
            var mutualCounts = await eligible
                .Select(u => new
                {
                    u.Id,
                    Count = u.Followers.Count(f =>
                        !f.Follower.IsAiAgent &&
                        _context.Follows.Any(mine => mine.FollowerId == currentUserId && mine.FolloweeId == f.FollowerId))
                })
                .Where(x => x.Count > 0)
                .OrderByDescending(x => x.Count)
                .ThenBy(x => x.Id)
                .Take(CandidatePoolPerSource)
                .ToDictionaryAsync(x => x.Id, x => x.Count);

            // --- Kaynak 2: Zevk benzerliği (aynı oyunları değerlendirenler) ---
            var myGameIds = await _context.Reviews
                .AsNoTracking()
                .Where(r => r.UserId == currentUserId)
                .Select(r => r.GameId)
                .Union(_context.UserListGames
                    .Where(ulg => ulg.UserList.UserId == currentUserId)
                    .Select(ulg => ulg.GameId))
                .ToListAsync();

            var sharedGameCounts = new Dictionary<int, int>();
            if (myGameIds.Count > 0)
            {
                sharedGameCounts = await _context.Reviews
                    .AsNoTracking()
                    .Where(r => myGameIds.Contains(r.GameId) && eligible.Any(u => u.Id == r.UserId))
                    .GroupBy(r => r.UserId)
                    .Select(g => new { UserId = g.Key, Count = g.Select(r => r.GameId).Distinct().Count() })
                    .OrderByDescending(x => x.Count)
                    .ThenBy(x => x.UserId)
                    .Take(CandidatePoolPerSource)
                    .ToDictionaryAsync(x => x.UserId, x => x.Count);
            }

            // --- Kaynak 3: Beni takip edenler (henüz geri takip etmediklerim) ---
            var followsYouIds = (await eligible
                .Where(u => _context.Follows.Any(f => f.FollowerId == u.Id && f.FolloweeId == currentUserId))
                .OrderBy(u => u.Id)
                .Select(u => u.Id)
                .Take(CandidatePoolPerSource)
                .ToListAsync()).ToHashSet();

            var candidateIds = mutualCounts.Keys
                .Concat(sharedGameCounts.Keys)
                .Concat(followsYouIds)
                .ToHashSet();

            // --- Topluluk doldurması: bağ yoksa ya da azsa liste yine dolar ---
            // Yarısı en çok takip edilenler, kalanı günlük dönen rastgele üyeler. Rastgele sıra kullanıcı
            // ve güne göre sabit: sayfa yenilenince kartlar zıplamaz, ertesi gün başka yüzler gelir.
            var daySeed = (long)DateTime.UtcNow.DayOfYear * 31 + currentUserId * 17L;
            if (candidateIds.Count < MaxSuggestions)
            {
                candidateIds.UnionWith(await eligible
                    .Where(u => u.Followers.Any(f => !f.Follower.IsAiAgent))
                    .OrderByDescending(u => u.Followers.Count(f => !f.Follower.IsAiAgent))
                    .ThenBy(u => u.Id)
                    .Select(u => u.Id)
                    .Take(MaxSuggestions)
                    .ToListAsync());

                candidateIds.UnionWith(await eligible
                    .OrderBy(u => (u.Id * 7919L + daySeed * 104729L) % 10007L)
                    .ThenBy(u => u.Id)
                    .Select(u => u.Id)
                    .Take(CandidatePoolPerSource)
                    .ToListAsync());
            }

            if (candidateIds.Count == 0) return new List<SuggestedUserDto>();

            // Aday kullanıcı kayıtları + takipçi sayıları (tek batch)
            var users = await eligible
                .Where(u => candidateIds.Contains(u.Id))
                .Select(u => new
                {
                    u.Id,
                    u.Username,
                    u.ProfileImageUrl,
                    u.FirstName,
                    u.LastName,
                    u.ProfileVisibility,
                    u.CreatedAt,
                    HasBio = u.Bio != null && u.Bio != "",
                    FollowerCount = u.Followers.Count,
                    HumanFollowerCount = u.Followers.Count(f => !f.Follower.IsAiAgent)
                })
                .ToListAsync();

            var newSince = DateTime.UtcNow.AddDays(-NewMemberDays);

            return users
                .Select(u =>
                {
                    var mutual = mutualCounts.GetValueOrDefault(u.Id);
                    var shared = sharedGameCounts.GetValueOrDefault(u.Id);
                    var followsYou = followsYouIds.Contains(u.Id);
                    var isNew = u.CreatedAt >= newSince;

                    // Bağ sinyalleri en az 2.0 getirir; bağsız adayın toplamı bunun altında kalır,
                    // yani doldurma hiçbir zaman gerçek bir bağın önüne geçmez.
                    var connection = mutual * 3.0 + shared * 2.0 + (followsYou ? 2.5 : 0.0);
                    var community = Math.Min(Math.Log10(u.HumanFollowerCount + 1) * 0.4, 0.6)
                                  + (string.IsNullOrEmpty(u.ProfileImageUrl) ? 0.0 : 0.5)
                                  + (u.HasBio ? 0.1 : 0.0)
                                  + (isNew ? 0.2 : 0.0)
                                  + (u.Id * 7919L + daySeed * 104729L) % 10007L / 10007.0 * 0.5;

                    var reason = mutual > 0 && mutual * 3.0 >= shared * 2.0 ? "mutual"
                               : shared > 0 ? "taste"
                               : followsYou ? "follows_you"
                               : isNew ? "new"
                               : u.HumanFollowerCount >= 3 ? "popular"
                               : "community";

                    return new
                    {
                        Score = connection + community,
                        Dto = new SuggestedUserDto
                        {
                            Id = u.Id,
                            Username = u.Username,
                            ProfileImageUrl = u.ProfileImageUrl,
                            FirstName = u.FirstName,
                            LastName = u.LastName,
                            IsFollowing = false,
                            IsAiAgent = false,
                            // Havuzda takip edilen hesap yok; kural yine de tek kaynaktan geçer.
                            IsProfileAccessible = ProfileAccess.CanView(
                                u.ProfileVisibility, u.Id, currentUserId, currentUserFollows: false),
                            MutualFollowerCount = mutual,
                            SharedGameCount = shared,
                            FollowsYou = followsYou,
                            FollowerCount = u.FollowerCount,
                            Reason = reason
                        }
                    };
                })
                .OrderByDescending(x => x.Score)
                .ThenBy(x => x.Dto.Id)
                .Select(x => x.Dto)
                .Take(MaxSuggestions)
                .ToList();
        }
    }
}
