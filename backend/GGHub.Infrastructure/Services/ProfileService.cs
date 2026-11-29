using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Enums;
using GGHub.Core.Specifications;
using GGHub.Core.Utilities;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace GGHub.Infrastructure.Services
{
    public class ProfileService : IProfileService
    {
        private readonly GGHubDbContext _context;
        private readonly IAuditService _auditService;
        private readonly IUserDtoEnricher _userDtoEnricher;
        private readonly IAiInteractionPolicy _aiPolicy;
        private readonly IAccountPurgeService _accountPurge;
        private readonly ILogger<ProfileService> _logger;
        private readonly IGamificationService _gamificationService;

        public ProfileService(
            GGHubDbContext context,
            IAuditService auditService,
            IUserDtoEnricher userDtoEnricher,
            IAiInteractionPolicy aiPolicy,
            IAccountPurgeService accountPurge,
            ILogger<ProfileService> logger,
            IGamificationService gamificationService)
        {
            _gamificationService = gamificationService;
            _accountPurge = accountPurge;
            _logger = logger;
            _context = context;
            _auditService = auditService;
            _userDtoEnricher = userDtoEnricher;
            _aiPolicy = aiPolicy;
        }

        public async Task<ProfileDto?> GetProfileAsync(int userId)
        {
            var user = await _context.Users.FindAsync(userId);

            if (user == null || user.IsDeleted)
            {
                return null;
            }

            var counts = await _context.Users
                .Where(u => u.Id == userId)
                .Select(u => new
                {
                    ReviewCount = _context.Reviews.Count(r => r.UserId == userId),
                    ListCount = _context.UserLists.Count(l => l.UserId == userId && l.Type == UserListType.Custom),
                    FollowerCount = _context.Follows.Count(f => f.FolloweeId == userId),
                    FollowingCount = _context.Follows.Count(f => f.FollowerId == userId)
                })
                .FirstOrDefaultAsync();

            return new ProfileDto
            {
                Id = user.Id,
                Username = user.Username,
                Email = user.Email,
                PhoneNumber = user.PhoneNumber,
                FirstName = user.FirstName,
                LastName = user.LastName,
                Bio = user.Bio,
                ProfileImageUrl = user.ProfileImageUrl,
                HeaderImageUrl = user.HeaderImageUrl,
                // Kendi profili: tam tarih doner (duzenleme ekrani bunu okuyor).
                DateOfBirth = user.DateOfBirth,
                BirthdayMonthDay = user.IsDateOfBirthPublic && user.DateOfBirth.HasValue
                    ? user.DateOfBirth.Value.ToUniversalTime().ToString("MM-dd")
                    : null,
                CreatedAt = user.CreatedAt,
                Status = user.Status,
                IsEmailPublic = user.IsEmailPublic,
                IsPhoneNumberPublic = user.IsPhoneNumberPublic,
                ProfileVisibility = user.ProfileVisibility,
                MessageSetting = user.MessageSetting,
                PostVisibility = user.PostVisibility,
                PostReplyPermission = user.PostReplyPermission,
                IsDateOfBirthPublic = user.IsDateOfBirthPublic,
                ReviewCount = counts?.ReviewCount ?? 0,
                ListCount = counts?.ListCount ?? 0,
                FollowerCount = counts?.FollowerCount ?? 0,
                FollowingCount = counts?.FollowingCount ?? 0,
                IsAiAgent = user.IsAiAgent,
                AllowAiInteraction = user.AllowAiInteraction,
                AiMessageLevel = user.AiMessageLevel,
                AiReplyLevel = user.AiReplyLevel,
                AiFollowEnabled = user.AiFollowEnabled,
                AiLikeEnabled = user.AiLikeEnabled,
                AiConsentAt = user.AllowAiInteraction ? user.AiConsentAt : null,
                AiInteractionBlockReason = AiInteractionRules.BlockReason(
                    user.AllowAiInteraction, user.DateOfBirth, BirthdayCalendar.TodayInIstanbul())
            };
        }

        public async Task<ProfileDto?> UpdateProfileAsync(int userId, ProfileForUpdateDto profileDto)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null || user.IsDeleted) return null;

            user.FirstName = profileDto.FirstName;
            user.LastName = profileDto.LastName;
            user.Bio = profileDto.Bio;
            user.ProfileImageUrl = profileDto.ProfileImageUrl;
            user.PhoneNumber = profileDto.PhoneNumber;
            user.IsEmailPublic = profileDto.IsEmailPublic;
            user.IsPhoneNumberPublic = profileDto.IsPhoneNumberPublic;
            user.IsDateOfBirthPublic = profileDto.IsDateOfBirthPublic;
            user.DateOfBirth = profileDto.DateOfBirth;
            user.Status = profileDto.Status;
                        user.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();

            // Dogum tarihi silindiyse ya da 18 alti bir tarihe cekildiyse acik AI rizasi da
            // kapanir: aksi halde bot takipleri ve bekleyen gorevler "uygun degil" haliyle asili kalirdi.
            if (user.AllowAiInteraction && !AiInteractionRules.IsAdult(user.DateOfBirth, BirthdayCalendar.TodayInIstanbul()))
            {
                await RevokeAiConsentAsync(user, "system");
            }

            await _auditService.LogAsync(userId, "UpdateProfile", "User", userId, profileDto);
            await _gamificationService.OnProfileUpdatedAsync(userId);

            return await GetProfileAsync(userId);
        }

        /// <summary>
        /// Kutlama sayfasinin verisi. Kaynak YALNIZCA token'daki kullanici kimligi.
        ///
        /// Ban kontrolu bilerek burada: banlanan bir kullanicinin JWT'si suresi dolana kadar
        /// gecerli kalir, o arada parti sayfasi degil 404 gormeli.
        /// </summary>
        public async Task<BirthdayDto?> GetBirthdayAsync(int userId)
        {
            var user = await _context.Users
                .AsNoTracking()
                .Where(u => u.Id == userId && !u.IsDeleted && !u.IsBanned && u.DateOfBirth != null)
                .Select(u => new
                {
                    u.Username,
                    u.FirstName,
                    u.LastName,
                    u.ProfileImageUrl,
                    u.DateOfBirth
                })
                .FirstOrDefaultAsync();

            if (user is null) return null;

            // Yil hesabi SUNUCUDA: istemci saati ve saat dilimi tam da onemli oldugu anda
            // yanlis olur (Los Angeles'ta 17 Temmuz 15:00, Istanbul'da coktan 18 Temmuz) ve
            // job "bugun senin dogum gunun" kararini zaten Istanbul saatiyle veriyor.
            // Ayni yardimciyi kullanmak, kullanicinin bildirime dokundugu anda mail ile
            // sayfanin AYNI tarihi soylemesini garanti eder.
            var today = BirthdayCalendar.TodayInIstanbul();
            var celebrationDate = BirthdayCalendar.MostRecentOccurrence(user.DateOfBirth!.Value, today);

            var fullName = $"{user.FirstName} {user.LastName}".Trim();

            return new BirthdayDto
            {
                DisplayName = string.IsNullOrWhiteSpace(fullName) ? user.Username : fullName,
                Username = user.Username,
                ProfileImageUrl = user.ProfileImageUrl,
                CelebrationDate = celebrationDate,
                IsToday = celebrationDate == today
            };
        }

        public async Task UpdateMessageSettingAsync(int userId, MessagePrivacySetting newSetting)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null) return;

            user.MessageSetting = newSetting;
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
        }
        /// <summary>
        /// "AI hesaplarla etkilesim" ayari: bu uc YALNIZCA KAPATIR. Acmak acik riza ister
        /// (GiveAiConsentAsync). Kapatinca botlarin takibi kalkar, bekleyen gorevler atlanir ve
        /// riza gunlugune "geri alindi" satiri yazilir. Gecmis DM'ler kalir.
        /// </summary>
        public async Task UpdateAiInteractionAsync(int userId, bool allow, string? source = null)
        {
            if (allow) throw new InvalidOperationException(AppText.Get("ai.enableRequiresConsent"));

            var user = await _context.Users.FindAsync(userId);
            if (user == null || user.IsAiAgent) return;

            await RevokeAiConsentAsync(user, NormalizeSource(source));
        }

        /// <summary>
        /// AI etkilesimi acik riza metnini onaylar ve etkilesimi acar. Sira: riza isareti, dogum
        /// tarihi (profilde yoksa istekteki), 18 yas. 18 alti tarih KAYDEDILMEZ.
        /// Her onay AiConsentRecords'a satir yazar (metin surumu + kaynak + zaman).
        /// </summary>
        public async Task<ProfileDto?> GiveAiConsentAsync(int userId, AiConsentDto dto)
        {
            var user = await _context.Users.FirstOrDefaultAsync(u => u.Id == userId);
            if (user == null || user.IsDeleted || user.IsAiAgent) return null;

            if (!dto.Accept) throw new InvalidOperationException(AppText.Get("ai.consentNotAccepted"));

            var today = BirthdayCalendar.TodayInIstanbul();
            var dateOfBirth = user.DateOfBirth;
            var setBirthDate = false;
            if (!dateOfBirth.HasValue)
            {
                if (!dto.DateOfBirth.HasValue) throw new InvalidOperationException(AppText.Get("ai.needsBirthDate"));

                var raw = dto.DateOfBirth.Value;
                var utc = raw.Kind == DateTimeKind.Utc ? raw : DateTime.SpecifyKind(raw, DateTimeKind.Utc);
                var normalized = new DateTime(utc.Year, utc.Month, utc.Day, 0, 0, 0, DateTimeKind.Utc);
                if (normalized.Year < 1900 || DateOnly.FromDateTime(normalized) > today)
                    throw new InvalidOperationException(AppText.Get("ai.invalidBirthDate"));

                dateOfBirth = normalized;
                setBirthDate = true;
            }

            if (!AiInteractionRules.IsAdult(dateOfBirth, today))
                throw new InvalidOperationException(AppText.Get("ai.underage"));

            var requested = dto.TextVersion?.Trim();
            var version = requested is not null && AiConsentTexts.KnownVersions.Contains(requested) ? requested : AiConsentTexts.CurrentVersion;

            if (setBirthDate) user.DateOfBirth = dateOfBirth;
            user.AllowAiInteraction = true;
            user.AiConsentAt = DateTime.UtcNow;
            user.AiConsentVersion = version;
            user.UpdatedAt = DateTime.UtcNow;

            _context.AiConsentRecords.Add(new Core.Entities.AiConsentRecord
            {
                UserId = userId,
                Granted = true,
                TextVersion = version,
                Source = NormalizeSource(dto.Source),
                CreatedAt = DateTime.UtcNow
            });
            await _context.SaveChangesAsync();

            await _auditService.LogAsync(userId, "GiveAiConsent", "User", userId, new { version, source = NormalizeSource(dto.Source), setBirthDate });

            return await GetProfileAsync(userId);
        }

        public async Task<ProfileDto?> UpdateAiPreferencesAsync(int userId, AiPreferencesDto dto)
        {
            if ((dto.MessageLevel is { } m && !Enum.IsDefined(m)) || (dto.ReplyLevel is { } r && !Enum.IsDefined(r)))
                throw new InvalidOperationException(AppText.Get("ai.invalidPreference"));

            var user = await _context.Users.FindAsync(userId);
            if (user == null || user.IsDeleted || user.IsAiAgent) return null;

            user.AiMessageLevel = dto.MessageLevel ?? user.AiMessageLevel;
            user.AiReplyLevel = dto.ReplyLevel ?? user.AiReplyLevel;
            user.AiFollowEnabled = dto.AllowFollow ?? user.AiFollowEnabled;
            user.AiLikeEnabled = dto.AllowLike ?? user.AiLikeEnabled;
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            // Takip izni kalkinca bot takipcileri de gider. Kullanicinin kendi bot takipleri kalir:
            // bu ayar yalnizca botlarin hareketini sinirlar. Bekleyen mesaj ve yanit gorevleri
            // islenirken ayni tercihe yeniden bakildigi icin burada iptal edilmez.
            if (dto.AllowFollow == false)
            {
                await _context.Follows
                    .Where(f => f.FolloweeId == userId && f.Follower.IsAiAgent)
                    .ExecuteDeleteAsync();
            }

            return await GetProfileAsync(userId);
        }

        private async Task RevokeAiConsentAsync(Core.Entities.User user, string source)
        {
            var wasOn = user.AllowAiInteraction;
            user.AllowAiInteraction = false;
            user.AiConsentAt = null;
            user.UpdatedAt = DateTime.UtcNow;
            if (wasOn)
            {
                _context.AiConsentRecords.Add(new Core.Entities.AiConsentRecord
                {
                    UserId = user.Id,
                    Granted = false,
                    TextVersion = user.AiConsentVersion ?? AiConsentTexts.CurrentVersion,
                    Source = source,
                    CreatedAt = DateTime.UtcNow
                });
            }
            await _context.SaveChangesAsync();

            // Takip de bir etkilesim, iki yonde de: "istemiyorum" dedikten sonra bot takipcisi
            // gormemeli, bot takibi de riza istedigi icin kullanicinin bot takipleri de kalkar.
            await _context.Follows
                .Where(f => (f.FolloweeId == user.Id && f.Follower.IsAiAgent) ||
                            (f.FollowerId == user.Id && f.Followee.IsAiAgent))
                .ExecuteDeleteAsync();

            // Bekleyen bot gorevleri (DM yaniti, gonderi yaniti) iptal.
            await _context.AiAgentTasks
                .Where(t => t.TargetUserId == user.Id && t.Status == Core.Enums.AiAgentTaskStatus.Pending)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(t => t.Status, Core.Enums.AiAgentTaskStatus.Skipped)
                    .SetProperty(t => t.Error, "Kullanici AI etkilesimini kapatti."));
        }

        private static string NormalizeSource(string? source)
        {
            var s = source?.Trim().ToLowerInvariant();
            return s != null && AiConsentTexts.Sources.Contains(s) ? s : "unknown";
        }

        public async Task UpdateProfileVisibilityAsync(int userId, ProfileVisibilitySetting newVisibility)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null) return;

            user.ProfileVisibility = newVisibility;
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
        }

        // Gonderi gizliligi CANLI: ayrica bir yerde saklanan kopya yok, bu kolon
        // degisir degismez gecmis gonderiler de yeni ayara gore suzulur
        // (PostQueryExtensions.WhereVisibleTo her okumada bu kolonu okuyor).
        public async Task UpdatePostVisibilityAsync(int userId, PostVisibilitySetting newVisibility)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null) return;

            user.PostVisibility = newVisibility;
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
        }

        public async Task UpdatePostReplyPermissionAsync(int userId, PostReplyPermissionSetting newPermission)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null) return;

            user.PostReplyPermission = newPermission;
            user.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
        }
        public async Task<ProfileDto?> GetProfileByUsernameAsync(string username, int? currentUserId = null)
        {
            var profileUser = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(username));
            if (profileUser == null || profileUser.IsDeleted) return null;

            bool isBlockedByMe = false;
            bool isBlockingMe = false;

            if (currentUserId.HasValue)
            {
                isBlockedByMe = await _context.UserBlocks
                    .AnyAsync(b => b.BlockerId == currentUserId.Value && b.BlockedId == profileUser.Id);

                isBlockingMe = await _context.UserBlocks
                    .AnyAsync(b => b.BlockerId == profileUser.Id && b.BlockedId == currentUserId.Value);
            }

            if (isBlockedByMe || isBlockingMe)
            {
                return new ProfileDto
                {
                    Id = profileUser.Id,
                    Username = profileUser.Username,
                    FirstName = profileUser.FirstName,
                    LastName = profileUser.LastName,
                    ProfileImageUrl = profileUser.ProfileImageUrl,
                    HeaderImageUrl = profileUser.HeaderImageUrl,
                    CreatedAt = profileUser.CreatedAt,
                    IsBlockedByMe = isBlockedByMe,
                    IsBlockingMe = isBlockingMe,
                    Email = null,
                    Bio = null,
                    DateOfBirth = null,
                    Status = null,
                    PhoneNumber = null,
                    IsEmailPublic = false,
                    IsPhoneNumberPublic = false,
                    IsDateOfBirthPublic = false,
                    ProfileVisibility = ProfileVisibilitySetting.Private,
                    MessageSetting = MessagePrivacySetting.None,
                    IsFollowing = false,
                    IsFollowedBy = false,
                    FollowerCount = 0,
                    FollowingCount = 0
                };
            }

            // isFollowing gorunurluk kapisindan ONCE hesaplanir: kapinin sordugu
            // "currentUser bu profili takip ediyor mu" sorusu birebir ayni sorgu idi,
            // boylece ayni round-trip iki kez atilmiyor ve kural tek kaynaktan geciyor.
            var isFollowing = currentUserId.HasValue &&
                                await _context.Follows.AnyAsync(f => f.FollowerId == currentUserId.Value && f.FolloweeId == profileUser.Id);

            if (!ProfileAccess.CanView(profileUser.ProfileVisibility, profileUser.Id, currentUserId, isFollowing))
            {
                return null;
            }

            var isFollowedBy = currentUserId.HasValue &&
                                await _context.Follows.AnyAsync(f => f.FollowerId == profileUser.Id && f.FolloweeId == currentUserId.Value);

            var counts = await _context.Users
                .Where(u => u.Id == profileUser.Id)
                .Select(u => new
                {
                    FollowerCount = _context.Follows.Count(f => f.FolloweeId == profileUser.Id),
                    FollowingCount = _context.Follows.Count(f => f.FollowerId == profileUser.Id),
                    ReviewCount = _context.Reviews.Count(r => r.UserId == profileUser.Id),
                    ListCount = _context.UserLists.Count(l => l.UserId == profileUser.Id && l.Type == UserListType.Custom)
                })
                .FirstOrDefaultAsync();

            // Gonderi sayisi AYRI sorgu: gorunurluk suzgeci (WhereVisibleTo) context
            // aldigi icin yukaridaki tek projeksiyona giremiyor. Filtre
            // GetUserPostsAsync ile BIREBIR ayni olmak zorunda; aksi halde profil
            // "3 gonderi" deyip sekme bos acilir (ya da tam tersi).
            var postCount = await _context.Posts
                .AsNoTracking()
                .Where(p => p.UserId == profileUser.Id)
                .WhereRootLevel()
                .WhereVisibleTo(_context, currentUserId)
                .CountAsync();

            return new ProfileDto
            {
                Id = profileUser.Id,
                Username = profileUser.Username,
                Email = (profileUser.IsEmailPublic || profileUser.Id == currentUserId) ? profileUser.Email : null,
                FirstName = profileUser.FirstName,
                LastName = profileUser.LastName,
                Bio = profileUser.Bio,
                ProfileImageUrl = profileUser.ProfileImageUrl,
                HeaderImageUrl = profileUser.HeaderImageUrl,
                // Tam tarih (yil dahil) YALNIZCA kisinin kendisine doner. Eskiden bu alan
                // KOSULSUZ dolduruluyordu: "Profilde Goster" kapali olsa bile dogum tarihi
                // profili gorebilen herkese API'den gidiyordu, istemciler sadece cizmiyordu.
                DateOfBirth = profileUser.Id == currentUserId ? profileUser.DateOfBirth : null,
                // Baskalari icin yalnizca gun/ay. Yil sunucudan hic cikmadigi icin
                // yanlislikla ekrana basilma ihtimali de kalmiyor.
                BirthdayMonthDay = profileUser.IsDateOfBirthPublic && profileUser.DateOfBirth.HasValue
                    ? profileUser.DateOfBirth.Value.ToUniversalTime().ToString("MM-dd")
                    : null,
                CreatedAt = profileUser.CreatedAt,
                PhoneNumber = (profileUser.IsPhoneNumberPublic || profileUser.Id == currentUserId) ? profileUser.PhoneNumber : null,
                Status = profileUser.Status,
                IsEmailPublic = profileUser.IsEmailPublic,
                IsPhoneNumberPublic = profileUser.IsPhoneNumberPublic,
                IsDateOfBirthPublic = profileUser.IsDateOfBirthPublic,
                ProfileVisibility = profileUser.ProfileVisibility,
                MessageSetting = profileUser.MessageSetting,
                IsFollowing = isFollowing,
                IsFollowedBy = isFollowedBy,
                FollowerCount = counts?.FollowerCount ?? 0,
                FollowingCount = counts?.FollowingCount ?? 0,
                ReviewCount = counts?.ReviewCount ?? 0,
                ListCount = counts?.ListCount ?? 0,
                PostCount = postCount,
                IsAiAgent = profileUser.IsAiAgent,
                AllowAiInteraction = profileUser.Id == currentUserId && profileUser.AllowAiInteraction,
                AiInteractionBlockReason = profileUser.IsAiAgent || profileUser.Id == currentUserId
                    ? (currentUserId.HasValue
                        ? await _aiPolicy.GetBlockReasonAsync(currentUserId.Value)
                        : "loginRequired")
                    : null
            };
        }
        public async Task AnonymizeUserAsync(int userId)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null || user.IsDeleted)
            {
                return; 
            }

            user.Username = $"deleted_user_{user.Id}";
            user.Email = $"{user.Id}@deleted.local";
            user.FirstName = null;
            user.LastName = null;
            user.Bio = null;
            user.ProfileImageUrl = null;
            user.HeaderImageUrl = null;
            user.DateOfBirth = null;
            user.Status = null;
            user.PhoneNumber = null;
            user.IsEmailVerified = false;
            user.EmailVerificationToken = null;
            user.PasswordResetToken = null;
            user.PasswordResetTokenExpiry = null;

            // Giris yollarinin hepsi kapanir: sifre (null hash = gecersiz), Google/Apple
            // (saglayici kimligi kopar; ayni Apple ID ile tekrar girilirse YENI hesap acilir).
            user.PasswordHash = null;
            user.PasswordSalt = null;
            user.GoogleId = null;
            user.AppleId = null;

            user.IsDeleted = true;
            user.UpdatedAt = DateTime.UtcNow;

            // Diger cihazlardaki acik oturumlar da dussun; access token en fazla 1 saat yasar.
            var activeTokens = await _context.RefreshTokens
                .Where(rt => rt.UserId == userId && rt.RevokedAt == null)
                .ToListAsync();
            foreach (var token in activeTokens)
            {
                token.RevokedAt = DateTime.UtcNow;
            }

            await _context.SaveChangesAsync();

            // Icerik temizligi anonimlestirmeden SONRA ve ondan bagimsiz: giris yollarinin kapanmasi
            // her durumda kalici olsun. Temizlik basarisiz olursa hata kaydina duser ve admin
            // panelindeki "Silinmis hesap artiklarini temizle" dugmesi kalan icerigi siler.
            try
            {
                await _accountPurge.PurgeUserContentAsync(userId);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[AccountPurge] Silinen hesabin icerigi temizlenemedi (kullanici {UserId}).", userId);
            }
        }
            public async Task<UserDataExportDto> GetUserDataForExportAsync(int userId)
            {
                var userProfile = await GetProfileAsync(userId);
                if (userProfile == null)
                {
                    throw new KeyNotFoundException(AppText.Get("common.userNotFound"));
                }

                var userReviews = await _context.Reviews
                    .Where(r => r.UserId == userId)
                    .Include(r => r.User) 
                    .Select(r => new ReviewDto
                    {
                        Id = r.Id,
                        Content = r.Content,
                        Rating = r.Rating,
                        CreatedAt = r.CreatedAt,
                        User = new UserDto
                        {
                            Id = r.User.Id,
                            Username = r.User.Username,
                            FirstName = r.User.FirstName,
                            LastName = r.User.LastName
                        }
                    })
                    .ToListAsync();

                var userLists = await _context.UserLists
                    .Where(l => l.UserId == userId)
                    .Include(l => l.UserListGames)
                        .ThenInclude(ulg => ulg.Game)
                    .Select(l => new UserListDetailDto
                    {
                        Id = l.Id,
                        Name = l.Name,
                        Description = l.Description,
                        Visibility = l.Visibility,
                        Category = l.Category,
                        AverageRating = l.AverageRating,
                        RatingCount = l.RatingCount,
                        Owner = new UserDto
                        {
                            Id = l.User.Id,
                            Username = l.User.Username,
                            ProfileImageUrl = l.User.ProfileImageUrl,
                            FirstName = l.User.FirstName,
                            LastName = l.User.LastName,
      
                        },
                        UpdatedAt = l.UpdatedAt,
                        FollowerCount = l.Followers.Count(),
                        Games = l.UserListGames.Select(ulg => new GameSummaryDto
                        {
                            Id = ulg.Game.Id,
                            RawgId = ulg.Game.RawgId,
                            Name = ulg.Game.Name,
                            Slug = ulg.Game.Slug,
                            CoverImage = ulg.Game.CoverImage,
                            BackgroundImage = ulg.Game.BackgroundImage,
                            Released = ulg.Game.Released
                        }).ToList()
                    })
                    .ToListAsync();

                // Disa aktarim tamamen kendi verisi; hem review hem liste sahibi userId'nin kendisi.
                await _userDtoEnricher.EnrichAsync(userReviews.Select(r => r.User), userId);
                await _userDtoEnricher.EnrichAsync(userLists.Select(l => l.Owner), userId);

                var userMessages = await _context.Messages
                    .Where(m => m.SenderId == userId || m.RecipientId == userId)
                    .Include(m => m.Sender)
                    .Include(m => m.Recipient)
                    .OrderByDescending(m => m.SentAt)
                    .Select(m => new MessageDto
                    {
                        Id = m.Id,
                        SenderId = m.SenderId,
                        SenderUsername = m.Sender.Username,
                        RecipientId = m.RecipientId,
                        RecipientUsername = m.Recipient.Username,
                        Content = m.Content,
                        ReadAt = m.ReadAt,
                        SentAt = m.SentAt
                    })
                    .ToListAsync();

                return new UserDataExportDto
                {
                    Profile = userProfile,
                    Reviews = userReviews,
                    Lists = userLists,
                    Messages = userMessages
                };
            }
    }
}
