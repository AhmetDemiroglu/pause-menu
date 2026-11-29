using GGHub.Application.Dtos;
using GGHub.Application.DTOs.Common;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Services
{
    public class UserListService : IUserListService
    {
        private readonly GGHubDbContext _context;
        private readonly IGameService _gameService;
        private readonly INotificationService _notificationService;
        private readonly IGamificationService _gamificationService;
        private readonly IUserDtoEnricher _userDtoEnricher;
        private readonly IAiAgentEvents _aiEvents;

        public UserListService(GGHubDbContext context, IGameService gameService, INotificationService notificationService, IGamificationService gamificationService, IUserDtoEnricher userDtoEnricher, IAiAgentEvents aiEvents)
        {
            _aiEvents = aiEvents;
            _context = context;
            _gameService = gameService;
            _notificationService = notificationService;
            _gamificationService = gamificationService;
            _userDtoEnricher = userDtoEnricher;
        }

        public async Task<UserList> CreateListAsync(UserListForCreationDto listDto, int userId)
        {
            var existingList = await _context.UserLists
                .AnyAsync(l => l.UserId == userId && l.Name.ToLower() == listDto.Name.ToLower());

            if (existingList)
            {
                throw new InvalidOperationException(AppText.Get("lists.nameAlreadyExists"));
            }

            var userList = new UserList
            {
                Name = listDto.Name,
                Description = listDto.Description,
                Visibility = listDto.Visibility,
                Category = listDto.Category,
                UserId = userId,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            await _context.UserLists.AddAsync(userList);
            await _context.SaveChangesAsync();

            // Liste XP'si olusturmada degil, liste 3. oyununa ulasinca verilir (OnListGameAddedAsync).
            return userList;
        }
        // Liste basina tavan: anonim liste detayi ve kullanici istatistikleri listedeki TUM oyunlari
        // yukluyor; sinirsiz liste her goruntulemede buyuyen bir sorgu demekti. Gercek bir liste bunun
        // cok altinda kalir.
        private const int MaxGamesPerList = 1000;

        public async Task AddGameToListAsync(int listId, int rawgGameId, int userId)
        {
            var list = await _context.UserLists.FirstOrDefaultAsync(l => l.Id == listId);
            if (list == null)
            {
                throw new KeyNotFoundException(AppText.Get("lists.notFound"));
            }

            if (list.UserId != userId)
            {
                throw new UnauthorizedAccessException(AppText.Get("lists.permissionDenied"));
            }

            var game = await _gameService.GetOrCreateGameByRawgIdAsync(rawgGameId);

            var gameAlreadyInList = await _context.UserListGames
                .AnyAsync(ulg => ulg.UserListId == listId && ulg.GameId == game.Id);

            if (gameAlreadyInList)
            {
                throw new InvalidOperationException(AppText.Get("lists.gameAlreadyExists"));
            }

            if (list.Type == UserListType.Favorites)
            {
                var currentCount = await _context.UserListGames.CountAsync(ulg => ulg.UserListId == listId);
                if (currentCount >= 5)
                {
                    throw new InvalidOperationException(AppText.Get("lists.favoritesLimit"));
                }
            }
            else if (await _context.UserListGames.CountAsync(ulg => ulg.UserListId == listId) >= MaxGamesPerList)
            {
                throw new InvalidOperationException(AppText.Get("lists.gameLimit"));
            }

            var userListGame = new UserListGame
            {
                UserListId = listId,
                GameId = game.Id
            };

            await _context.UserListGames.AddAsync(userListGame);
            await _context.SaveChangesAsync();

            await _gamificationService.OnListGameAddedAsync(userId, listId);

            var followers = await _context.UserListFollows
            .Where(f => f.FollowedListId == listId)
            .ToListAsync();

            if (followers.Any())
            {
                foreach (var follower in followers)
                {
                    if (follower.FollowerUserId != list.UserId)
                    {
                        // Aktor = listeye oyunu ekleyen liste sahibi. Metinde adi gecmiyor
                        // ama istemci avatarini gostersin diye aktor yine de baglaniyor.
                        await _notificationService.CreateNotificationAsync(
                            follower.FollowerUserId,
                            NotificationType.ListFollow,
                            "lists.newGameAddedNotification",
                            new Dictionary<string, string> { ["name"] = list.Name },
                            $"/lists/{list.Id}",
                            list.UserId);
                    }
                }
            }

            // Liste yorumlanacak boyuta ulastiysa bir bot yorum yazar. Best-effort.
            await _aiEvents.OnListGameAddedAsync(listId, userId);
        }
        public async Task<IEnumerable<UserListDto>> GetListsForUserAsync(int userId, int? rawgGameId = null)
        {
            // Select projection: Include yerine tek SQL sorgusu, uzak DB'de çok daha hızlı
            var listDtos = await _context.UserLists
                .Where(l => l.UserId == userId)
                .Where(l => l.Type != UserListType.Wishlist && l.Type != UserListType.Favorites)
                .OrderByDescending(l => l.UpdatedAt)
                .Select(l => new UserListDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Visibility = l.Visibility,
                    Category = l.Category,
                    AverageRating = l.AverageRating,
                    RatingCount = l.RatingCount,
                    CreatedAt = l.CreatedAt,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName
                    },
                    Type = (int)l.Type,
                    ContainsCurrentGame = rawgGameId.HasValue && l.UserListGames.Any(ulg => ulg.Game.RawgId == rawgGameId.Value),
                    FirstGameImageUrls = l.UserListGames
                                          .OrderBy(ulg => ulg.AddedAt)
                                          .Select(ulg => ulg.Game.BackgroundImage)
                                          .Take(4)
                                          .ToList()
                })
                .ToListAsync();

            // Owner burada her zaman userId'nin kendisi; enricher yine de tek noktadan doldursun.
            await _userDtoEnricher.EnrichAsync(listDtos.Select(l => l.Owner), userId);

            return listDtos;
        }
        public async Task<UserListDetailDto?> GetMyListDetailAsync(int listId, int userId)
        {
            var list = await _context.UserLists
                .Include(l => l.UserListGames)
                    .ThenInclude(ulg => ulg.Game)
                .Where(l => l.Id == listId && l.UserId == userId)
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
                        Released = ulg.Game.Released,
                        GghubRating = ulg.Game.AverageRating,
                        GghubRatingCount = ulg.Game.RatingCount,
                        IgdbRating = ulg.Game.IgdbRating,
                        IgdbRatingCount = ulg.Game.IgdbRatingCount
                    }).ToList()
                })
                .FirstOrDefaultAsync();

            await _userDtoEnricher.EnrichAsync(list?.Owner, userId);

            return list;
        }

        public async Task<UserListDetailDto> GetListDetailAsync(int listId, int? currentUserId)
        {
            // Önce sadece erişim kontrolü için lightweight sorgu
            // Sahibi silinmis/banli liste hic yokmus gibi davranir (404).
            var listMeta = await _context.UserLists
                .Where(l => l.Id == listId)
                .WhereOwnerActive()
                .Select(l => new { l.UserId, l.Visibility })
                .FirstOrDefaultAsync();

            if (listMeta == null)
                throw new KeyNotFoundException(AppText.Get("lists.notFound"));

            if (!currentUserId.HasValue)
            {
                if (listMeta.Visibility != ListVisibilitySetting.Public)
                    throw new UnauthorizedAccessException(AppText.Get("lists.loginRequiredToView"));
            }
            else if (listMeta.UserId != currentUserId.Value)
            {
                // Engel iki yonlu keser: liste Public olsa bile engelli tarafa acilmaz,
                // aksi halde profil sekmesi kapaliyken liste linki acik kapi kaliyordu.
                if (await _context.AreBlockedAsync(currentUserId.Value, listMeta.UserId))
                    throw new UnauthorizedAccessException(AppText.Get("lists.viewPermissionDenied"));

                if (listMeta.Visibility == ListVisibilitySetting.Private)
                    throw new UnauthorizedAccessException(AppText.Get("lists.viewPermissionDenied"));

                if (listMeta.Visibility == ListVisibilitySetting.Followers)
                {
                    var isFollowingOwner = await _context.Follows
                        .AnyAsync(f => f.FollowerId == currentUserId.Value && f.FolloweeId == listMeta.UserId);
                    if (!isFollowingOwner)
                        throw new UnauthorizedAccessException(AppText.Get("lists.followersOnlyView"));
                }
            }

            // Tek Select projection sorgusu, Include + AsSplitQuery yerine
            var detail = await _context.UserLists
                .Where(l => l.Id == listId)
                .Select(l => new UserListDetailDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Visibility = l.Visibility,
                    Category = l.Category,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    RatingCount = l.RatingCount,
                    AverageRating = l.AverageRating,
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName,
                    },
                    Games = l.UserListGames.Select(ulg => new GameSummaryDto
                    {
                        Id = ulg.Game.Id,
                        RawgId = ulg.Game.RawgId,
                        Name = ulg.Game.Name,
                        Slug = ulg.Game.Slug,
                        CoverImage = ulg.Game.CoverImage,
                        BackgroundImage = ulg.Game.BackgroundImage,
                        Released = ulg.Game.Released,
                        Rating = ulg.Game.Rating,
                        Metacritic = ulg.Game.Metacritic,
                        GghubRating = ulg.Game.AverageRating,
                        GghubRatingCount = ulg.Game.RatingCount,
                        IgdbRating = ulg.Game.IgdbRating,
                        IgdbRatingCount = ulg.Game.IgdbRatingCount
                    }).ToList(),
                    IsFollowing = currentUserId.HasValue && listMeta.UserId != currentUserId.Value &&
                        _context.UserListFollows.Any(f => f.FollowedListId == listId && f.FollowerUserId == currentUserId.Value)
                })
                .FirstOrDefaultAsync();

            await _userDtoEnricher.EnrichAsync(detail?.Owner, currentUserId);

            return detail!;
        }

        public async Task<PaginatedResult<UserListPublicDto>> GetPublicListsAsync(ListQueryParams query, int? currentUserId)
        {
            // Istek listesi ve favoriler sistem listesidir; kendi sayfalarinda gorunur, kesfette degil.
            var baseQuery = _context.UserLists
                .WhereOwnerActive()
                .WhereNotBlockedWith(_context, currentUserId, l => l.UserId)
                .Where(l => l.Type == UserListType.Custom)
                .Where(l =>
                    l.Visibility == ListVisibilitySetting.Public ||
                    (currentUserId.HasValue &&
                     l.Visibility == ListVisibilitySetting.Followers &&
                     _context.Follows.Any(f => f.FollowerId == currentUserId.Value && f.FolloweeId == l.UserId))
                );

            if (!string.IsNullOrWhiteSpace(query.SearchTerm))
            {
                var searchTermLower = query.SearchTerm.ToLower();
                baseQuery = baseQuery.Where(l => l.Name.ToLower().Contains(searchTermLower) ||
                                                 (l.Description != null && l.Description.ToLower().Contains(searchTermLower)));
            }

            if (query.Category.HasValue && query.Category.Value != ListCategory.Other)
            {
                baseQuery = baseQuery.Where(l => l.Category == query.Category.Value);
            }

            if (query.FollowedByMe == true && currentUserId.HasValue)
            {
                baseQuery = baseQuery.Where(l =>
                    _context.Follows.Any(f => f.FollowerId == currentUserId.Value && f.FolloweeId == l.UserId)
                );
            }

            var totalCount = await baseQuery.CountAsync();

            // Select projection: Include/AsSplitQuery yerine tek sorgu
            var itemDtos = await baseQuery
                .OrderByDescending(l => l.UpdatedAt)
                .Skip((query.Page - 1) * query.PageSize)
                .Take(query.PageSize)
                .Select(l => new UserListPublicDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Category = l.Category,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    AverageRating = l.AverageRating,
                    RatingCount = l.RatingCount,
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName
                    },
                    Visibility = l.Visibility,
                    FirstGameImageUrls = l.UserListGames
                                         .OrderBy(ulg => ulg.AddedAt)
                                         .Select(ulg => ulg.Game.BackgroundImage)
                                         .Take(4)
                                         .ToList()
                })
                .ToListAsync();

            // IsFollowing eskiden satir basina korelasyonlu alt sorguydu; artik erisim bayragiyla
            // birlikte tek batch'te doluyor.
            await _userDtoEnricher.EnrichAsync(itemDtos.Select(i => i.Owner), currentUserId);

            return new PaginatedResult<UserListPublicDto>
            {
                Items = itemDtos,
                TotalCount = totalCount,
                Page = query.Page,
                PageSize = query.PageSize
            };
        }
        public async Task<PaginatedResult<UserListPublicDto>> GetFollowedListsByUserAsync(int targetUserId, int currentUserId, ListQueryParams queryParams)
        {
            // Baskasinin takip ettigi listeler profil icerigidir: ayni kapidan gecer (engel + profil
            // gorunurlugu), erisim yoksa diger profil sekmeleri gibi bos doner.
            if (targetUserId != currentUserId)
            {
                var target = await _context.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == targetUserId);
                if (target == null || !await ProfileContentAccess.CanViewContentAsync(_context, target, currentUserId))
                {
                    return new PaginatedResult<UserListPublicDto>
                    {
                        Items = new List<UserListPublicDto>(),
                        TotalCount = 0,
                        Page = queryParams.Page,
                        PageSize = queryParams.PageSize
                    };
                }
            }

            var followedListIdsQuery = _context.UserListFollows
                .Where(f => f.FollowerUserId == targetUserId)
                .Select(f => f.FollowedListId);

            var baseQuery = _context.UserLists
                .Where(l => followedListIdsQuery.Contains(l.Id))
                .Where(l => l.Type == UserListType.Custom)
                .WhereOwnerActive()
                // Engelden once takip edilmis liste satiri kalmis olabilir.
                .WhereNotBlockedWith(_context, currentUserId, l => l.UserId)
                .Where(l =>
                    l.Visibility == ListVisibilitySetting.Public ||
                    l.UserId == currentUserId ||
                    (l.Visibility == ListVisibilitySetting.Followers &&
                        _context.Follows.Any(f => f.FollowerId == currentUserId && f.FolloweeId == l.UserId))
                 );

            if (!string.IsNullOrWhiteSpace(queryParams.SearchTerm))
            {
                var searchTermLower = queryParams.SearchTerm.ToLower();
                baseQuery = baseQuery.Where(l => l.Name.ToLower().Contains(searchTermLower) ||
                                                 (l.Description != null && l.Description.ToLower().Contains(searchTermLower)));
            }
            if (queryParams.Category.HasValue && queryParams.Category.Value != ListCategory.Other)
            {
                baseQuery = baseQuery.Where(l => l.Category == queryParams.Category.Value);
            }

            var totalCount = await baseQuery.CountAsync();

            var itemDtos = await baseQuery
                .OrderByDescending(l => l.UpdatedAt)
                .Skip((queryParams.Page - 1) * queryParams.PageSize)
                .Take(queryParams.PageSize)
                .Select(l => new UserListPublicDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Category = l.Category,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    AverageRating = l.AverageRating,
                    RatingCount = l.RatingCount,
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName
                    },
                    Visibility = l.Visibility,
                    FirstGameImageUrls = l.UserListGames
                                        .OrderBy(ulg => ulg.AddedAt)
                                        .Select(ulg => ulg.Game.BackgroundImage)
                                        .Take(4)
                                        .ToList(),
                    IsFollowing = _context.UserListFollows.Any(f => f.FollowerUserId == currentUserId && f.FollowedListId == l.Id)
                })
                .ToListAsync();

            // Not: yukaridaki IsFollowing liste takibi (UserListFollows), asagidaki ise Owner'in
            // kullanici takibi. Ikisi farkli; yalnizca Owner'inki enricher'a devredildi.
            await _userDtoEnricher.EnrichAsync(itemDtos.Select(i => i.Owner), currentUserId);

            return new PaginatedResult<UserListPublicDto>
            {
                Items = itemDtos,
                TotalCount = totalCount,
                Page = queryParams.Page,
                PageSize = queryParams.PageSize
            };
        }


        public async Task<bool> RemoveGameFromListAsync(int listId, int rawgGameId, int userId)
        {
            var list = await _context.UserLists.FirstOrDefaultAsync(l => l.Id == listId);
            if (list == null || list.UserId != userId)
            {
                return false;
            }

            var game = await _context.Games.FirstOrDefaultAsync(g => g.RawgId == rawgGameId);
            if (game == null)
            {
                return false;
            }

            var userListGame = await _context.UserListGames
                .FirstOrDefaultAsync(ulg => ulg.UserListId == list.Id && ulg.GameId == game.Id);

            if (userListGame == null)
            {
                return false;
            }

            _context.UserListGames.Remove(userListGame);
            await _context.SaveChangesAsync();

            return true;
        }
        public async Task<bool> UpdateListAsync(int listId, UserListForUpdateDto dto, int userId)
        {
            var list = await _context.UserLists.FirstOrDefaultAsync(l => l.Id == listId);

            if (list == null)
            {
                throw new KeyNotFoundException(AppText.Get("lists.notFound"));
            }

            if (list.UserId != userId)
            {
                throw new UnauthorizedAccessException(AppText.Get("lists.permissionDenied"));
            }

            var nameExists = await _context.UserLists
                .AnyAsync(l => l.UserId == userId &&
                               l.Name.ToLower() == dto.Name.ToLower() &&
                               l.Id != listId);

            if (nameExists)
            {
                throw new InvalidOperationException(AppText.Get("lists.otherNameAlreadyExists"));
            }

            list.Name = dto.Name;
            list.Description = dto.Description;
            list.Visibility = dto.Visibility;
            list.Category = dto.Category;
            list.UpdatedAt = DateTime.UtcNow;

            return await _context.SaveChangesAsync() > 0;
        }
        public async Task<bool> DeleteListAsync(int listId, int userId)
        {
            var list = await _context.UserLists.FirstOrDefaultAsync(l => l.Id == listId);

            if (list == null)
            {
                throw new KeyNotFoundException(AppText.Get("lists.deleteNotFound"));
            }

            if (list.UserId != userId)
            {
                throw new UnauthorizedAccessException(AppText.Get("lists.permissionDenied"));
            }

            // Iki iliski Restrict (UserListFollow.FollowedList, PostMention.TargetList): takipcisi
            // olan ya da bir gonderide etiketlenmis liste silinince Postgres FK ihlali atiyordu.
            // Takipler listeyle birlikte gider; etiket satiri kalir, hedefi bosalir (istemci
            // cozumsuz etiketi duz metin basar). Hepsi tek SaveChanges, yani tek transaction.
            var follows = await _context.UserListFollows.Where(f => f.FollowedListId == listId).ToListAsync();
            _context.UserListFollows.RemoveRange(follows);

            var mentions = await _context.PostMentions.Where(m => m.TargetListId == listId).ToListAsync();
            foreach (var mention in mentions)
            {
                mention.TargetListId = null;
            }

            _context.UserLists.Remove(list);
            var result = await _context.SaveChangesAsync() > 0;

            if (result)
            {
                await _gamificationService.OnListDeletedAsync(userId, listId);
            }

            return result;
        }
        public async Task<bool> ToggleWishlistAsync(int userId, int rawgGameId)
        {
            var game = await _gameService.GetOrCreateGameByRawgIdAsync(rawgGameId);

            var wishlist = await _context.UserLists
                .FirstOrDefaultAsync(l => l.UserId == userId && l.Type == UserListType.Wishlist);

            if (wishlist == null)
            {
                wishlist = new UserList
                {
                    UserId = userId,
                    Name = AppText.Get("lists.defaultWishlistName"),
                    Description = AppText.Get("lists.defaultWishlistDescription"),
                    Category = ListCategory.Other,
                    Type = UserListType.Wishlist,
                    Visibility = ListVisibilitySetting.Private,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                await _context.UserLists.AddAsync(wishlist);
                await _context.SaveChangesAsync();
            }

            var existingItem = await _context.UserListGames
                .FirstOrDefaultAsync(ulg => ulg.UserListId == wishlist.Id && ulg.GameId == game.Id);

            if (existingItem != null)
            {
                _context.UserListGames.Remove(existingItem);
                await _context.SaveChangesAsync();
                return false; 
            }
            else
            {
                if (await _context.UserListGames.CountAsync(ulg => ulg.UserListId == wishlist.Id) >= MaxGamesPerList)
                {
                    throw new InvalidOperationException(AppText.Get("lists.gameLimit"));
                }

                await _context.UserListGames.AddAsync(new UserListGame
                {
                    UserListId = wishlist.Id,
                    GameId = game.Id,
                    AddedAt = DateTime.UtcNow
                });
                await _context.SaveChangesAsync();
                await _gamificationService.OnCollectionChangedAsync(userId);
                return true; 
            }
        }

        public async Task<bool> CheckWishlistStatusAsync(int userId, int gameId)
        {
            var wishlist = await _context.UserLists
                .FirstOrDefaultAsync(l => l.UserId == userId && l.Type == UserListType.Wishlist);

            if (wishlist == null) return false;

            return await _context.UserListGames
                .AnyAsync(ulg => ulg.UserListId == wishlist.Id && ulg.GameId == gameId);
        }

        public async Task<UserListDetailDto?> GetWishlistForUserAsync(int userId)
        {
            var wishlist = await _context.UserLists
                .Where(l => l.UserId == userId && l.Type == UserListType.Wishlist)
                .Select(l => new UserListDetailDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Visibility = l.Visibility,
                    Category = l.Category,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    RatingCount = l.RatingCount,
                    AverageRating = l.AverageRating,
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName,
                    },
                    Games = l.UserListGames.Select(ulg => new GameSummaryDto
                    {
                        Id = ulg.Game.Id,
                        RawgId = ulg.Game.RawgId,
                        Name = ulg.Game.Name,
                        Slug = ulg.Game.Slug,
                        CoverImage = ulg.Game.CoverImage,
                        BackgroundImage = ulg.Game.BackgroundImage,
                        Released = ulg.Game.Released,
                        Rating = ulg.Game.Rating,
                        Metacritic = ulg.Game.Metacritic,
                        GghubRating = ulg.Game.AverageRating,
                        GghubRatingCount = ulg.Game.RatingCount,
                        IgdbRating = ulg.Game.IgdbRating,
                        IgdbRatingCount = ulg.Game.IgdbRatingCount
                    }).ToList(),
                    IsFollowing = false
                })
                .FirstOrDefaultAsync();

            await _userDtoEnricher.EnrichAsync(wishlist?.Owner, userId);

            return wishlist;
        }
        public async Task<IEnumerable<UserListDto>> GetListsByUsernameAsync(string username, int? currentUserId)
        {
            var targetUser = await ProfileContentAccess.GetViewableUserAsync(_context, username, currentUserId);
            if (targetUser == null) return Enumerable.Empty<UserListDto>();

            var query = _context.UserLists
                .AsNoTracking()
                .Where(l => l.UserId == targetUser.Id)
                .Where(l => l.Type != UserListType.Wishlist && l.Type != UserListType.Favorites);

            if (currentUserId != targetUser.Id)
            {
                var isFollowing = currentUserId.HasValue &&
                                  await _context.Follows.AnyAsync(f => f.FollowerId == currentUserId && f.FolloweeId == targetUser.Id);

                query = query.Where(l =>
                    l.Visibility == ListVisibilitySetting.Public ||
                    (l.Visibility == ListVisibilitySetting.Followers && isFollowing)
                );
            }

            var listDtos = await query
                .OrderByDescending(l => l.UpdatedAt)
                .Select(l => new UserListDto
                {
                    Id = l.Id,
                    Name = l.Name,
                    Description = l.Description,
                    Visibility = l.Visibility,
                    Category = l.Category,
                    AverageRating = l.AverageRating,
                    RatingCount = l.RatingCount,
                    CreatedAt = l.CreatedAt,
                    UpdatedAt = l.UpdatedAt,
                    GameCount = l.UserListGames.Count(),
                    FollowerCount = l.Followers.Count(),
                    Owner = new UserDto
                    {
                        Id = l.User.Id,
                        Username = l.User.Username,
                        ProfileImageUrl = l.User.ProfileImageUrl,
                        FirstName = l.User.FirstName,
                        LastName = l.User.LastName
                    },
                    Type = (int)l.Type,
                    PreviewGames = l.UserListGames
                        .OrderBy(ulg => ulg.AddedAt)
                        .Select(ulg => new ListGamePreviewDto
                        {
                            Id = ulg.Game.Id,
                            RawgId = ulg.Game.RawgId,
                            Name = ulg.Game.Name,
                            Slug = ulg.Game.Slug,
                            CoverImage = ulg.Game.CoverImage ?? ulg.Game.BackgroundImage
                        })
                        .Take(5)
                        .ToList()
                })
                .ToListAsync();

            await _userDtoEnricher.EnrichAsync(listDtos.Select(l => l.Owner), currentUserId);

            return listDtos;
        }
        public async Task<bool> ToggleFavoriteAsync(int userId, int rawgGameId)
        {
            var game = await _gameService.GetOrCreateGameByRawgIdAsync(rawgGameId);

            var favoritesList = await _context.UserLists
                .Include(l => l.UserListGames)
                .FirstOrDefaultAsync(l => l.UserId == userId && l.Type == UserListType.Favorites);

            if (favoritesList == null)
            {
                favoritesList = new UserList
                {
                    UserId = userId,
                    Name = AppText.Get("lists.defaultFavoritesName"),
                    Description = AppText.Get("lists.defaultFavoritesDescription"),
                    Category = ListCategory.Other,
                    Type = UserListType.Favorites,
                    // Favoriler profil vitrininde ayri uctan gorunur; liste olarak gizli dogar.
                    Visibility = ListVisibilitySetting.Private,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                };
                await _context.UserLists.AddAsync(favoritesList);
                await _context.SaveChangesAsync();
            }

            var existingItem = favoritesList.UserListGames
                .FirstOrDefault(ulg => ulg.GameId == game.Id);

            if (existingItem != null)
            {
                _context.UserListGames.Remove(existingItem);
                await _context.SaveChangesAsync();
                return false; 
            }
            else
            {
                if (favoritesList.UserListGames.Count >= 5)
                {
                    throw new InvalidOperationException(AppText.Get("lists.favoritesLimit"));
                }

                await _context.UserListGames.AddAsync(new UserListGame
                {
                    UserListId = favoritesList.Id,
                    GameId = game.Id,
                    AddedAt = DateTime.UtcNow
                });
                await _context.SaveChangesAsync();
                await _gamificationService.OnCollectionChangedAsync(userId);
                return true;
            }
        }

        public async Task<bool> CheckFavoriteStatusAsync(int userId, int rawgGameId)
        {
            return await _context.UserListGames
                .AnyAsync(ulg => ulg.UserList.UserId == userId
                    && ulg.UserList.Type == UserListType.Favorites
                    && ulg.Game.RawgId == rawgGameId);
        }

        public async Task<UserListDto?> GetFavoritesListByUsernameAsync(string username, int? currentUserId)
        {
            var targetUser = await ProfileContentAccess.GetViewableUserAsync(_context, username, currentUserId);
            if (targetUser == null) return null;

            var favList = await _context.UserLists
                .AsNoTracking()
                .Where(l => l.UserId == targetUser.Id && l.Type == UserListType.Favorites)
                .Include(l => l.UserListGames).ThenInclude(ulg => ulg.Game)
                .FirstOrDefaultAsync();

            if (favList == null) return null;

            return new UserListDto
            {
                Id = favList.Id,
                Name = favList.Name,
                Type = (int)favList.Type,
                PreviewGames = favList.UserListGames
                    .OrderBy(ulg => ulg.AddedAt)
                    .Select(ulg => new ListGamePreviewDto
                    {
                        Id = ulg.Game.Id,
                        RawgId = ulg.Game.RawgId,
                        Name = ulg.Game.Name,
                        Slug = ulg.Game.Slug,
                        CoverImage = ulg.Game.CoverImage ?? ulg.Game.BackgroundImage
                    })
                    .Take(5)
                    .ToList()
            };
        }
    }
}
