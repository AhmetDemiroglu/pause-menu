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
    public class SocialService : ISocialService
    {
        private readonly GGHubDbContext _context;
        private readonly INotificationService _notificationService;
        private readonly IGamificationService _gamificationService;
        private readonly IHubNotificationService _hubNotificationService;
        private readonly IPushNotificationService _pushNotificationService;
        private readonly IUserSuggestionService _userSuggestionService;
        private readonly IUserDtoEnricher _userDtoEnricher;
        private readonly INotificationPreferenceService _notificationPreferenceService;
        private readonly IAiInteractionPolicy _aiPolicy;
        private readonly IAiAgentEvents _aiEvents;
        public SocialService(GGHubDbContext context, INotificationService notificationService, IGamificationService gamificationService, IHubNotificationService hubNotificationService, IPushNotificationService pushNotificationService, IUserSuggestionService userSuggestionService, IUserDtoEnricher userDtoEnricher, INotificationPreferenceService notificationPreferenceService, IAiInteractionPolicy aiPolicy, IAiAgentEvents aiEvents)
        {
            _aiPolicy = aiPolicy;
            _aiEvents = aiEvents;
            _context = context;
            _notificationService = notificationService;
            _gamificationService = gamificationService;
            _hubNotificationService = hubNotificationService;
            _pushNotificationService = pushNotificationService;
            _userSuggestionService = userSuggestionService;
            _userDtoEnricher = userDtoEnricher;
            _notificationPreferenceService = notificationPreferenceService;
        }
        public async Task<bool> FollowUserAsync(int followerId, string followeeUsername)
        {
            var followee = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(followeeUsername) && !u.IsDeleted);
            if (followee == null || followee.Id == followerId) return false;

            if (await _context.AreBlockedAsync(followerId, followee.Id)) return false;

            var alreadyFollowing = await _context.Follows.AnyAsync(f => f.FollowerId == followerId && f.FolloweeId == followee.Id);
            if (alreadyFollowing) return true;

            // Bir insanin botu takip etmesi de etkilesim sayilir (Ahmet karari, 28 Eyl 2026): riza
            // yoksa 403 ai_consent_required, istemci onay penceresini acip istegi tekrarlar.
            // Takip eden bot ise kontrol kendiliginden gecer.
            if (followee.IsAiAgent)
            {
                await _aiPolicy.EnsureCanWriteToAgentsAsync(followerId);
            }

            // Bot yalnizca baska bir botu ya da AI etkilesimine riza vermis UYGUN kullaniciyi takip
            // edebilir (DOB, 18+, onay, takip izni).
            if (!followee.IsAiAgent &&
                await _context.Users.AnyAsync(u => u.Id == followerId && u.IsAiAgent) &&
                !await _aiPolicy.CanFollowAsync(followee.Id))
            {
                return false;
            }

            var follow = new Follow
            {
                FollowerId = followerId,
                FolloweeId = followee.Id,
                CreatedAt = DateTime.UtcNow
            };
            await _context.Follows.AddAsync(follow);
            var success = await _context.SaveChangesAsync() > 0;

            if (success)
            {
                var follower = await _context.Users.FindAsync(followerId);
                if (follower != null)
                {
                    await _notificationService.CreateNotificationAsync(
                        followee.Id,
                        NotificationType.Follow,
                        "social.followNotification",
                        link: $"/profiles/{follower.Username}",
                        actorUserId: followerId);

                    await _gamificationService.OnFollowedAsync(followerId, followee.Id);
                }

                _userSuggestionService.InvalidateSuggestions(followerId);
                _userSuggestionService.InvalidateSuggestions(followee.Id);
            }
            return success;
        }
        public async Task<bool> UnfollowUserAsync(int followerId, string followeeUsername)
        {
            var followee = await _context.Users.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(followeeUsername));
            if (followee == null) return false;

            var follow = await _context.Follows.FirstOrDefaultAsync(f => f.FollowerId == followerId && f.FolloweeId == followee.Id);
            if (follow == null) return false; 

            _context.Follows.Remove(follow);

            var success = await _context.SaveChangesAsync() > 0;

            if (success)
            {
                await _gamificationService.OnUnfollowedAsync(followerId, followee.Id);
                _userSuggestionService.InvalidateSuggestions(followerId);
            }

            return success;
        }
        public async Task<bool> FollowListAsync(int userId, int listId)
        {
            var listToFollow = await _context.UserLists.FirstOrDefaultAsync(l => l.Id == listId);
            if (listToFollow == null || listToFollow.UserId == userId) return false;
            if (listToFollow.Type != UserListType.Custom) return false;

            // Engel iki yonlu keser: goremedigin liste takip edilmez, sahibine bildirim gitmez.
            if (await _context.AreBlockedAsync(userId, listToFollow.UserId)) return false;

            if (listToFollow.Visibility == ListVisibilitySetting.Private) return false;

            if (listToFollow.Visibility == ListVisibilitySetting.Followers)
            {
                var isFollowingOwner = await _context.Follows
                    .AnyAsync(f => f.FollowerId == userId && f.FolloweeId == listToFollow.UserId);

                if (!isFollowingOwner) return false;
            }
            var alreadyFollowing = await _context.UserListFollows.AnyAsync(f => f.FollowerUserId == userId && f.FollowedListId == listId);
            if (alreadyFollowing) return true;

            var follow = new UserListFollow { FollowerUserId = userId, FollowedListId = listId };
            await _context.UserListFollows.AddAsync(follow);
            var success = await _context.SaveChangesAsync() > 0;

            if (success)
            {
                await _notificationService.CreateNotificationAsync(
                    listToFollow.UserId,
                    NotificationType.ListFollow,
                    "social.listFollowNotification",
                    new Dictionary<string, string> { ["listName"] = listToFollow.Name },
                    $"/lists/{listToFollow.Id}",
                    userId);
                await _gamificationService.OnListFollowedAsync(listToFollow.UserId);
            }
            return success;
        }

        public async Task<bool> UnfollowListAsync(int userId, int listId)
        {
            var follow = await _context.UserListFollows.FirstOrDefaultAsync(f => f.FollowerUserId == userId && f.FollowedListId == listId);
            if (follow == null) return false;

            _context.UserListFollows.Remove(follow);
            return await _context.SaveChangesAsync() > 0;
        }
        private const int MaxFollowListSize = 1000;

        public async Task<IEnumerable<UserDto>> GetFollowersAsync(string username, int? currentUserId = null)
        {
            var user = await ProfileContentAccess.GetViewableUserAsync(_context, username, currentUserId);
            if (user == null) return Enumerable.Empty<UserDto>();

            // Yalniz gereken kolonlar ve tavan: uc anonim, eskiden tum User satirlari (sifre ozeti dahil)
            // sinirsiz yukleniyordu. En yeni 1000 takip; istemciler diziyi oldugu gibi kullanir.
            var followers = await _context.Follows
                .AsNoTracking()
                .Where(f => f.FolloweeId == user.Id && !f.Follower.IsDeleted)
                // Ucuncu kisinin listesinde bile engelli taraf gorunmez.
                .WhereNotBlockedWith(_context, currentUserId, f => f.FollowerId)
                .OrderByDescending(f => f.CreatedAt)
                .Take(MaxFollowListSize)
                .Select(f => new
                {
                    Follower = new
                    {
                        f.Follower.Id,
                        f.Follower.Username,
                        f.Follower.ProfileImageUrl,
                        f.Follower.FirstName,
                        f.Follower.LastName,
                        f.Follower.IsAiAgent,
                        f.Follower.ProfileVisibility,
                    }
                })
                .ToListAsync();

            var followerIds = followers.Select(f => f.Follower.Id).ToList();

            // Batch: current user'ın takip ettiği kişileri tek sorguda al
            var followingSet = currentUserId.HasValue
                ? (await _context.Follows
                    .Where(f => f.FollowerId == currentUserId.Value && followerIds.Contains(f.FolloweeId))
                    .Select(f => f.FolloweeId)
                    .ToListAsync()).ToHashSet()
                : new HashSet<int>();

            var result = followers.Select(follow => new UserDto
            {
                Id = follow.Follower.Id,
                Username = follow.Follower.Username,
                ProfileImageUrl = follow.Follower.ProfileImageUrl,
                FirstName = follow.Follower.FirstName,
                LastName = follow.Follower.LastName,
                IsAiAgent = follow.Follower.IsAiAgent,
                IsFollowing = followingSet.Contains(follow.Follower.Id),
                IsProfileAccessible = ProfileAccess.CanView(
                    follow.Follower.ProfileVisibility,
                    follow.Follower.Id,
                    currentUserId,
                    followingSet.Contains(follow.Follower.Id))
            }).ToList();

            return result;
        }

        public async Task<IEnumerable<UserDto>> GetFollowingAsync(string username, int? currentUserId = null)
        {
            var user = await ProfileContentAccess.GetViewableUserAsync(_context, username, currentUserId);
            if (user == null) return Enumerable.Empty<UserDto>();

            // Yalniz gereken kolonlar ve tavan: uc anonim, eskiden tum User satirlari (sifre ozeti dahil)
            // sinirsiz yukleniyordu. En yeni 1000 takip; istemciler diziyi oldugu gibi kullanir.
            var following = await _context.Follows
                .AsNoTracking()
                .Where(f => f.FollowerId == user.Id && !f.Followee.IsDeleted)
                .WhereNotBlockedWith(_context, currentUserId, f => f.FolloweeId)
                .OrderByDescending(f => f.CreatedAt)
                .Take(MaxFollowListSize)
                .Select(f => new
                {
                    Followee = new
                    {
                        f.Followee.Id,
                        f.Followee.Username,
                        f.Followee.ProfileImageUrl,
                        f.Followee.FirstName,
                        f.Followee.LastName,
                        f.Followee.IsAiAgent,
                        f.Followee.ProfileVisibility,
                    }
                })
                .ToListAsync();

            var followeeIds = following.Select(f => f.Followee.Id).ToList();

            // Batch: current user'ın takip ettiği kişileri tek sorguda al
            var followingSet = currentUserId.HasValue
                ? (await _context.Follows
                    .Where(f => f.FollowerId == currentUserId.Value && followeeIds.Contains(f.FolloweeId))
                    .Select(f => f.FolloweeId)
                    .ToListAsync()).ToHashSet()
                : new HashSet<int>();

            var result = following.Select(follow => new UserDto
            {
                Id = follow.Followee.Id,
                Username = follow.Followee.Username,
                ProfileImageUrl = follow.Followee.ProfileImageUrl,
                FirstName = follow.Followee.FirstName,
                LastName = follow.Followee.LastName,
                IsAiAgent = follow.Followee.IsAiAgent,
                IsFollowing = followingSet.Contains(follow.Followee.Id),
                IsProfileAccessible = ProfileAccess.CanView(
                    follow.Followee.ProfileVisibility,
                    follow.Followee.Id,
                    currentUserId,
                    followingSet.Contains(follow.Followee.Id))
            }).ToList();

            return result;
        }
        public async Task<MessageDto?> SendMessageAsync(int senderId, MessageForCreationDto messageDto)
        {
            var recipient = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(messageDto.RecipientUsername));
            if (recipient == null || recipient.IsDeleted) return null;

            var state = await MessageStateAsync(senderId, recipient);
            if (state is MessagePartnerStates.BlockedByMe or MessagePartnerStates.BlockedMe)
            {
                throw new InvalidOperationException(AppText.Get("messages.cannotMessageBlockedUser"));
            }

            if (senderId == recipient.Id)
            {
                throw new InvalidOperationException(AppText.Get("messages.cannotMessageSelf"));
            }

            if (state == MessagePartnerStates.NotAccepting)
                throw new InvalidOperationException(AppText.Get("messages.userNotAcceptingMessages"));

            // AI botlari: botla yazismanin iki yonu de AiInteractionPolicy'ye tabi (DOB, 18+, ayar).
            // Bot bota yazmaz. Kural sunucuda; istemcideki pasif buton yalnizca kolaylik.
            var senderIsAgent = await _context.Users.AnyAsync(u => u.Id == senderId && u.IsAiAgent);
            if (senderIsAgent && recipient.IsAiAgent)
                throw new InvalidOperationException(AppText.Get("messages.aiRecipientUnavailable"));
            if (senderIsAgent && !await _aiPolicy.CanMessageAsync(recipient.Id, userInitiated: true))
                throw new InvalidOperationException(AppText.Get("messages.aiRecipientUnavailable"));
            // Insan -> bot: acik riza sart. Uygun degilse 403 ai_consent_required; istemci onay
            // penceresini acip ayni istegi tekrarlar.
            if (recipient.IsAiAgent)
            {
                await _aiPolicy.EnsureCanWriteToAgentsAsync(senderId);
                await _aiPolicy.EnsureMessagesNotOffAsync(senderId);
            }

            if (state == MessagePartnerStates.FollowingOnly)
                throw new InvalidOperationException(AppText.Get("messages.followingOnly"));

            var message = new Message
            {
                SenderId = senderId,
                RecipientId = recipient.Id,
                Content = messageDto.Content
            };

            await _context.Messages.AddAsync(message);
            await _context.SaveChangesAsync();

            var sender = await _context.Users.FindAsync(senderId);

            var result = new MessageDto
            {
                Id = message.Id,
                SenderId = senderId,
                SenderUsername = sender!.Username,
                SenderProfileImageUrl = sender.ProfileImageUrl,
                RecipientId = recipient.Id,
                RecipientUsername = recipient.Username,
                RecipientProfileImageUrl = recipient.ProfileImageUrl,
                Content = message.Content,
                SentAt = message.SentAt,
                ReadAt = message.ReadAt
            };

            // Push real-time events to recipient
            await _hubNotificationService.SendMessageAsync(recipient.Id, result);

            // OS-level push for the new message (delivered when the app is backgrounded/closed). Best-effort.
            //
            // Mesaj push'u NotificationService'ten GECMIYOR (bir Notification satiri uretmez,
            // konusma listesi ve okunmamis sayaci kendi olaylariyla yurur), bu yuzden tip bazli
            // tercih burada ayrica soruluyor. Kapatan kullanici mesajlari uygulama icinde gormeye
            // devam eder; kesilen yalnizca telefona dusen bildirim.
            if (await _notificationPreferenceService.IsEnabledAsync(recipient.Id, NotificationType.Message))
            {
                await _pushNotificationService.SendToUserAsync(recipient.Id, sender!.Username, message.Content, $"/messages/{sender.Username}");
            }

            // Update unread message count for recipient
            var recipientUnreadCount = await GetUnreadMessageCountAsync(recipient.Id);
            await _hubNotificationService.UpdateUnreadMessageCountAsync(recipient.Id, recipientUnreadCount);

            // Update conversation list for both sender and recipient
            var senderConversation = new ConversationDto
            {
                PartnerId = recipient.Id,
                PartnerUsername = recipient.Username,
                PartnerProfileImageUrl = recipient.ProfileImageUrl,
                Partner = ToPartnerDto(recipient),
                LastMessage = message.Content,
                LastMessageSentAt = message.SentAt,
                UnreadCount = 0
            };
            await _userDtoEnricher.EnrichAsync(senderConversation.Partner, senderId);
            await _hubNotificationService.UpdateConversationAsync(senderId, senderConversation);

            // Alici botsa motor icin yanit gorevi (best-effort, istisna firlatmaz).
            if (recipient.IsAiAgent)
            {
                await _aiEvents.OnDirectMessageAsync(senderId, recipient.Id, message.Id);
            }

            var recipientConversation = new ConversationDto
            {
                PartnerId = senderId,
                PartnerUsername = sender.Username,
                PartnerProfileImageUrl = sender.ProfileImageUrl,
                Partner = ToPartnerDto(sender),
                LastMessage = message.Content,
                LastMessageSentAt = message.SentAt,
                UnreadCount = recipientUnreadCount
            };
            await _userDtoEnricher.EnrichAsync(recipientConversation.Partner, recipient.Id);
            await _hubNotificationService.UpdateConversationAsync(recipient.Id, recipientConversation);

            return result;
        }
        /// <summary>
        /// Bu kullanici karsi tarafa simdi yazabilir mi. Gonderim (SendMessageAsync) ve sohbet ekrani
        /// (GetMessagePartnerAsync) ayni karari buradan alir. AI rizasi ayrica denetlenir.
        /// </summary>
        private async Task<string> MessageStateAsync(int userId, User partner)
        {
            if (await IsBlockedByMeAsync(userId, partner.Id)) return MessagePartnerStates.BlockedByMe;
            if (await IsBlockingMeAsync(userId, partner.Id)) return MessagePartnerStates.BlockedMe;

            return partner.MessageSetting switch
            {
                Core.Enums.MessagePrivacySetting.None => MessagePartnerStates.NotAccepting,
                Core.Enums.MessagePrivacySetting.Following when !await _context.Follows
                    .AnyAsync(f => f.FollowerId == partner.Id && f.FolloweeId == userId) => MessagePartnerStates.FollowingOnly,
                _ => MessagePartnerStates.Open
            };
        }

        public async Task<MessagePartnerDto> GetMessagePartnerAsync(int userId, string partnerUsername)
        {
            var partner = await _context.Users.AsNoTracking()
                .FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(partnerUsername));
            if (partner == null || partner.IsDeleted) return new MessagePartnerDto { State = MessagePartnerStates.Unavailable };

            var dto = new MessagePartnerDto
            {
                Partner = ToPartnerDto(partner),
                State = await MessageStateAsync(userId, partner),
                AiInteractionBlockReason = partner.IsAiAgent ? await _aiPolicy.GetBlockReasonAsync(userId) : null
            };
            await _userDtoEnricher.EnrichAsync(dto.Partner, userId);
            return dto;
        }

        /// <summary>Konusma satirindaki karsi taraf. IsFollowing/IsProfileAccessible enricher ile dolar.</summary>
        private static UserDto ToPartnerDto(User user) => new UserDto
        {
            Id = user.Id,
            Username = user.Username,
            ProfileImageUrl = user.ProfileImageUrl,
            FirstName = user.FirstName,
            LastName = user.LastName,
            IsAiAgent = user.IsAiAgent
        };

        public async Task<IEnumerable<ConversationDto>> GetConversationsAsync(int userId)
        {
            // DB tarafında gruplama, tüm mesajları belleğe çekmek yerine
            var conversations = await _context.Messages
                .Where(m => (m.SenderId == userId && !m.SenderDeleted) ||
                            (m.RecipientId == userId && !m.RecipientDeleted))
                // Hesabini silenle olan konusma listeden duser: karsida yazilacak kimse yok, sohbet de acilmaz.
                .Where(m => m.SenderId == userId ? !m.Recipient.IsDeleted : !m.Sender.IsDeleted)
                .GroupBy(m => m.SenderId == userId ? m.RecipientId : m.SenderId)
                .Select(g => new ConversationDto
                {
                    PartnerId = g.Key,
                    PartnerUsername = _context.Users.Where(u => u.Id == g.Key).Select(u => u.Username).FirstOrDefault() ?? "",
                    PartnerProfileImageUrl = _context.Users.Where(u => u.Id == g.Key).Select(u => u.ProfileImageUrl).FirstOrDefault(),
                    Partner = _context.Users.Where(u => u.Id == g.Key).Select(u => new UserDto
                    {
                        Id = u.Id,
                        Username = u.Username,
                        ProfileImageUrl = u.ProfileImageUrl,
                        FirstName = u.FirstName,
                        LastName = u.LastName
                    }).FirstOrDefault(),
                    LastMessage = g.OrderByDescending(m => m.SentAt).Select(m => m.Content).FirstOrDefault() ?? "",
                    LastMessageSentAt = g.Max(m => m.SentAt),
                    UnreadCount = g.Count(m => m.RecipientId == userId && m.ReadAt == null)
                })
                .OrderByDescending(c => c.LastMessageSentAt)
                .ToListAsync();

            await _userDtoEnricher.EnrichAsync(conversations.Select(c => c.Partner), userId);

            return conversations;
        }
        public async Task<IEnumerable<MessageDto>> GetMessageThreadAsync(int userId, string partnerUsername)
        {
            var partner = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(partnerUsername));
            if (partner == null || partner.IsDeleted)
            {
                throw new KeyNotFoundException(AppText.Get("messages.threadUserNotFound"));
            }

            var messages = await _context.Messages
                .Where(m => (m.RecipientId == userId && m.SenderId == partner.Id) ||
                            (m.RecipientId == partner.Id && m.SenderId == userId))
                .OrderByDescending(m => m.SentAt)
                .Select(m => new MessageDto 
                {
                    Id = m.Id,
                    SenderId = m.SenderId,
                    SenderUsername = m.Sender.Username,
                    SenderProfileImageUrl = m.Sender.ProfileImageUrl,
                    RecipientId = m.RecipientId,
                    RecipientUsername = m.Recipient.Username,
                    RecipientProfileImageUrl = m.Recipient.ProfileImageUrl,
                    Sender = new UserDto
                    {
                        Id = m.Sender.Id,
                        Username = m.Sender.Username,
                        ProfileImageUrl = m.Sender.ProfileImageUrl,
                        FirstName = m.Sender.FirstName,
                        LastName = m.Sender.LastName
                    },
                    Recipient = new UserDto
                    {
                        Id = m.Recipient.Id,
                        Username = m.Recipient.Username,
                        ProfileImageUrl = m.Recipient.ProfileImageUrl,
                        FirstName = m.Recipient.FirstName,
                        LastName = m.Recipient.LastName
                    },
                    Content = m.Content,
                    ReadAt = m.ReadAt,
                    SentAt = m.SentAt
                })
                .ToListAsync();

            // Engelden sonra gecmis okunabilir kalir (konusma listesi de oyle) ama okuma bilgisi karsiya
            // gecmez: ne canli "okundu" olayi gider ne de sonradan acilan sohbette cift tik gorunur. Engel
            // aninda zaten okunmus mesajlarin tiki durur.
            var blockedSince = await _context.UserBlocks.AsNoTracking()
                .Where(b => (b.BlockerId == userId && b.BlockedId == partner.Id) ||
                            (b.BlockerId == partner.Id && b.BlockedId == userId))
                .MinAsync(b => (DateTime?)b.BlockedAt);
            if (blockedSince.HasValue)
            {
                foreach (var mine in messages.Where(m => m.SenderId == userId && m.ReadAt >= blockedSince))
                {
                    mine.ReadAt = null;
                }
            }

            // Thread'de yalnizca iki kisi var; enricher distinct id uzerinden calistigi icin
            // mesaj sayisindan bagimsiz olarak tek batch atilir.
            await _userDtoEnricher.EnrichAsync(
                messages.Select(m => m.Sender).Concat(messages.Select(m => m.Recipient)),
                userId);

            var unreadMessages = await _context.Messages
                .Where(m => m.RecipientId == userId && m.SenderId == partner.Id && m.ReadAt == null)
                .ToListAsync();

            if (unreadMessages.Any())
            {
                var now = DateTime.UtcNow;
                foreach (var message in unreadMessages)
                {
                    message.ReadAt = now;
                }
                await _context.SaveChangesAsync();

                // Yaniti self-tutarli yap: yeni okunanlarin ReadAt'i donen listede de dolsun
                // (projeksiyon guncellemeden once yapildigi icin bunlar aksi halde null donuyordu).
                var readIds = unreadMessages.Select(m => m.Id).ToHashSet();
                foreach (var dto in messages.Where(d => readIds.Contains(d.Id)))
                {
                    dto.ReadAt = now;
                }

                // Notify the sender that their messages have been read
                var reader = blockedSince.HasValue ? null : await _context.Users.FindAsync(userId);
                if (reader != null)
                {
                    await _hubNotificationService.MessageReadAsync(partner.Id, reader.Username);
                }

                // Update unread message count for the reader
                var readerUnreadCount = await GetUnreadMessageCountAsync(userId);
                await _hubNotificationService.UpdateUnreadMessageCountAsync(userId, readerUnreadCount);

                // Okuyucunun konusma listesindeki per-konusma rozeti aninda sifirlansin.
                // Gonderim yolu (SendMessageAsync) iki tarafa da ConversationUpdated atarken,
                // okuma yolu okuyucuya hic atmiyordu -> rozet bayatliyordu.
                var latest = messages.FirstOrDefault();
                if (latest != null)
                {
                    var readerConversation = new ConversationDto
                    {
                        PartnerId = partner.Id,
                        PartnerUsername = partner.Username,
                        PartnerProfileImageUrl = partner.ProfileImageUrl,
                        LastMessage = latest.Content,
                        LastMessageSentAt = latest.SentAt,
                        UnreadCount = 0
                    };
                    await _hubNotificationService.UpdateConversationAsync(userId, readerConversation);
                }
            }

            return messages;
        }
        public async Task<bool> BlockUserAsync(int blockerId, string blockedUsername)
        {
            var blockedUser = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(blockedUsername));
            if (blockedUser == null || blockedUser.IsDeleted || blockedUser.Id == blockerId) return false;

            var alreadyBlocked = await _context.UserBlocks.AnyAsync(b => b.BlockerId == blockerId && b.BlockedId == blockedUser.Id);
            if (alreadyBlocked) return true;

            var followingLink = await _context.Follows
                .FirstOrDefaultAsync(f => f.FollowerId == blockerId && f.FolloweeId == blockedUser.Id);
            if (followingLink != null) _context.Follows.Remove(followingLink);

            var followerLink = await _context.Follows
                .FirstOrDefaultAsync(f => f.FollowerId == blockedUser.Id && f.FolloweeId == blockerId);
            if (followerLink != null) _context.Follows.Remove(followerLink);

            // Liste takipleri de kopar: kalsaydi liste sahibi oyun ekledikce bildirim uretmeye calisir,
            // "takip ettigim listeler" acilamayan bir liste tasirdi.
            _context.UserListFollows.RemoveRange(await _context.UserListFollows
                .Where(f => (f.FollowerUserId == blockerId && f.FollowedList.UserId == blockedUser.Id) ||
                            (f.FollowerUserId == blockedUser.Id && f.FollowedList.UserId == blockerId))
                .ToListAsync());

            var block = new UserBlock { BlockerId = blockerId, BlockedId = blockedUser.Id };
            await _context.UserBlocks.AddAsync(block);
            var saved = await _context.SaveChangesAsync() > 0;

            // Engelleme takipleri siler: takipten cikma gibi XP'si de geri alinir.
            if (saved)
            {
                if (followingLink != null) await _gamificationService.OnUnfollowedAsync(blockerId, blockedUser.Id);
                if (followerLink != null) await _gamificationService.OnUnfollowedAsync(blockedUser.Id, blockerId);
                await RefreshAfterBlockChangeAsync(blockerId, blockedUser.Id);
            }
            return saved;
        }

        /// <summary>
        /// Engel konunca ya da kalkinca iki tarafin da izleyiciye ozel onbellekleri dusurulur (kisi
        /// onerileri 10 dk bellekte kaliyor) ve zil rozeti tazelenir: engelli aktorun bildirimleri listeden
        /// suzuldugu icin eski sayi yanlis kalirdi. Karsi tarafa giden tek sey kendi sayaci, kimden
        /// geldigi belli degil.
        /// </summary>
        private async Task RefreshAfterBlockChangeAsync(int userA, int userB)
        {
            foreach (var userId in new[] { userA, userB })
            {
                _userSuggestionService.InvalidateSuggestions(userId);
                await _hubNotificationService.UpdateUnreadNotificationCountAsync(
                    userId, await _notificationService.GetUnreadCountAsync(userId));
            }
        }

        public async Task<bool> UnblockUserAsync(int blockerId, string blockedUsername)
        {
            var blockedUser = await _context.Users.FirstOrDefaultAsync(u => u.UsernameNormalized == UsernameNormalizer.Normalize(blockedUsername));
            if (blockedUser == null) return false;

            var block = await _context.UserBlocks.FirstOrDefaultAsync(b => b.BlockerId == blockerId && b.BlockedId == blockedUser.Id);
            if (block == null) return false;

            _context.UserBlocks.Remove(block);
            var saved = await _context.SaveChangesAsync() > 0;
            if (saved) await RefreshAfterBlockChangeAsync(blockerId, blockedUser.Id);
            return saved;
        }

        public async Task<IEnumerable<BlockedUserDto>> GetBlockedUsersAsync(int userId)
        {
            var blockedUsers = await _context.UserBlocks
                .Where(b => b.BlockerId == userId && !b.Blocked.IsDeleted)
                .Include(b => b.Blocked)
                .OrderByDescending(b => b.BlockedAt)
                .Select(b => new BlockedUserDto
                {
                    Id = b.Blocked.Id,
                    Username = b.Blocked.Username,
                    ProfileImageUrl = b.Blocked.ProfileImageUrl,
                    FirstName = b.Blocked.FirstName,
                    LastName = b.Blocked.LastName,
                    BlockedAt = b.BlockedAt
                })
                .ToListAsync();

            return blockedUsers;
        }

        public async Task<bool> IsBlockedByMeAsync(int userId, int targetUserId)
        {
            return await _context.UserBlocks
                .AnyAsync(b => b.BlockerId == userId && b.BlockedId == targetUserId);
        }

        public async Task<bool> IsBlockingMeAsync(int userId, int targetUserId)
        {
            return await _context.UserBlocks
                .AnyAsync(b => b.BlockerId == targetUserId && b.BlockedId == userId);
        }
        public async Task<int> GetUnreadMessageCountAsync(int userId)
        {
            return await _context.Messages
                // Silinen hesabin konusmasi listede yok; okunmamis mesaji rozette asili kalmasin.
                .Where(m => m.RecipientId == userId && m.ReadAt == null && !m.RecipientDeleted && !m.Sender.IsDeleted)
                .CountAsync();
        }
    }
}
