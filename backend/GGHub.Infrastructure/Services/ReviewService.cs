using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Services
{
    public class ReviewService : IReviewService
    {
        private readonly GGHubDbContext _context;
        private readonly IGameService _gameService;
        private readonly INotificationService _notificationService;
        private readonly IGamificationService _gamificationService;
        private readonly IUserDtoEnricher _userDtoEnricher;
        private readonly IMentionService _mentionService;
        private readonly IAiAgentEvents _aiEvents;
        private readonly IAiInteractionPolicy _aiPolicy;
        public ReviewService(GGHubDbContext context, IGameService gameService, INotificationService notificationService, IGamificationService gamificationService, IUserDtoEnricher userDtoEnricher, IMentionService mentionService, IAiAgentEvents aiEvents, IAiInteractionPolicy aiPolicy)
        {
            _aiEvents = aiEvents;
            _aiPolicy = aiPolicy;
            _context = context;
            _gameService = gameService;
            _notificationService = notificationService;
            _gamificationService = gamificationService;
            _userDtoEnricher = userDtoEnricher;
            _mentionService = mentionService;
        }

        public async Task<Review> CreateReviewAsync(ReviewForCreationDto reviewDto, int userId)
        {
            var game = await _gameService.GetOrCreateGameByRawgIdAsync(reviewDto.GameId);

            // Cikmamis oyuna inceleme yok. Istemciler butonu zaten kapatiyor; bu kapi eski
            // mobil surumler ve dogrudan API cagrilari icin.
            if (GameRelease.IsUnreleased(game, DateTime.UtcNow))
            {
                throw new InvalidOperationException(AppText.Get("reviews.gameNotReleased"));
            }

            var existingReview = await _context.Reviews
                .FirstOrDefaultAsync(r => r.UserId == userId && r.GameId == game.Id);

            if (existingReview != null)
            {
                throw new InvalidOperationException(AppText.Get("reviews.alreadyReviewed"));
            }

            // Incelemede botu etiketlemek acik riza ister (403 ai_consent_required); etiketlenen bot yorum yazar.
            await _aiPolicy.EnsureCanMentionAgentsAsync(userId, reviewDto.Content);

            var review = new Review
            {
                GameId = game.Id,
                UserId = userId,
                Rating = reviewDto.Rating,
                Content = reviewDto.Content,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            await _context.Reviews.AddAsync(review);
            await _context.SaveChangesAsync();
            await UpdateGameRatingStatisticsAsync(game.Id);

            await _gamificationService.OnReviewCreatedAsync(userId, review.Id, review.Content?.Trim().Length ?? 0);

            // Inceleme kaydedildikten SONRA bahis bildirimi; best-effort, hata olsa da inceleme durur.
            await _mentionService.NotifyMentionsAsync(
                userId,
                review.Content,
                "social.mentionInReviewNotification",
                $"/reviews/{review.Id}");

            // Bot yorumu (ilk inceleme kesin, sonrakiler olasilikla). Best-effort.
            await _aiEvents.OnReviewCreatedAsync(review.Id, userId);

            return review;
        }
        public async Task<bool> DeleteReviewAsync(int reviewId, int userId)
        {
            var review = await _context.Reviews.FirstOrDefaultAsync(r => r.Id == reviewId);

            if (review == null)
            {
                return false;
            }

            if (review.UserId != userId)
            {
                return false;
            }

            var gameId = review.GameId;

            _context.Reviews.Remove(review);
            await _context.SaveChangesAsync();
            await UpdateGameRatingStatisticsAsync(gameId);

            await _gamificationService.OnReviewDeletedAsync(userId, reviewId);

            return true;
        }
        public async Task<ReviewDto?> UpdateReviewAsync(int reviewId, int userId, ReviewForUpdateDto reviewDto)
        {
            var review = await _context.Reviews
                .Include(r => r.User) 
                .FirstOrDefaultAsync(r => r.Id == reviewId);

            if (review == null)
            {
                return null; 
            }

            if (review.UserId != userId)
            {
                return null; 
            }

            // Duzenlemeyle bot etiketi eklemek de riza ister.
            await _aiPolicy.EnsureCanMentionAgentsAsync(userId, reviewDto.Content);

            // Bahis farki icin ESKI metin, uzerine yazilmadan once yakalanir.
            var oldContent = review.Content;

            review.Rating = reviewDto.Rating;
            review.Content = reviewDto.Content;
            review.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            await UpdateGameRatingStatisticsAsync(review.GameId);

            // Yalnizca YENI eklenen bahisler bildirilir; duzenleme eskileri tekrar bildirmez.
            await _mentionService.NotifyNewMentionsAsync(
                userId,
                oldContent,
                review.Content,
                "social.mentionInReviewNotification",
                $"/reviews/{review.Id}");

            var dto = new ReviewDto
            {
                Id = review.Id,
                Content = review.Content,
                Rating = review.Rating,
                CreatedAt = review.CreatedAt,
                User = new UserDto
                {
                    Id = review.User.Id,
                    Username = review.User.Username,
                    ProfileImageUrl = review.User.ProfileImageUrl,
                    FirstName = review.User.FirstName,
                    LastName = review.User.LastName
                }
            };

            await _userDtoEnricher.EnrichAsync(dto.User, userId);
            return dto;
        }
        public async Task VoteOnReviewAsync(int reviewId, int userId, int value)
        {
            var review = await _context.Reviews.FindAsync(reviewId);
            if (review == null)
            {
                throw new KeyNotFoundException(AppText.Get("reviews.reviewNotFoundForVote"));
            }

            // Okunamayan inceleme oylanamaz da: engelli taraf, gizli profil, kapali hesap.
            if (!await ReadableReviews(userId).AnyAsync(r => r.Id == reviewId))
            {
                throw new KeyNotFoundException(AppText.Get("reviews.reviewNotFoundForVote"));
            }

            if (review.UserId == userId)
            {
                throw new InvalidOperationException(AppText.Get("reviews.cannotVoteOwnReview"));
            }

            var existingVote = await _context.ReviewVotes
                .FirstOrDefaultAsync(v => v.ReviewId == reviewId && v.UserId == userId);
            var wasPositive = existingVote?.Value == 1;

            if (existingVote == null)
            {
                var newVote = new ReviewVote
                {
                    ReviewId = reviewId,
                    UserId = userId,
                    Value = value
                };
                await _context.ReviewVotes.AddAsync(newVote);
            }
            else
            {
                if (existingVote.Value == value)
                {
                    _context.ReviewVotes.Remove(existingVote);
                }
                else
                {
                    existingVote.Value = value;
                }
            }

            await _context.SaveChangesAsync();

            // Olumlu oy inceleme sahibine "begeni" XP'si; oy geri alinir ya da olumsuza donerse geri alinir.
            var isPositive = await _context.ReviewVotes.AnyAsync(v => v.ReviewId == reviewId && v.UserId == userId && v.Value == 1);
            if (isPositive != wasPositive)
            {
                await _gamificationService.OnLikeChangedAsync(review.UserId, userId, "review", reviewId, isPositive);
            }
            // Oy veren kullanici artik yalnizca aktor ID'si olarak geciliyor; adini almak icin
            // ayrica cekmeye gerek yok (bildirim metni okuma aninda aktorden cozuluyor).
            if (review.UserId != userId)
            {
                // Kalici inceleme baglantisi. Onceki bicim ("/games/{slug}#review-{id}") mobilde
                // kaybediliyordu: derin baglanti eslemesi #fragment'i siliyor ve kullanici
                // incelemeye degil oyun sayfasinin basina dusuyordu. Oyun kaydini cekmeye de
                // gerek kalmadi.
                await _notificationService.CreateNotificationAsync(
                    review.UserId,
                    NotificationType.Review,
                    value == 1 ? "reviews.reviewVoteNotificationPositive" : "reviews.reviewVoteNotificationNegative",
                    link: $"/reviews/{review.Id}",
                    actorUserId: userId);
            }
        }
        public async Task<(double Average, int Count)> GetGameRatingSummaryAsync(int gameId)
        {
            var ratings = await _context.Reviews
                .Where(r => r.GameId == gameId)
                .Where(GameScore.Counts)
                .Select(r => r.Rating)
                .ToListAsync();

            if (!ratings.Any()) return (0, 0);

            return (ratings.Average(), ratings.Count);
        }

        public async Task<ReviewDto?> GetUserReviewForGameAsync(int userId, int rawgGameId)
        {
            var game = await _context.Games.FirstOrDefaultAsync(g => g.RawgId == rawgGameId);
            if (game == null) return null;

            var review = await _context.Reviews
                .Include(r => r.User)
                .FirstOrDefaultAsync(r => r.UserId == userId && r.GameId == game.Id);

            if (review == null) return null;

            var dto = new ReviewDto
            {
                Id = review.Id,
                Content = review.Content,
                Rating = review.Rating,
                CreatedAt = review.CreatedAt,
                User = new UserDto
                {
                    Id = review.User.Id,
                    Username = review.User.Username,
                    ProfileImageUrl = review.User.ProfileImageUrl,
                    FirstName = review.User.FirstName,
                    LastName = review.User.LastName
                }
            };

            await _userDtoEnricher.EnrichAsync(dto.User, userId);
            return dto;
        }

        /// <summary>
        /// Izleyicinin acabilecegi incelemeler: kalici baglanti, oyun sayfasinin gizledigi incelemeyi dogrudan
        /// acmamali. Kural ReviewCommentService.CheckReviewAccess ile ayni: kendi incelemesi her zaman; digerleri
        /// icin engel yok, hesap acik ve profil izleyiciye gorunur olmali. Gizli profilin incelemesi oyun
        /// sayfasinda suzulurken baglantisiyla herkese aciliyordu.
        /// </summary>
        private IQueryable<Review> ReadableReviews(int? viewerId) =>
            _context.Reviews
                .AsNoTracking()
                .WhereNotBlockedWith(_context, viewerId, r => r.UserId)
                .Where(r => r.UserId == viewerId ||
                            (!r.User.IsDeleted && !r.User.IsBanned &&
                             (r.User.ProfileVisibility == ProfileVisibilitySetting.Public ||
                              (r.User.ProfileVisibility == ProfileVisibilitySetting.Followers && viewerId != null &&
                               _context.Follows.Any(f => f.FolloweeId == r.UserId && f.FollowerId == viewerId)))));

        public async Task<ReviewDto?> GetReviewByIdAsync(int reviewId, int? currentUserId)
        {
            // Erisim yoksa inceleme hic yokmus gibi (404).
            var review = await ReadableReviews(currentUserId)
                .Where(r => r.Id == reviewId)
                .Select(r => new ReviewDto
                {
                    Id = r.Id,
                    Content = r.Content,
                    Rating = r.Rating,
                    CreatedAt = r.CreatedAt,
                    VoteScore = r.ReviewVotes.Sum(v => v.Value),
                    LikeCount = r.ReviewVotes.Count(v => v.Value == 1),
                    CommentCount = r.Comments.Count(c => c.ParentCommentId == null),
                    CurrentUserVote = currentUserId.HasValue
                        ? r.ReviewVotes.Where(v => v.UserId == currentUserId).Select(v => (int?)v.Value).FirstOrDefault()
                        : null,
                    User = new UserDto
                    {
                        Id = r.User.Id,
                        Username = r.User.Username,
                        ProfileImageUrl = r.User.ProfileImageUrl,
                        FirstName = r.User.FirstName,
                        LastName = r.User.LastName
                    },
                    Game = new GameSummaryDto
                    {
                        Id = r.Game.Id,
                        RawgId = r.Game.RawgId,
                        Name = r.Game.Name,
                        Slug = r.Game.Slug,
                        CoverImage = r.Game.CoverImage,
                        BackgroundImage = r.Game.BackgroundImage,
                        Released = r.Game.Released
                    }
                })
                .FirstOrDefaultAsync();

            if (review == null) return null;

            await _userDtoEnricher.EnrichAsync(review.User, currentUserId);
            return review;
        }

        public async Task<IEnumerable<ReviewDto>> GetReviewsForGameAsync(int rawgGameId, int? userId = null)
        {
            var gameInDb = await _context.Games.FirstOrDefaultAsync(g => g.RawgId == rawgGameId);

            if (gameInDb == null)
            {
                return Enumerable.Empty<ReviewDto>();
            }

            // GORUNURLUK KAPISI. Bu sorgu uzun sure yazarin ProfileVisibility
            // ayarini HIC dikkate almiyordu: profilini "Sadece Ben" yapan bir
            // kullanicinin incelemeleri oyun sayfasinda adiyla, avatariyla
            // listelenmeye devam ediyordu. Kapi burada acilinca ReviewCommentService
            // icindeki "bilerek atlandi" notu da gecersizlesiyor (orada gerekce,
            // buranin suzmemesiydi).
            //
            // Cift yonlu engel de ayni yerde uygulaniyor: engelledigim kisinin
            // incelemesi bana, benim incelemem ona gorunmemeli.
            var reviewsQuery = _context.Reviews
                .Where(r => r.GameId == gameInDb.Id)
                .Where(r => !r.User.IsDeleted && !r.User.IsBanned)
                .Where(r =>
                    r.User.ProfileVisibility == ProfileVisibilitySetting.Public ||
                    r.User.Id == userId ||
                    (r.User.ProfileVisibility == ProfileVisibilitySetting.Followers &&
                     userId != null &&
                     _context.Follows.Any(f => f.FolloweeId == r.User.Id && f.FollowerId == userId)));

            reviewsQuery = reviewsQuery.WhereNotBlockedWith(_context, userId, r => r.UserId);

            var reviews = await reviewsQuery
                .Include(r => r.User)
                .Include(r => r.ReviewVotes)
                .OrderByDescending(r => r.CreatedAt)
                .Select(r => new ReviewDto
                {
                    Id = r.Id,
                    Content = r.Content,
                    Rating = r.Rating,
                    CreatedAt = r.CreatedAt,
                    VoteScore = r.ReviewVotes.Sum(v => v.Value),
                    LikeCount = r.ReviewVotes.Count(v => v.Value == 1),
                    CommentCount = r.Comments.Count(c => c.ParentCommentId == null),
                    CurrentUserVote = userId.HasValue
                        ? r.ReviewVotes.Where(v => v.UserId == userId).Select(v => (int?)v.Value).FirstOrDefault()
                        : null,
                    User = new UserDto
                    {
                        Id = r.User.Id,
                        Username = r.User.Username,
                        ProfileImageUrl = r.User.ProfileImageUrl,
                        FirstName = r.User.FirstName,
                        LastName = r.User.LastName
                    }
                })
                .ToListAsync();

            await _userDtoEnricher.EnrichAsync(reviews.Select(r => r.User), userId);
            return reviews;
        }

        public async Task<IEnumerable<ReviewDto>> GetReviewsByUserAsync(string username, int? currentUserId = null)
        {
            var targetUser = await ProfileContentAccess.GetViewableUserAsync(_context, username, currentUserId);
            if (targetUser == null) return Enumerable.Empty<ReviewDto>();

            var reviews = await _context.Reviews
                .AsNoTracking()
                .Where(r => r.UserId == targetUser.Id)
                .Include(r => r.Game) 
                .Include(r => r.User) 
                .Include(r => r.ReviewVotes)
                .OrderByDescending(r => r.CreatedAt)
                .Select(r => new ReviewDto
                {
                    Id = r.Id,
                    Content = r.Content,
                    Rating = r.Rating,
                    CreatedAt = r.CreatedAt,
                    VoteScore = r.ReviewVotes.Sum(v => v.Value),
                    LikeCount = r.ReviewVotes.Count(v => v.Value == 1),
                    CommentCount = r.Comments.Count(c => c.ParentCommentId == null),
                    CurrentUserVote = currentUserId.HasValue
                        ? r.ReviewVotes.Where(v => v.UserId == currentUserId).Select(v => (int?)v.Value).FirstOrDefault()
                        : null,
                    User = new UserDto
                    {
                        Id = r.User.Id,
                        Username = r.User.Username,
                        ProfileImageUrl = r.User.ProfileImageUrl,
                        FirstName = r.User.FirstName,
                        LastName = r.User.LastName
                    },
                    Game = new GameSummaryDto
                    {
                        Id = r.Game.Id,
                        RawgId = r.Game.RawgId,
                        Name = r.Game.Name,
                        Slug = r.Game.Slug,
                        CoverImage = r.Game.CoverImage,
                        BackgroundImage = r.Game.BackgroundImage,
                        Released = r.Game.Released
                    }
                })
                .ToListAsync();

            await _userDtoEnricher.EnrichAsync(reviews.Select(r => r.User), currentUserId);
            return reviews;
        }

        /// <summary>
        /// Saklanan oyun puani. Hangi incelemenin sayildigi GameScore.Counts'ta: AI bot, banli ve
        /// silinmis hesap disarida. AI bot incelemeleri listede gorunur (AI rozetiyle) ama ortalamaya
        /// ve sayiya girmez.
        /// </summary>
        private async Task UpdateGameRatingStatisticsAsync(int gameId)
        {
            var stats = await _context.Reviews
                .Where(r => r.GameId == gameId)
                .Where(GameScore.Counts)
                .GroupBy(r => r.GameId)
                .Select(g => new
                {
                    Average = g.Average(r => r.Rating),
                    Count = g.Count()
                })
                .FirstOrDefaultAsync();

            var game = await _context.Games.FindAsync(gameId);
            if (game != null)
            {
                game.AverageRating = stats?.Average ?? 0;
                game.RatingCount = stats?.Count ?? 0;

                _context.Entry(game).Property(x => x.AverageRating).IsModified = true;
                _context.Entry(game).Property(x => x.RatingCount).IsModified = true;

                await _context.SaveChangesAsync();
            }
        }
    }
}
