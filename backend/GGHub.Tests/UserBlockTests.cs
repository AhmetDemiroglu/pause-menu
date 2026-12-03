using System.Security.Claims;
using GGHub.Application.Dtos;
using GGHub.Application.Dtos.Gamification;
using GGHub.Application.DTOs.Common;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using GGHub.WebAPI.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace GGHub.Tests;

/// <summary>
/// Engelleme kurali: engel HANGI YONDE olursa olsun iki taraf birbirinin icerigini gormez, birbirinin
/// icerigine yazamaz, birbirine bildirim uretmez. Testler gercek servislerle calisir; sahte olan yalniz
/// SignalR, push ve oyun katalogu. Uc rol: viewer (bakan), target (engelli taraf), third (ucuncu kisi).
/// </summary>
[Collection("gamification")]
public sealed class UserBlockTests(GamificationFixture fx) : IAsyncLifetime
{
    private ServiceProvider _provider = null!;
    private readonly RecordingHub _hub = new();
    private readonly RecordingPush _push = new();

    private User _viewer = null!;
    private User _target = null!;
    private User _third = null!;

    public async Task InitializeAsync()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddMemoryCache();
        services.AddDbContext<GGHubDbContext>(o =>
            o.UseNpgsql(fx.ConnectionString, n => n.EnableRetryOnFailure(3, TimeSpan.FromSeconds(2), null)));
        services.AddSingleton<IHubNotificationService>(_hub);
        services.AddSingleton<IPushNotificationService>(_push);
        services.AddScoped<IGameService, StubGames>();
        services.AddScoped<INotificationPreferenceService, NotificationPreferenceService>();
        services.AddScoped<INotificationService, NotificationService>();
        services.AddScoped<IUserDtoEnricher, UserDtoEnricher>();
        services.AddScoped<IMentionService, MentionService>();
        services.AddScoped<IAiInteractionPolicy, AiInteractionPolicy>();
        services.AddScoped<IAiSettingsProvider, AiSettingsProvider>();
        services.AddScoped<IAiAgentDirectory, AiAgentDirectory>();
        services.AddScoped<IAiAgentEvents, AiAgentEvents>();
        services.AddScoped<GamificationService>();
        services.AddScoped<IGamificationService>(sp => sp.GetRequiredService<GamificationService>());
        services.AddScoped<IUserSuggestionService, UserSuggestionService>();
        services.AddScoped<ISocialService, SocialService>();
        services.AddSingleton<IMediaStore, FakeMediaStore>();
        services.AddScoped<GGHub.Infrastructure.Services.Media.PostMediaCleaner>();
        services.AddScoped<PostService>();
        services.AddScoped<IPostService>(sp => sp.GetRequiredService<PostService>());
        services.AddScoped<IReviewService, ReviewService>();
        services.AddScoped<IReviewCommentService, ReviewCommentService>();
        services.AddScoped<IUserListService, UserListService>();
        services.AddScoped<IUserListCommentService, UserListCommentService>();
        services.AddScoped<IUserListRatingService, UserListRatingService>();
        services.AddScoped<ISearchService, SearchService>();
        services.AddScoped<IActivityService, ActivityService>();
        services.AddScoped<ITopicService, TopicService>();
        services.AddScoped<IHomeService, HomeService>();
        services.AddScoped<IStatsService, StatsService>();
        // Kulup yalniz okur; sahne yazari (LLM) bu testlerde hic cagrilmaz.
        services.AddScoped(sp => new AiConversationService(
            sp.GetRequiredService<GGHubDbContext>(), sp.GetRequiredService<PostService>(), null!,
            sp.GetRequiredService<IAiInteractionPolicy>(), sp.GetRequiredService<IAiSettingsProvider>(),
            sp.GetRequiredService<Microsoft.Extensions.Logging.ILogger<AiConversationService>>()));
        services.AddScoped<AiClubService>();
        _provider = services.BuildServiceProvider();

        _viewer = await MemberAsync();
        _target = await MemberAsync();
        _third = await MemberAsync();
    }

    public async Task DisposeAsync() => await _provider.DisposeAsync();

    // ------------------------------------------------------------------ duzenek

    /// <summary>Her cagri kendi kapsaminda calisir: gercekte de her istek ayri DbContext alir.</summary>
    private async Task<T> Run<TService, T>(Func<TService, Task<T>> work) where TService : notnull
    {
        using var scope = _provider.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<TService>());
    }

    private async Task Run<TService>(Func<TService, Task> work) where TService : notnull
    {
        using var scope = _provider.CreateScope();
        await work(scope.ServiceProvider.GetRequiredService<TService>());
    }

    // E-postasi dogrulanmamis: veritabani koleksiyonla ortak, bu uyeler oneri testlerinin havuzuna girmesin.
    private Task<User> MemberAsync(Action<User>? configure = null) => fx.CreateUserAsync(configure);

    private async Task<T> AddAsync<T>(T entity) where T : class
    {
        await using var db = fx.CreateContext();
        db.Add(entity);
        await db.SaveChangesAsync();
        return entity;
    }

    /// <summary>Engeli dogrudan yazar (yan etkisiz): eski takip gibi artik satirlar da sinansin diye.</summary>
    private Task BlockRowAsync(bool byViewer) => AddAsync(byViewer
        ? new UserBlock { BlockerId = _viewer.Id, BlockedId = _target.Id }
        : new UserBlock { BlockerId = _target.Id, BlockedId = _viewer.Id });

    private Task FollowRowAsync(int follower, int followee) =>
        AddAsync(new Follow { FollowerId = follower, FolloweeId = followee, CreatedAt = DateTime.UtcNow });

    private Task<UserList> ListAsync(int ownerId, string? name = null) => AddAsync(new UserList
    {
        UserId = ownerId,
        Name = name ?? $"Liste {Guid.NewGuid():N}",
        Visibility = ListVisibilitySetting.Public,
        Type = UserListType.Custom,
        CreatedAt = DateTime.UtcNow,
        UpdatedAt = DateTime.UtcNow,
    });

    private Task<UserListComment> ListCommentAsync(int listId, int userId, int? parentId = null) =>
        AddAsync(new UserListComment { UserListId = listId, UserId = userId, ParentCommentId = parentId, Content = "ornek yorum", CreatedAt = DateTime.UtcNow });

    private Task<ReviewComment> ReviewCommentAsync(int reviewId, int userId, int? parentId = null) =>
        AddAsync(new ReviewComment { ReviewId = reviewId, UserId = userId, ParentCommentId = parentId, Content = "ornek yorum", CreatedAt = DateTime.UtcNow });

    private async Task<Review> ReviewAsync(int userId)
    {
        var game = await fx.CreateGameAsync();
        return await fx.CreateReviewAsync(userId, game.Id, "ornek inceleme");
    }

    private Task<Post> PostAsync(int userId, string? content = "ornek gonderi", int? parentId = null, int? repostOfId = null) =>
        AddAsync(new Post { UserId = userId, Content = content, ParentPostId = parentId, RepostOfPostId = repostOfId, CreatedAt = DateTime.UtcNow });

    private async Task<List<Notification>> NotificationsAsync(int recipientId)
    {
        await using var db = fx.CreateContext();
        return await db.Notifications.AsNoTracking().Where(n => n.RecipientUserId == recipientId).ToListAsync();
    }

    private static ControllerContext As(User user) => new()
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                new[] { new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()) }, "test")),
        },
    };

    // ------------------------------------------------------------------ listeler

    [Theory, InlineData(true), InlineData(false)]
    public async Task List_detail_comments_rating_and_follow_are_closed(bool byViewer)
    {
        var list = await ListAsync(_target.Id);
        await ListCommentAsync(list.Id, _third.Id);
        var mine = await ListCommentAsync(list.Id, _viewer.Id);
        await BlockRowAsync(byViewer);

        await Run<IUserListService>(s => Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.GetListDetailAsync(list.Id, _viewer.Id)));
        await Run<IUserListCommentService>(async s =>
        {
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.GetCommentsForListAsync(list.Id, _viewer.Id, new ListQueryParams()));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.CreateCommentAsync(list.Id, _viewer.Id, new UserListCommentForCreationDto { Content = "yeni yorum" }));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.UpdateCommentAsync(mine.Id, _viewer.Id, new UserListCommentForUpdateDto { Content = "degisti" }));
            // Kendi yorumunu silmek serbest: engelden sonra izini temizleyebilmeli.
            Assert.True(await s.DeleteCommentAsync(mine.Id, _viewer.Id));
        });
        await Run<IUserListRatingService>(s => Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.SubmitRatingAsync(list.Id, _viewer.Id, new UserListRatingForUpsertDto { Value = 5 })));
        Assert.False(await Run<ISocialService, bool>(s => s.FollowListAsync(_viewer.Id, list.Id)));
        Assert.Empty(await NotificationsAsync(_target.Id));

        // Girissiz ziyaretci ve ucuncu kisi etkilenmez.
        Assert.Equal(list.Id, (await Run<IUserListService, UserListDetailDto>(s => s.GetListDetailAsync(list.Id, null))).Id);
        Assert.Single((await Run<IUserListCommentService, PaginatedResult<UserListCommentDto>>(s => s.GetCommentsForListAsync(list.Id, _third.Id, new ListQueryParams()))).Items);
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task List_discovery_and_followed_lists_skip_the_other_side(bool byViewer)
    {
        var marker = $"kesif{Guid.NewGuid():N}";
        var blockedList = await ListAsync(_target.Id, $"{marker} a");
        var openList = await ListAsync(_third.Id, $"{marker} b");
        foreach (var follower in new[] { _viewer, _third, _target })
        {
            await AddAsync(new UserListFollow { FollowerUserId = follower.Id, FollowedListId = blockedList.Id });
            await AddAsync(new UserListFollow { FollowerUserId = follower.Id, FollowedListId = openList.Id });
        }
        await BlockRowAsync(byViewer);

        var query = new ListQueryParams { SearchTerm = marker };
        async Task<List<int>> Discover(int? viewer) => (await Run<IUserListService, PaginatedResult<UserListPublicDto>>(
            s => s.GetPublicListsAsync(query, viewer))).Items.Select(i => i.Id).ToList();
        Assert.Equal(new[] { openList.Id }, await Discover(_viewer.Id));
        Assert.Equal(2, (await Discover(null)).Count);
        Assert.Equal(2, (await Discover(_third.Id)).Count);

        async Task<List<int>> Followed(int owner, int viewer) => (await Run<IUserListService, PaginatedResult<UserListPublicDto>>(
            s => s.GetFollowedListsByUserAsync(owner, viewer, query))).Items.Select(i => i.Id).ToList();
        Assert.Equal(new[] { openList.Id }, await Followed(_viewer.Id, _viewer.Id));
        Assert.Equal(new[] { openList.Id }, await Followed(_third.Id, _viewer.Id));
        Assert.Empty(await Followed(_target.Id, _viewer.Id));
        Assert.Equal(2, (await Followed(_target.Id, _third.Id)).Count);
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task List_comment_tree_hides_the_other_side_with_its_replies(bool byViewer)
    {
        var list = await ListAsync(_third.Id);
        var theirs = await ListCommentAsync(list.Id, _target.Id);
        var replyUnderTheirs = await ListCommentAsync(list.Id, _third.Id, theirs.Id);
        var open = await ListCommentAsync(list.Id, _third.Id);
        var nested = await ListCommentAsync(list.Id, _target.Id, open.Id);
        var ownReply = await ListCommentAsync(list.Id, _viewer.Id, open.Id);
        await BlockRowAsync(byViewer);

        Task<PaginatedResult<UserListCommentDto>> Read(int? viewer) => Run<IUserListCommentService, PaginatedResult<UserListCommentDto>>(
            s => s.GetCommentsForListAsync(list.Id, viewer, new ListQueryParams()));

        var page = await Read(_viewer.Id);
        Assert.Equal(1, page.TotalCount);
        var root = Assert.Single(page.Items);
        Assert.Equal(open.Id, root.Id);
        Assert.Equal(ownReply.Id, Assert.Single(root.Replies).Id);
        Assert.Equal(2, (await Read(null)).TotalCount);
        Assert.Equal(2, (await Read(_third.Id)).TotalCount);

        await Run<IUserListCommentService>(async s =>
        {
            foreach (var hidden in new[] { theirs.Id, replyUnderTheirs.Id, nested.Id })
            {
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.GetCommentByIdAsync(hidden, _viewer.Id));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.VoteOnCommentAsync(hidden, _viewer.Id, new UserListCommentVoteDto { Value = 1 }));
                await Assert.ThrowsAsync<InvalidOperationException>(() => s.CreateCommentAsync(list.Id, _viewer.Id,
                    new UserListCommentForCreationDto { Content = "yanit", ParentCommentId = hidden }));
            }
            await s.CreateCommentAsync(list.Id, _viewer.Id, new UserListCommentForCreationDto { Content = "yanit", ParentCommentId = open.Id });
        });
        Assert.Empty(await NotificationsAsync(_target.Id));
    }

    // ------------------------------------------------------------------ incelemeler

    /// <summary>
    /// Gizli profilin incelemesi oyun sayfasinda suzuluyordu ama baglantisiyla herkese aciliyor ve
    /// oylanabiliyordu. Kural yorumlarla ayni: kendi incelemesi haric yazarin profili gorunur olmali.
    /// </summary>
    [Theory]
    [InlineData(ProfileVisibilitySetting.Private, false, false)]
    [InlineData(ProfileVisibilitySetting.Private, true, false)]
    [InlineData(ProfileVisibilitySetting.Followers, false, false)]
    [InlineData(ProfileVisibilitySetting.Followers, true, true)]
    [InlineData(ProfileVisibilitySetting.Public, false, true)]
    public async Task Review_link_follows_author_profile_visibility(ProfileVisibilitySetting visibility, bool follows, bool readable)
    {
        var review = await ReviewAsync(_target.Id);
        await using (var db = fx.CreateContext())
        {
            (await db.Users.SingleAsync(u => u.Id == _target.Id)).ProfileVisibility = visibility;
            if (follows) db.Follows.Add(new Follow { FollowerId = _viewer.Id, FolloweeId = _target.Id, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        Assert.Equal(readable, await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, _viewer.Id)) != null);
        Assert.Equal(visibility == ProfileVisibilitySetting.Public,
            await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, null)) != null);
        Assert.NotNull(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, _target.Id)));

        if (readable)
            await Run<IReviewService>(s => s.VoteOnReviewAsync(review.Id, _viewer.Id, 1));
        else
            await Run<IReviewService>(s => Assert.ThrowsAsync<KeyNotFoundException>(() => s.VoteOnReviewAsync(review.Id, _viewer.Id, 1)));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Review_link_of_closed_account_is_not_found(bool banned)
    {
        var review = await ReviewAsync(_target.Id);
        await using (var db = fx.CreateContext())
        {
            var author = await db.Users.SingleAsync(u => u.Id == _target.Id);
            author.IsBanned = banned;
            author.IsDeleted = !banned;
            await db.SaveChangesAsync();
        }

        Assert.Null(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, _viewer.Id)));
        Assert.Null(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, null)));
        await Run<IReviewService>(s => Assert.ThrowsAsync<KeyNotFoundException>(() => s.VoteOnReviewAsync(review.Id, _viewer.Id, 1)));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Review_detail_vote_and_comments_are_closed(bool byViewer)
    {
        var review = await ReviewAsync(_target.Id);
        var mine = await ReviewCommentAsync(review.Id, _viewer.Id);
        await BlockRowAsync(byViewer);

        Assert.Null(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, _viewer.Id)));
        Assert.NotNull(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, null)));
        Assert.NotNull(await Run<IReviewService, ReviewDto?>(s => s.GetReviewByIdAsync(review.Id, _third.Id)));
        await Run<IReviewService>(s => Assert.ThrowsAsync<KeyNotFoundException>(() => s.VoteOnReviewAsync(review.Id, _viewer.Id, 1)));
        await Run<IReviewCommentService>(async s =>
        {
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.GetCommentsForReviewAsync(review.Id, _viewer.Id, new ListQueryParams()));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.CreateCommentAsync(review.Id, _viewer.Id, new ReviewCommentForCreationDto { Content = "yorum" }));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => s.UpdateCommentAsync(mine.Id, _viewer.Id, new ReviewCommentForUpdateDto { Content = "degisti" }));
        });
        Assert.Empty(await NotificationsAsync(_target.Id));
        await using var db = fx.CreateContext();
        Assert.False(await db.ReviewVotes.AnyAsync(v => v.ReviewId == review.Id));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Review_comment_tree_hides_the_other_side_with_its_replies(bool byViewer)
    {
        var review = await ReviewAsync(_third.Id);
        var theirs = await ReviewCommentAsync(review.Id, _target.Id);
        var replyUnderTheirs = await ReviewCommentAsync(review.Id, _third.Id, theirs.Id);
        var open = await ReviewCommentAsync(review.Id, _third.Id);
        var nested = await ReviewCommentAsync(review.Id, _target.Id, open.Id);
        var ownReply = await ReviewCommentAsync(review.Id, _viewer.Id, open.Id);
        await BlockRowAsync(byViewer);

        Task<PaginatedResult<ReviewCommentDto>> Read(int? viewer) => Run<IReviewCommentService, PaginatedResult<ReviewCommentDto>>(
            s => s.GetCommentsForReviewAsync(review.Id, viewer, new ListQueryParams()));

        var page = await Read(_viewer.Id);
        Assert.Equal(1, page.TotalCount);
        var root = Assert.Single(page.Items);
        Assert.Equal(open.Id, root.Id);
        Assert.Equal(ownReply.Id, Assert.Single(root.Replies).Id);
        Assert.Equal(2, (await Read(null)).TotalCount);

        await Run<IReviewCommentService>(async s =>
        {
            foreach (var hidden in new[] { theirs.Id, replyUnderTheirs.Id, nested.Id })
            {
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.GetCommentByIdAsync(hidden, _viewer.Id));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.VoteOnCommentAsync(hidden, _viewer.Id, new ReviewCommentVoteDto { Value = 1 }));
                await Assert.ThrowsAsync<InvalidOperationException>(() => s.CreateCommentAsync(review.Id, _viewer.Id,
                    new ReviewCommentForCreationDto { Content = "yanit", ParentCommentId = hidden }));
            }
        });
        Assert.Empty(await NotificationsAsync(_target.Id));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Game_page_and_profile_tabs_skip_the_other_side(bool byViewer)
    {
        var game = await fx.CreateGameAsync();
        await fx.CreateReviewAsync(_target.Id, game.Id, "ornek inceleme");
        await ListAsync(_target.Id);
        await PostAsync(_target.Id);
        await BlockRowAsync(byViewer);

        Assert.Empty(await Run<IReviewService, IEnumerable<ReviewDto>>(s => s.GetReviewsForGameAsync(game.RawgId, _viewer.Id)));
        Assert.Empty(await Run<IReviewService, IEnumerable<ReviewDto>>(s => s.GetReviewsByUserAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<IUserListService, IEnumerable<UserListDto>>(s => s.GetListsByUsernameAsync(_target.Username, _viewer.Id)));
        Assert.Null(await Run<IUserListService, UserListDto?>(s => s.GetFavoritesListByUsernameAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<IPostService, IEnumerable<PostDto>>(s => s.GetUserPostsAsync(_target.Username, _viewer.Id, 20, null)));
        Assert.Empty(await Run<IActivityService, IEnumerable<ActivityDto>>(s => s.GetUserActivityFeedAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<ISocialService, IEnumerable<UserDto>>(s => s.GetFollowersAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<ISocialService, IEnumerable<UserDto>>(s => s.GetFollowingAsync(_target.Username, _viewer.Id)));
        Assert.Equal(0, (await Run<IStatsService, GGHub.Application.Dtos.Stats.UserStatsDto>(s => s.GetUserStatsAsync(_target.Username, _viewer.Id))).UserId);

        Assert.Single(await Run<IReviewService, IEnumerable<ReviewDto>>(s => s.GetReviewsForGameAsync(game.RawgId, null)));
        Assert.Single(await Run<IReviewService, IEnumerable<ReviewDto>>(s => s.GetReviewsByUserAsync(_target.Username, _third.Id)));
    }

    // ------------------------------------------------------------------ gonderiler

    [Theory, InlineData(true), InlineData(false)]
    public async Task Posts_replies_and_interactions_are_closed(bool byViewer)
    {
        var theirs = await PostAsync(_target.Id);
        var replyByThird = await PostAsync(_third.Id, "ucuncu yanit", parentId: theirs.Id);
        var open = await PostAsync(_third.Id);
        await PostAsync(_target.Id, "engelli yanit", parentId: open.Id);
        var ownReply = await PostAsync(_viewer.Id, "kendi yanitim", parentId: open.Id);
        var repost = await PostAsync(_third.Id, null, repostOfId: theirs.Id);
        var poll = await AddAsync(new PostPoll
        {
            PostId = theirs.Id,
            EndsAt = DateTime.UtcNow.AddDays(1),
            Options = { new PostPollOption { Text = "a", Position = 0 }, new PostPollOption { Text = "b", Position = 1 } },
        });
        await BlockRowAsync(byViewer);

        await Run<IPostService>(async s =>
        {
            foreach (var hidden in new[] { theirs.Id, repost.Id })
            {
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.GetByIdAsync(hidden, _viewer.Id));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.GetRepliesAsync(hidden, _viewer.Id, new ListQueryParams()));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.SetLikeAsync(hidden, _viewer.Id, true));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.SetRepostAsync(hidden, _viewer.Id, true));
                await Assert.ThrowsAsync<KeyNotFoundException>(() => s.CreateAsync(_viewer.Id, new PostForCreationDto { Content = "yanit", ParentPostId = hidden }));
            }
            await Assert.ThrowsAsync<KeyNotFoundException>(() => s.VotePollAsync(theirs.Id, _viewer.Id, poll.Options.First().Id));

            var replies = await s.GetRepliesAsync(open.Id, _viewer.Id, new ListQueryParams());
            Assert.Equal(ownReply.Id, Assert.Single(replies.Items).Id);
            Assert.Equal(2, (await s.GetRepliesAsync(open.Id, null, new ListQueryParams())).TotalCount);

            // Ucuncu kisinin, engelli gonderinin altindaki yaniti okunur ama engelli tarafin adi gecmez.
            Assert.Null((await s.GetByIdAsync(replyByThird.Id, _viewer.Id)).ParentAuthorUsername);
            Assert.Equal(_target.Username, (await s.GetByIdAsync(replyByThird.Id, _third.Id)).ParentAuthorUsername);
        });
        Assert.Empty(await NotificationsAsync(_target.Id));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Mention_tokens_for_the_other_side_stay_unresolved_and_silent(bool byViewer)
    {
        var theirList = await ListAsync(_target.Id);
        await BlockRowAsync(byViewer);

        var dto = await Run<IPostService, PostDto>(s => s.CreateAsync(_viewer.Id,
            new PostForCreationDto { Content = $"selam @[u:{_target.Id}] ve @[l:{theirList.Id}]" }));
        Assert.All(dto.Mentions, m => Assert.False(m.Resolved));

        var byThird = await Run<IPostService, PostDto>(s => s.CreateAsync(_third.Id,
            new PostForCreationDto { Content = $"oneri @[u:{_target.Id}] ve @[l:{theirList.Id}]" }));
        Assert.All(byThird.Mentions, m => Assert.True(m.Resolved));
        Assert.All((await Run<IPostService, PostDto>(s => s.GetByIdAsync(byThird.Id, _viewer.Id))).Mentions, m => Assert.False(m.Resolved));

        // Duz "@ad": inceleme ve yorumlardaki etiket yolu.
        var openReview = await ReviewAsync(_third.Id);
        await Run<IReviewCommentService>(s => s.CreateCommentAsync(openReview.Id, _viewer.Id,
            new ReviewCommentForCreationDto { Content = $"@{_target.Username} ne dersin" }));
        Assert.DoesNotContain(await NotificationsAsync(_target.Id), n => n.ActorUserId == _viewer.Id);
    }

    // ------------------------------------------------------------------ akis

    [Theory, InlineData(true), InlineData(false)]
    public async Task Feeds_skip_the_other_side_even_with_a_leftover_follow(bool byViewer)
    {
        await FollowRowAsync(_viewer.Id, _target.Id);
        await FollowRowAsync(_viewer.Id, _third.Id);
        await FollowRowAsync(_third.Id, _target.Id);
        var review = await ReviewAsync(_target.Id);
        var list = await ListAsync(_target.Id);
        var post = await PostAsync(_target.Id);
        var repost = await PostAsync(_third.Id, null, repostOfId: post.Id);
        var openPost = await PostAsync(_third.Id);
        await BlockRowAsync(byViewer);

        bool Exposes(ActivityDto a) =>
            a.Actor?.Id == _target.Id || a.FollowData?.Id == _target.Id || a.ReviewData?.ReviewId == review.Id ||
            a.ListData?.ListId == list.Id || a.PostData?.Id == post.Id || a.PostData?.Id == repost.Id ||
            a.PostData?.RepostOf?.Author.Id == _target.Id;

        foreach (var tab in Enum.GetValues<FeedTab>())
        {
            var feed = (await Run<IActivityService, IEnumerable<ActivityDto>>(s => s.GetFeedAsync(_viewer.Id, tab, 50))).ToList();
            Assert.DoesNotContain(feed, Exposes);
            if (tab != FeedTab.Reviews) Assert.Contains(feed, a => a.PostData?.Id == openPost.Id);
        }
        foreach (var type in new ActivityType?[] { null, ActivityType.Review, ActivityType.ListCreated, ActivityType.FollowUser })
        {
            Assert.DoesNotContain(await Run<IActivityService, IEnumerable<ActivityDto>>(
                s => s.GetPersonalizedFeedAsync(_viewer.Id, 50, null, type)), Exposes);
        }

        // Ucuncu kisinin profil aktivitesindeki "X'i takip etti" karti.
        Assert.DoesNotContain(await Run<IActivityService, IEnumerable<ActivityDto>>(s => s.GetUserActivityFeedAsync(_third.Username, _viewer.Id)), Exposes);
        Assert.Contains(await Run<IActivityService, IEnumerable<ActivityDto>>(s => s.GetUserActivityFeedAsync(_third.Username, null)), a => a.FollowData?.Id == _target.Id);

        // Gonderiler istendiginde de: ucuncu kisinin, engelli tarafin gonderisini repost'u gorunmez, kendi gonderisi gorunur.
        var withPosts = (await Run<IActivityService, IEnumerable<ActivityDto>>(
            s => s.GetUserActivityFeedAsync(_third.Username, _viewer.Id, includePosts: true))).ToList();
        Assert.DoesNotContain(withPosts, Exposes);
        Assert.Contains(withPosts, a => a.PostData?.Id == openPost.Id);
    }

    /// <summary>
    /// Profil aktivitesi gonderileri yalniz istenince katar: magazadaki mobil surumler bu listede
    /// Post/Repost tipini cizemiyor, varsayilan yanit onlar icin degismemeli.
    /// </summary>
    [Fact]
    public async Task Profile_activity_adds_posts_only_on_request()
    {
        var post = await PostAsync(_third.Id);
        var reply = await PostAsync(_third.Id, "ornek yanit", parentId: post.Id);
        var source = await PostAsync(_target.Id);
        var repost = await PostAsync(_third.Id, null, repostOfId: source.Id);
        await ReviewAsync(_third.Id);

        Task<List<ActivityDto>> Feed(int? viewer, bool includePosts) => Run<IActivityService, List<ActivityDto>>(
            async s => (await s.GetUserActivityFeedAsync(_third.Username, viewer, includePosts: includePosts)).ToList());

        var legacy = await Feed(_viewer.Id, false);
        Assert.Contains(legacy, a => a.Type == ActivityType.Review);
        Assert.DoesNotContain(legacy, a => a.Type is ActivityType.Post or ActivityType.Repost || a.PostData != null);

        foreach (var viewer in new int?[] { _viewer.Id, null, _third.Id })
        {
            var feed = await Feed(viewer, true);
            var postCard = Assert.Single(feed, a => a.PostData?.Id == post.Id);
            Assert.Equal(ActivityType.Post, postCard.Type);
            Assert.Equal(_third.Id, postCard.Actor?.Id);
            var repostCard = Assert.Single(feed, a => a.PostData?.Id == repost.Id);
            Assert.Equal(ActivityType.Repost, repostCard.Type);
            Assert.Equal(source.Id, repostCard.PostData!.RepostOf?.Id);
            Assert.DoesNotContain(feed, a => a.PostData?.Id == reply.Id);
            Assert.Contains(feed, a => a.Type == ActivityType.Review);
            Assert.Equal(feed.OrderByDescending(a => a.OccurredAt).Select(a => a.OccurredAt), feed.Select(a => a.OccurredAt));
        }
    }

    [Fact]
    public async Task Profile_activity_respects_post_visibility()
    {
        var closed = await MemberAsync(u => u.PostVisibility = PostVisibilitySetting.Followers);
        var post = await PostAsync(closed.Id);

        Task<List<ActivityDto>> Feed(int? viewer) => Run<IActivityService, List<ActivityDto>>(
            async s => (await s.GetUserActivityFeedAsync(closed.Username, viewer, includePosts: true)).ToList());

        Assert.DoesNotContain(await Feed(_viewer.Id), a => a.PostData != null);
        Assert.DoesNotContain(await Feed(null), a => a.PostData != null);
        Assert.Contains(await Feed(closed.Id), a => a.PostData?.Id == post.Id);

        await FollowRowAsync(_viewer.Id, closed.Id);
        Assert.Contains(await Feed(_viewer.Id), a => a.PostData?.Id == post.Id);
    }

    // ------------------------------------------------------------------ arama, kisi listeleri, liderlik

    [Theory, InlineData(true), InlineData(false)]
    public async Task Search_mentions_and_people_lists_skip_the_other_side(bool byViewer)
    {
        var listName = $"arama{Guid.NewGuid():N}";
        await ListAsync(_target.Id, listName);
        await FollowRowAsync(_target.Id, _third.Id);
        await FollowRowAsync(_third.Id, _target.Id);
        await FollowRowAsync(_viewer.Id, _third.Id);
        await BlockRowAsync(byViewer);

        Task<IEnumerable<SearchResultDto>> Search(int? viewer) => Run<ISearchService, IEnumerable<SearchResultDto>>(s => s.SearchAsync(_target.Username, viewer));
        Assert.DoesNotContain(await Search(_viewer.Id), r => r.Id == _target.Username);
        Assert.Contains(await Search(null), r => r.Id == _target.Username);
        Assert.Contains(await Search(_third.Id), r => r.Id == _target.Username);

        Assert.Empty(await Run<ISearchService, IEnumerable<UserDto>>(s => s.SearchMentionableUsersAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<ISearchService, IEnumerable<SearchResultDto>>(s => s.SearchMessageableUsersAsync(_target.Username, _viewer.Id)));
        Assert.Empty(await Run<ISearchService, IEnumerable<MentionSuggestionDto>>(s => s.SearchMentionTargetsAsync(listName, _viewer.Id, new[] { MentionTargetType.List })));

        async Task<List<int>> Followers(int? viewer) => (await Run<ISocialService, IEnumerable<UserDto>>(s => s.GetFollowersAsync(_third.Username, viewer))).Select(u => u.Id).ToList();
        async Task<List<int>> Following(int? viewer) => (await Run<ISocialService, IEnumerable<UserDto>>(s => s.GetFollowingAsync(_third.Username, viewer))).Select(u => u.Id).ToList();
        Assert.Equal(new[] { _viewer.Id }, await Followers(_viewer.Id));
        Assert.Empty(await Following(_viewer.Id));
        Assert.Contains(_target.Id, await Followers(null));
        Assert.Contains(_target.Id, await Following(null));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Leaderboards_filter_per_viewer_outside_the_shared_cache(bool byViewer)
    {
        // Sirayi garantiye al: target birinci, third ikinci.
        await using (var db = fx.CreateContext())
        {
            var top = await db.UserStats.MaxAsync(s => (int?)s.CurrentXp) ?? 0;
            db.UserStats.Add(new UserStats { UserId = _target.Id, CurrentXp = top + 200, CurrentLevel = 2 });
            db.UserStats.Add(new UserStats { UserId = _third.Id, CurrentXp = top + 100, CurrentLevel = 2 });
            await db.SaveChangesAsync();
        }
        await BlockRowAsync(byViewer);

        async Task<List<LeaderboardEntryDto>> Board(User? user)
        {
            using var scope = _provider.CreateScope();
            var controller = new GamificationController(
                scope.ServiceProvider.GetRequiredService<IGamificationService>(), scope.ServiceProvider.GetRequiredService<GGHubDbContext>())
            {
                ControllerContext = user != null ? As(user) : new ControllerContext { HttpContext = new DefaultHttpContext() },
            };
            return Assert.IsType<LeaderboardPageDto>(Assert.IsType<OkObjectResult>(await controller.GetLeaderboard("all")).Value).Items;
        }

        // Onbellegi once ENGELLI izleyici doldurur: suzulmus hali baskasina sizmamali.
        var mine = await Board(_viewer);
        Assert.DoesNotContain(mine, e => e.UserId == _target.Id);
        Assert.Equal(2, mine.Single(e => e.UserId == _third.Id).Rank);
        Assert.Equal(1, (await Board(null)).Single(e => e.UserId == _target.Id).Rank);

        async Task<List<int>> Home(int? viewer) => (await Run<IHomeService, GGHub.Application.Dtos.Home.HomeViewModel>(s => s.GetHomeContentAsync(viewer, true))).TopGamers.Select(g => g.UserId).ToList();
        Assert.DoesNotContain(_target.Id, await Home(_viewer.Id));
        Assert.Contains(_target.Id, await Home(null));
        Assert.Contains(_third.Id, await Home(_viewer.Id));

        // Diger siniflarin liderlik testleri bu yapay zirveyi gormesin.
        await using var cleanup = fx.CreateContext();
        await cleanup.UserStats.Where(s => s.UserId == _target.Id || s.UserId == _third.Id).ExecuteDeleteAsync();
    }

    // ------------------------------------------------------------------ bildirim

    [Theory, InlineData(true), InlineData(false)]
    public async Task Notifications_are_neither_created_nor_listed(bool byViewer)
    {
        await AddAsync(new Notification { RecipientUserId = _viewer.Id, ActorUserId = _target.Id, Type = NotificationType.Follow, Message = "eski", Link = "/x", CreatedAt = DateTime.UtcNow });
        await AddAsync(new Notification { RecipientUserId = _viewer.Id, ActorUserId = _third.Id, Type = NotificationType.Follow, Message = "acik", Link = "/x", CreatedAt = DateTime.UtcNow });
        await AddAsync(new Notification { RecipientUserId = _viewer.Id, Type = NotificationType.SystemAlert, Message = "aktorsuz", Link = "/x", CreatedAt = DateTime.UtcNow });
        await BlockRowAsync(byViewer);

        Task<IEnumerable<NotificationDto>> Read() => Run<INotificationService, IEnumerable<NotificationDto>>(s => s.GetUserNotificationsAsync(_viewer.Id));
        Assert.Equal(2, (await Read()).Count());
        Assert.DoesNotContain(await Read(), n => n.Actor?.Id == _target.Id);
        Assert.Equal(2, await Run<INotificationService, int>(s => s.GetUnreadCountAsync(_viewer.Id)));

        foreach (var (recipient, actor) in new[] { (_viewer.Id, _target.Id), (_target.Id, _viewer.Id) })
        {
            await Run<INotificationService>(s => s.CreateNotificationAsync(recipient, NotificationType.Follow, "social.followNotification", link: "/x", actorUserId: actor));
        }
        Assert.Equal(3, (await NotificationsAsync(_viewer.Id)).Count);
        Assert.Empty(await NotificationsAsync(_target.Id));
        Assert.Empty(_hub.Notifications);
        Assert.Empty(_push.Sent);

        // Engel kalkinca eski bildirim geri gorunur (satir silinmez, yalniz suzulur).
        await using (var db = fx.CreateContext()) await db.UserBlocks.Where(b => b.BlockerId == _viewer.Id || b.BlockedId == _viewer.Id).ExecuteDeleteAsync();
        Assert.Equal(3, (await Read()).Count());
    }

    /// <summary>Ucuncu kisi yazsa bile bildirim, alicinin goremeyecegi bir sayfaya goturuyorsa gitmez.</summary>
    [Theory, InlineData(true), InlineData(false)]
    public async Task Third_party_activity_on_hidden_content_does_not_notify(bool byViewer)
    {
        var list = await ListAsync(_target.Id);
        var review = await ReviewAsync(_target.Id);
        var post = await PostAsync(_target.Id);
        var listComment = await ListCommentAsync(list.Id, _viewer.Id);
        var reviewComment = await ReviewCommentAsync(review.Id, _viewer.Id);
        await BlockRowAsync(byViewer);

        await Run<IUserListCommentService>(async s =>
        {
            await s.CreateCommentAsync(list.Id, _third.Id, new UserListCommentForCreationDto { Content = "yanit", ParentCommentId = listComment.Id });
            await s.CreateCommentAsync(list.Id, _third.Id, new UserListCommentForCreationDto { Content = $"@{_viewer.Username} bak" });
            await s.VoteOnCommentAsync(listComment.Id, _third.Id, new UserListCommentVoteDto { Value = 1 });
        });
        await Run<IReviewCommentService>(async s =>
        {
            await s.CreateCommentAsync(review.Id, _third.Id, new ReviewCommentForCreationDto { Content = "yanit", ParentCommentId = reviewComment.Id });
            await s.CreateCommentAsync(review.Id, _third.Id, new ReviewCommentForCreationDto { Content = $"@{_viewer.Username} bak" });
            await s.VoteOnCommentAsync(reviewComment.Id, _third.Id, new ReviewCommentVoteDto { Value = 1 });
        });
        await Run<IPostService>(s => s.CreateAsync(_third.Id, new PostForCreationDto { Content = $"@[u:{_viewer.Id}] bak", ParentPostId = post.Id }));

        Assert.Empty(await NotificationsAsync(_viewer.Id));
        // Icerik sahibi ucuncu kisinin hareketlerini normal gorur.
        Assert.NotEmpty(await NotificationsAsync(_target.Id));
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task List_update_does_not_notify_a_leftover_follower(bool byViewer)
    {
        var list = await ListAsync(_target.Id);
        await AddAsync(new UserListFollow { FollowerUserId = _viewer.Id, FollowedListId = list.Id });
        await AddAsync(new UserListFollow { FollowerUserId = _third.Id, FollowedListId = list.Id });
        var game = await fx.CreateGameAsync();
        await BlockRowAsync(byViewer);

        await Run<IUserListService>(s => s.AddGameToListAsync(list.Id, game.RawgId, _target.Id));

        Assert.Empty(await NotificationsAsync(_viewer.Id));
        Assert.Single(await NotificationsAsync(_third.Id));
    }

    // ------------------------------------------------------------------ mesaj

    [Theory, InlineData(true), InlineData(false)]
    public async Task Messages_are_blocked_and_reading_leaks_nothing(bool byViewer)
    {
        await AddAsync(new Message { SenderId = _target.Id, RecipientId = _viewer.Id, Content = "eski mesaj", SentAt = DateTime.UtcNow.AddHours(-1) });
        await BlockRowAsync(byViewer);

        await Run<ISocialService>(s => Assert.ThrowsAsync<InvalidOperationException>(() => s.SendMessageAsync(_viewer.Id, new MessageForCreationDto { RecipientUsername = _target.Username, Content = "x" })));
        await Run<ISocialService>(s => Assert.ThrowsAsync<InvalidOperationException>(() => s.SendMessageAsync(_target.Id, new MessageForCreationDto { RecipientUsername = _viewer.Username, Content = "x" })));
        Assert.False(await Run<ISocialService, bool>(s => s.FollowUserAsync(_viewer.Id, _target.Username)));
        Assert.False(await Run<ISocialService, bool>(s => s.FollowUserAsync(_target.Id, _viewer.Username)));

        // Gecmis okunur ve okuyanin sayaci duser, ama karsi taraf "okundu" bilgisini almaz.
        Assert.Single(await Run<ISocialService, IEnumerable<MessageDto>>(s => s.GetMessageThreadAsync(_viewer.Id, _target.Username)));
        Assert.Equal(0, await Run<ISocialService, int>(s => s.GetUnreadMessageCountAsync(_viewer.Id)));
        Assert.Empty(_hub.Reads);
        Assert.Null(Assert.Single(await Run<ISocialService, IEnumerable<MessageDto>>(s => s.GetMessageThreadAsync(_target.Id, _viewer.Username))).ReadAt);
        Assert.Empty(_push.Sent);
        Assert.Empty(_hub.Messages);
    }

    [Fact]
    public async Task Read_receipts_still_work_without_a_block()
    {
        await AddAsync(new Message { SenderId = _target.Id, RecipientId = _viewer.Id, Content = "mesaj", SentAt = DateTime.UtcNow });

        await Run<ISocialService>(s => s.GetMessageThreadAsync(_viewer.Id, _target.Username));

        Assert.Equal(_target.Id, Assert.Single(_hub.Reads));
        Assert.NotNull(Assert.Single(await Run<ISocialService, IEnumerable<MessageDto>>(s => s.GetMessageThreadAsync(_target.Id, _viewer.Username))).ReadAt);
    }

    // ------------------------------------------------------------------ engellemenin etkileri

    [Fact]
    public async Task Blocking_cuts_every_tie_and_refreshes_caches_on_both_sides()
    {
        var mine = await ListAsync(_viewer.Id);
        var theirs = await ListAsync(_target.Id);
        var other = await ListAsync(_third.Id);
        await FollowRowAsync(_viewer.Id, _target.Id);
        await FollowRowAsync(_target.Id, _viewer.Id);
        await AddAsync(new UserListFollow { FollowerUserId = _viewer.Id, FollowedListId = theirs.Id });
        await AddAsync(new UserListFollow { FollowerUserId = _target.Id, FollowedListId = mine.Id });
        await AddAsync(new UserListFollow { FollowerUserId = _viewer.Id, FollowedListId = other.Id });
        await AddAsync(new Notification { RecipientUserId = _viewer.Id, ActorUserId = _target.Id, Type = NotificationType.Follow, Message = "eski", Link = "/x", CreatedAt = DateTime.UtcNow });

        Assert.True(await Run<ISocialService, bool>(s => s.BlockUserAsync(_viewer.Id, _target.Username)));

        await using (var db = fx.CreateContext())
        {
            Assert.False(await db.Follows.AnyAsync(f => (f.FollowerId == _viewer.Id && f.FolloweeId == _target.Id) || (f.FollowerId == _target.Id && f.FolloweeId == _viewer.Id)));
            Assert.Equal(new[] { other.Id }, await db.UserListFollows.Where(f => f.FollowerUserId == _viewer.Id || f.FollowerUserId == _target.Id).Select(f => f.FollowedListId).ToListAsync());
        }
        Assert.Contains((_viewer.Id, 0), _hub.UnreadNotificationCounts);
    }

    [Fact]
    public async Task Suggestion_cache_is_dropped_for_both_sides_on_block_and_unblock()
    {
        // Karsilikli oneri kesin olsun: ucuncu kisi ikisini de takip ediyor, ikisi de ucuncuyu.
        await FollowRowAsync(_viewer.Id, _third.Id);
        await FollowRowAsync(_target.Id, _third.Id);
        await FollowRowAsync(_third.Id, _viewer.Id);
        await FollowRowAsync(_third.Id, _target.Id);
        await VerifyAsync(true);
        async Task<bool> Suggests(int viewer, int other) => (await Run<IUserSuggestionService, IEnumerable<SuggestedUserDto>>(
            s => s.GetSuggestedUsersAsync(viewer, 30))).Any(u => u.Id == other);

        Assert.True(await Suggests(_viewer.Id, _target.Id));
        Assert.True(await Suggests(_target.Id, _viewer.Id));

        await Run<ISocialService>(s => s.BlockUserAsync(_viewer.Id, _target.Username));
        Assert.False(await Suggests(_viewer.Id, _target.Id));
        Assert.False(await Suggests(_target.Id, _viewer.Id));

        await Run<ISocialService>(s => s.UnblockUserAsync(_viewer.Id, _target.Username));
        Assert.True(await Suggests(_viewer.Id, _target.Id));
        Assert.True(await Suggests(_target.Id, _viewer.Id));
        await VerifyAsync(false);

        async Task VerifyAsync(bool verified)
        {
            await using var db = fx.CreateContext();
            var ids = new[] { _viewer.Id, _target.Id };
            await db.Users.Where(u => ids.Contains(u.Id)).ExecuteUpdateAsync(x => x.SetProperty(u => u.IsEmailVerified, verified));
        }
    }

    // ------------------------------------------------------------------ HTTP durumlari

    /// <summary>Forbid(mesaj) mesaji kimlik semasi sanip 500 uretiyordu; istemci 403 beklemeli.</summary>
    [Fact]
    public async Task Blocked_list_rating_and_comment_return_403_with_a_message()
    {
        var list = await ListAsync(_target.Id);
        var comment = await ListCommentAsync(list.Id, _third.Id);
        await BlockRowAsync(byViewer: false);

        using var scope = _provider.CreateScope();
        var sp = scope.ServiceProvider;
        var rating = new UserListRatingsController(sp.GetRequiredService<IUserListRatingService>()) { ControllerContext = As(_viewer) };
        var comments = new UserListCommentsController(sp.GetRequiredService<IUserListCommentService>()) { ControllerContext = As(_viewer) };

        Assert.Equal(403, Assert.IsType<ObjectResult>(await rating.SubmitRating(list.Id, new UserListRatingForUpsertDto { Value = 4 })).StatusCode);
        Assert.Equal(403, Assert.IsType<ObjectResult>(await comments.GetCommentById(comment.Id)).StatusCode);
        Assert.Equal(403, Assert.IsType<ObjectResult>(await comments.GetComments(list.Id, new ListQueryParams())).StatusCode);
    }

    /// <summary>Sohbet ekrani yazma alanini bu duruma gore kilitler; gonderim de ayni karari uygular.</summary>
    [Fact]
    public async Task Message_partner_state_matches_what_sending_allows()
    {
        Task<MessagePartnerDto> Partner(string username) => Run<ISocialService, MessagePartnerDto>(s => s.GetMessagePartnerAsync(_viewer.Id, username));
        Task<MessageDto?> Send(string to) => Run<ISocialService, MessageDto?>(s => s.SendMessageAsync(_viewer.Id, new MessageForCreationDto { RecipientUsername = to, Content = "selam" }));

        var open = await MemberAsync();
        var closed = await MemberAsync(u => u.MessageSetting = MessagePrivacySetting.None);
        var picky = await MemberAsync(u => u.MessageSetting = MessagePrivacySetting.Following);
        var blockedByMe = await MemberAsync();
        // Gizli profil: profil ucu onu dondurmez, sohbet durumu yine bilinmeli.
        var blockedMe = await MemberAsync(u => u.ProfileVisibility = ProfileVisibilitySetting.Private);
        await AddAsync(new UserBlock { BlockerId = _viewer.Id, BlockedId = blockedByMe.Id });
        await AddAsync(new UserBlock { BlockerId = blockedMe.Id, BlockedId = _viewer.Id });

        Assert.Equal(MessagePartnerStates.Open, (await Partner(open.Username)).State);
        Assert.Equal(open.Id, (await Partner(open.Username)).Partner!.Id);
        Assert.NotNull(await Send(open.Username));
        foreach (var (user, state) in new[]
                 {
                     (closed, MessagePartnerStates.NotAccepting), (picky, MessagePartnerStates.FollowingOnly),
                     (blockedByMe, MessagePartnerStates.BlockedByMe), (blockedMe, MessagePartnerStates.BlockedMe)
                 })
        {
            Assert.Equal(state, (await Partner(user.Username)).State);
            await Assert.ThrowsAsync<InvalidOperationException>(() => Send(user.Username));
        }

        await FollowRowAsync(picky.Id, _viewer.Id);
        Assert.Equal(MessagePartnerStates.Open, (await Partner(picky.Username)).State);

        var missing = await Partner("boyle-biri-yok");
        Assert.Equal(MessagePartnerStates.Unavailable, missing.State);
        Assert.Null(missing.Partner);
    }

    [Fact]
    public async Task Deleted_account_leaves_the_conversation_list_and_the_unread_badge()
    {
        var gone = await MemberAsync();
        await AddAsync(new Message { SenderId = gone.Id, RecipientId = _viewer.Id, Content = "okunmamis", SentAt = DateTime.UtcNow });
        await AddAsync(new Message { SenderId = _viewer.Id, RecipientId = _target.Id, Content = "kalan", SentAt = DateTime.UtcNow });
        await BlockRowAsync(byViewer: false);

        Task<IEnumerable<ConversationDto>> Conversations() => Run<ISocialService, IEnumerable<ConversationDto>>(s => s.GetConversationsAsync(_viewer.Id));
        Assert.Equal(2, (await Conversations()).Count());
        Assert.Equal(1, await Run<ISocialService, int>(s => s.GetUnreadMessageCountAsync(_viewer.Id)));

        await using (var db = fx.CreateContext())
            await db.Users.Where(u => u.Id == gone.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.IsDeleted, true));

        // Silinen gider, engelleyen (gecmis okunabilir) kalir.
        Assert.Equal(_target.Id, Assert.Single(await Conversations()).PartnerId);
        Assert.Equal(0, await Run<ISocialService, int>(s => s.GetUnreadMessageCountAsync(_viewer.Id)));
        Assert.Equal(MessagePartnerStates.Unavailable, (await Run<ISocialService, MessagePartnerDto>(s => s.GetMessagePartnerAsync(_viewer.Id, gone.Username))).State);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Run<ISocialService, IEnumerable<MessageDto>>(s => s.GetMessageThreadAsync(_viewer.Id, gone.Username)));
        Assert.Null(await Run<ISocialService, MessageDto?>(s => s.SendMessageAsync(_viewer.Id, new MessageForCreationDto { RecipientUsername = gone.Username, Content = "selam" })));
    }

    // ------------------------------------------------------------------ AI botlari

    private async Task<User> BotAsync()
    {
        var bot = await MemberAsync(u => u.IsAiAgent = true);
        await AddAsync(new AiAgentProfile { UserId = bot.Id, PersonaKey = $"test-{bot.Id}", Persona = "ornek", IsEnabled = true, Language = AiLanguage.Viewer() });
        return bot;
    }

    [Fact]
    public async Task Bots_do_not_queue_reactions_to_someone_who_blocked_them()
    {
        var human = await MemberAsync(u => { u.AllowAiInteraction = true; u.DateOfBirth = new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc); });
        var blockedBot = await BotAsync();
        var openBot = await BotAsync();
        await AddAsync(new UserBlock { BlockerId = human.Id, BlockedId = blockedBot.Id });
        await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => x.AgentsEnabled = true));
        try
        {
            var game = await fx.CreateGameAsync();
            var review = await fx.CreateReviewAsync(human.Id, game.Id, $"@{blockedBot.Username} @{openBot.Username} ne dersiniz");

            await Run<IAiAgentEvents>(s => s.OnReviewCreatedAsync(review.Id, human.Id));
            await Run<IAiAgentEvents>(s => s.OnDirectMessageAsync(human.Id, blockedBot.Id, 1));

            await using var db = fx.CreateContext();
            Assert.Equal(new[] { openBot.Id }, await db.AiAgentTasks.Where(t => t.TargetUserId == human.Id).Select(t => t.AgentUserId).ToListAsync());

            // Etiketsiz ilk inceleme: rastgele secim. Engelli botlar cogunlukta olsa da secilmemeli.
            var newcomer = await MemberAsync(u => { u.AllowAiInteraction = true; u.DateOfBirth = new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc); });
            var blockedIds = await db.AiAgentProfiles.Where(p => p.UserId != openBot.Id).Select(p => p.UserId).ToListAsync();
            foreach (var botId in blockedIds) await AddAsync(new UserBlock { BlockerId = newcomer.Id, BlockedId = botId });
            var first = await fx.CreateReviewAsync(newcomer.Id, game.Id, "ilk incelemem");
            await Run<IAiAgentEvents>(s => s.OnReviewCreatedAsync(first.Id, newcomer.Id));
            Assert.Equal(openBot.Id, Assert.Single(await db.AiAgentTasks.Where(t => t.TargetUserId == newcomer.Id).Select(t => t.AgentUserId).ToListAsync()));
        }
        finally
        {
            await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => x.AgentsEnabled = false));
        }
    }

    /// <summary>
    /// Engel gorev acildiktan sonra konduysa: islemci modele hic gitmeden birakir (yazar null, cagrilsa
    /// patlardi) ve "okundu" bilgisi engelleyene ulasmaz.
    /// </summary>
    [Fact]
    public async Task Bot_processor_stops_before_the_model_when_blocked()
    {
        var human = await MemberAsync(u => { u.AllowAiInteraction = true; u.DateOfBirth = new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc); });
        var guest = await MemberAsync(u => { u.AllowAiInteraction = true; u.DateOfBirth = new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc); });
        var bot = await BotAsync();
        var message = await AddAsync(new Message { SenderId = human.Id, RecipientId = bot.Id, Content = "selam", SentAt = DateTime.UtcNow });
        var review = await ReviewAsync(human.Id);
        var post = await PostAsync(human.Id);
        var list = await ListAsync(human.Id);
        var guestComment = await ListCommentAsync(list.Id, guest.Id);
        await AddAsync(new UserBlock { BlockerId = human.Id, BlockedId = bot.Id });

        Task<AiAgentTaskStatus> Process(AiAgentTask task, int? botId = null) => ProcessTaskAsync(task, botId ?? bot.Id);

        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.ReplyToDirectMessage, TargetUserId = human.Id, TriggerMessageId = message.Id }));
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.ReplyToPost, TargetUserId = human.Id, TargetPostId = post.Id }));
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.CommentOnReview, TargetUserId = human.Id, TargetReviewId = review.Id }));
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.CommentOnList, TargetUserId = guest.Id, TargetListId = list.Id, TargetCommentId = guestComment.Id }));

        Assert.Empty(_hub.Reads);
        await using var db = fx.CreateContext();
        Assert.Null((await db.Messages.SingleAsync(m => m.Id == message.Id)).ReadAt);

        // Planli isler (hedefi islemci secer): aday sorgulari gercekten calisir ve engelleyeni secmez.
        // Tek aday "human" kalsin diye digerlerinin rizasi/gonderisi yok; engelsiz bot onu bulur.
        await db.Users.Where(u => u.Id != human.Id && u.AllowAiInteraction).ExecuteUpdateAsync(x => x.SetProperty(u => u.AllowAiInteraction, false));
        await db.Posts.Where(p => p.User.IsAiAgent).ExecuteDeleteAsync();
        var openBot = await BotAsync();
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.LikePost }));
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.FollowUser }));
        Assert.Equal(AiAgentTaskStatus.Skipped, await Process(new AiAgentTask { Type = AiAgentTaskType.ReplyToPost }));
        Assert.Equal(AiAgentTaskStatus.Done, await Process(new AiAgentTask { Type = AiAgentTaskType.LikePost }, openBot.Id));
        Assert.Equal(AiAgentTaskStatus.Done, await Process(new AiAgentTask { Type = AiAgentTaskType.FollowUser }, openBot.Id));
        // Engelsiz bot gonderiyi secip modele (null yazar) kadar gelir.
        await Assert.ThrowsAsync<NullReferenceException>(() => Process(new AiAgentTask { Type = AiAgentTaskType.ReplyToPost }, openBot.Id));
        Assert.False(await db.PostLikes.AnyAsync(l => l.UserId == bot.Id));
    }

    /// <summary>Gorevi gercek islemciyle calistirir. Yazar (LLM) null: kapilari asan gorev NullReferenceException verir.</summary>
    private async Task<AiAgentTaskStatus> ProcessTaskAsync(AiAgentTask task, int botId)
    {
        using var scope = _provider.CreateScope();
        var sp = scope.ServiceProvider;
        var processor = new AiAgentTaskProcessor(
            sp.GetRequiredService<GGHubDbContext>(), sp.GetRequiredService<PostService>(), sp.GetRequiredService<ISocialService>(),
            sp.GetRequiredService<IReviewService>(), sp.GetRequiredService<IReviewCommentService>(), sp.GetRequiredService<IUserListCommentService>(),
            null!, sp.GetRequiredService<IAiInteractionPolicy>(), sp.GetRequiredService<IAiAgentDirectory>(),
            sp.GetRequiredService<IAiSettingsProvider>(), sp.GetRequiredService<AiConversationService>(), _hub,
            sp.GetRequiredService<Microsoft.Extensions.Logging.ILogger<AiAgentTaskProcessor>>());
        task.AgentUserId = botId;
        return (await processor.ProcessAsync(task, CancellationToken.None)).Status;
    }

    private Task<User> ConsentingAsync(Action<User>? configure = null) => MemberAsync(u =>
    {
        u.AllowAiInteraction = true;
        u.DateOfBirth = new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        configure?.Invoke(u);
    });

    /// <summary>Olay kancasi acar mi: etiket/yanit/DM "kullanici baslatti", ilk inceleme ve liste kendiliginden.</summary>
    [Theory]
    [InlineData(AiInteractionLevel.Anytime, true, true)]
    [InlineData(AiInteractionLevel.OnlyWhenIStart, true, false)]
    [InlineData(AiInteractionLevel.Off, false, false)]
    public async Task Bot_reactions_follow_the_reply_preference(AiInteractionLevel level, bool solicited, bool spontaneous)
    {
        var bot = await BotAsync();
        var game = await fx.CreateGameAsync();
        await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => x.AgentsEnabled = true));
        try
        {
            async Task Check(bool expected, bool isSolicited, Func<User, Task> act)
            {
                var human = await ConsentingAsync(u => u.AiReplyLevel = level);
                await act(human);
                await using var db = fx.CreateContext();
                var tasks = await db.AiAgentTasks.Where(t => t.TargetUserId == human.Id).ToListAsync();
                if (!expected) { Assert.Empty(tasks); return; }
                Assert.Equal(isSolicited, Assert.Single(tasks).IsSolicited);
            }

            // Kullanici baslatti
            await Check(solicited, true, async h => { var p = await PostAsync(h.Id); await Run<IAiAgentEvents>(s => s.OnPostCreatedAsync(p.Id, h.Id, null, new[] { bot.Id })); });
            await Check(solicited, true, async h => { var r = await PostAsync(bot.Id); var p = await PostAsync(h.Id, parentId: r.Id); await Run<IAiAgentEvents>(s => s.OnPostCreatedAsync(p.Id, h.Id, r.Id, Array.Empty<int>())); });
            await Check(solicited, true, async h => { var r = await fx.CreateReviewAsync(h.Id, game.Id, $"@{bot.Username} ne dersin"); await Run<IAiAgentEvents>(s => s.OnReviewCreatedAsync(r.Id, h.Id)); });
            await Check(solicited, true, async h => { var r = await ReviewAsync(bot.Id); var c = await ReviewCommentAsync(r.Id, h.Id); await Run<IAiAgentEvents>(s => s.OnReviewCommentCreatedAsync(r.Id, c.Id, h.Id)); });
            await Check(solicited, true, async h => { var l = await ListAsync(_third.Id); var root = await ListCommentAsync(l.Id, bot.Id); var c = await ListCommentAsync(l.Id, h.Id, root.Id); await Run<IAiAgentEvents>(s => s.OnListCommentCreatedAsync(l.Id, c.Id, h.Id, root.Id)); });
            // Bot kendiliginden (ilk gonderi, ilk inceleme, ilk dolu liste: olasiliksiz)
            await Check(spontaneous, false, async h => { var p = await PostAsync(h.Id); await Run<IAiAgentEvents>(s => s.OnPostCreatedAsync(p.Id, h.Id, null, Array.Empty<int>())); });
            await Check(spontaneous, false, async h => { var r = await fx.CreateReviewAsync(h.Id, game.Id, "ilk incelemem"); await Run<IAiAgentEvents>(s => s.OnReviewCreatedAsync(r.Id, h.Id)); });
            await Check(spontaneous, false, async h => { var l = await FilledListAsync(h.Id); await Run<IAiAgentEvents>(s => s.OnListGameAddedAsync(l.Id, h.Id)); });
        }
        finally
        {
            await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => x.AgentsEnabled = false));
        }
    }

    private async Task<UserList> FilledListAsync(int ownerId)
    {
        var list = await ListAsync(ownerId);
        for (var i = 0; i < 3; i++) await AddAsync(new UserListGame { UserListId = list.Id, GameId = (await fx.CreateGameAsync()).Id, AddedAt = DateTime.UtcNow });
        return list;
    }

    /// <summary>Tercih gorev kuyruktayken degistiyse islemci modele gitmeden birakir.</summary>
    [Theory]
    [InlineData(AiInteractionLevel.Anytime, true, true)]
    [InlineData(AiInteractionLevel.OnlyWhenIStart, true, false)]
    [InlineData(AiInteractionLevel.Off, false, false)]
    public async Task Bot_processor_follows_the_reply_preference(AiInteractionLevel level, bool solicited, bool spontaneous)
    {
        var bot = await BotAsync();

        async Task Check(bool reachesModel, AiAgentTask task)
        {
            if (reachesModel) await Assert.ThrowsAsync<NullReferenceException>(() => ProcessTaskAsync(task, bot.Id));
            else Assert.Equal(AiAgentTaskStatus.Skipped, await ProcessTaskAsync(task, bot.Id));
        }

        foreach (var isSolicited in new[] { true, false })
        {
            var expected = isSolicited ? solicited : spontaneous;
            var human = await ConsentingAsync(u => u.AiReplyLevel = level);
            var post = await PostAsync(human.Id);
            var review = await ReviewAsync(human.Id);
            await Check(expected, new AiAgentTask { Type = AiAgentTaskType.ReplyToPost, TargetUserId = human.Id, TargetPostId = post.Id, IsSolicited = isSolicited });
            await Check(expected, new AiAgentTask { Type = AiAgentTaskType.CommentOnReview, TargetUserId = human.Id, TargetReviewId = review.Id, IsSolicited = isSolicited });
        }

        var owner = await ConsentingAsync(u => u.AiReplyLevel = level);
        var ownerList = await FilledListAsync(owner.Id);
        await Check(spontaneous, new AiAgentTask { Type = AiAgentTaskType.CommentOnList, TargetUserId = owner.Id, TargetListId = ownerList.Id });

        var botReview = await ReviewAsync(bot.Id);
        var comment = await ReviewCommentAsync(botReview.Id, owner.Id);
        await Check(solicited, new AiAgentTask { Type = AiAgentTaskType.CommentOnReview, TargetUserId = owner.Id, TargetReviewId = botReview.Id, TargetCommentId = comment.Id, IsSolicited = true });

        // Baskasinin etiketi gonderi/liste sahibini "baslatan" yapmaz.
        var guest = await ConsentingAsync();
        var ownerPost = await PostAsync(owner.Id);
        await PostAsync(guest.Id, parentId: ownerPost.Id);
        await Check(level == AiInteractionLevel.Anytime, new AiAgentTask { Type = AiAgentTaskType.ReplyToPost, TargetUserId = guest.Id, TargetPostId = ownerPost.Id, IsSolicited = true });
        var guestComment = await ListCommentAsync(ownerList.Id, guest.Id);
        await Check(level != AiInteractionLevel.Off, new AiAgentTask { Type = AiAgentTaskType.CommentOnList, TargetUserId = guest.Id, TargetListId = ownerList.Id, TargetCommentId = guestComment.Id, IsSolicited = true });
    }

    [Theory]
    [InlineData(AiInteractionLevel.Anytime, true, true)]
    [InlineData(AiInteractionLevel.OnlyWhenIStart, true, false)]
    [InlineData(AiInteractionLevel.Off, false, false)]
    public async Task Bot_messages_follow_the_message_preference(AiInteractionLevel level, bool replies, bool unsolicited)
    {
        // Kendiliginden DM adayi yalniz bu kisi olsun.
        await using (var db = fx.CreateContext())
            await db.Users.Where(u => u.AllowAiInteraction).ExecuteUpdateAsync(x => x.SetProperty(u => u.AllowAiInteraction, false));
        var human = await ConsentingAsync(u =>
        {
            u.AiMessageLevel = level;
            u.PreferredLocale = AiLanguage.Viewer() == AiLanguage.Tr ? "tr" : "en-US";
            u.MessageSetting = MessagePrivacySetting.Everyone;
        });
        var bot = await BotAsync();
        var max = (await Run<IAiSettingsProvider, AiSettings>(s => s.GetAsync())).MaxUnsolicitedDmPerUserPerWeek;
        await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => { x.AgentsEnabled = true; x.MaxUnsolicitedDmPerUserPerWeek = 5; }));
        try
        {
            foreach (var type in new[] { AiAgentTaskType.WelcomeDirectMessage, AiAgentTaskType.CasualDirectMessage })
            {
                if (unsolicited) await Assert.ThrowsAsync<NullReferenceException>(() => ProcessTaskAsync(new AiAgentTask { Type = type }, bot.Id));
                else Assert.Equal(AiAgentTaskStatus.Skipped, await ProcessTaskAsync(new AiAgentTask { Type = type }, bot.Id));
            }

            Task<MessageDto?> Send(int from, string to) => Run<ISocialService, MessageDto?>(s => s.SendMessageAsync(from, new MessageForCreationDto { RecipientUsername = to, Content = "selam" }));
            if (replies)
            {
                Assert.NotNull(await Send(human.Id, bot.Username));
                await Run<IAiAgentEvents>(s => s.OnDirectMessageAsync(human.Id, bot.Id, 1));
                await Assert.ThrowsAsync<NullReferenceException>(() => ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.ReplyToDirectMessage, TargetUserId = human.Id }, bot.Id));
                Assert.NotNull(await Send(bot.Id, human.Username));
            }
            else
            {
                await Assert.ThrowsAsync<InvalidOperationException>(() => Send(human.Id, bot.Username));
                await Run<IAiAgentEvents>(s => s.OnDirectMessageAsync(human.Id, bot.Id, 1));
                Assert.Equal(AiAgentTaskStatus.Skipped, await ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.ReplyToDirectMessage, TargetUserId = human.Id }, bot.Id));
                await Assert.ThrowsAsync<InvalidOperationException>(() => Send(bot.Id, human.Username));
            }
            await using var db = fx.CreateContext();
            Assert.Equal(replies, await db.AiAgentTasks.AnyAsync(t => t.TargetUserId == human.Id && t.Type == AiAgentTaskType.ReplyToDirectMessage));
        }
        finally
        {
            await Run<IAiSettingsProvider>(s => s.UpdateAsync(x => { x.AgentsEnabled = false; x.MaxUnsolicitedDmPerUserPerWeek = max; }));
        }
    }

    [Fact]
    public async Task Follow_and_like_permissions_and_the_endpoint()
    {
        var bot = await BotAsync();
        var human = await ConsentingAsync();
        await FollowRowAsync(bot.Id, human.Id);
        await FollowRowAsync(human.Id, bot.Id);
        var post = await PostAsync(human.Id);

        async Task<T> Profiles<T>(Func<ProfileService, Task<T>> work)
        {
            using var scope = _provider.CreateScope();
            var sp = scope.ServiceProvider;
            return await work(new ProfileService(sp.GetRequiredService<GGHubDbContext>(), null!, sp.GetRequiredService<IUserDtoEnricher>(),
                sp.GetRequiredService<IAiInteractionPolicy>(), null!, Microsoft.Extensions.Logging.Abstractions.NullLogger<ProfileService>.Instance, sp.GetRequiredService<IGamificationService>()));
        }

        var before = await Profiles(s => s.GetProfileAsync(human.Id));
        Assert.Equal((AiInteractionLevel.Anytime, AiInteractionLevel.Anytime, true, true), (before!.AiMessageLevel, before.AiReplyLevel, before.AiFollowEnabled, before.AiLikeEnabled));

        var after = await Profiles(s => s.UpdateAiPreferencesAsync(human.Id, new AiPreferencesDto { MessageLevel = AiInteractionLevel.Off, AllowFollow = false, AllowLike = false }));
        Assert.Equal((AiInteractionLevel.Off, AiInteractionLevel.Anytime, false, false), (after!.AiMessageLevel, after.AiReplyLevel, after.AiFollowEnabled, after.AiLikeEnabled));
        Assert.True(after.AllowAiInteraction);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Profiles(s => s.UpdateAiPreferencesAsync(human.Id, new AiPreferencesDto { ReplyLevel = (AiInteractionLevel)9 })));

        // Baskasi bu tercihleri gormez.
        var seen = await Profiles(s => s.GetProfileByUsernameAsync(human.Username, _third.Id));
        Assert.Null(seen!.AiMessageLevel);
        Assert.Null(seen.AiFollowEnabled);

        await using var db = fx.CreateContext();
        Assert.False(await db.Follows.AnyAsync(f => f.FollowerId == bot.Id && f.FolloweeId == human.Id));
        Assert.True(await db.Follows.AnyAsync(f => f.FollowerId == human.Id && f.FolloweeId == bot.Id));
        Assert.False(await Run<ISocialService, bool>(s => s.FollowUserAsync(bot.Id, human.Username)));

        // Begeni ve takip gorevleri tek aday kapaliyken bos doner.
        await db.Users.Where(u => u.Id != human.Id && u.AllowAiInteraction).ExecuteUpdateAsync(x => x.SetProperty(u => u.AllowAiInteraction, false));
        await db.Posts.Where(p => p.User.IsAiAgent).ExecuteDeleteAsync();
        Assert.Equal(AiAgentTaskStatus.Skipped, await ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.LikePost }, bot.Id));
        Assert.Equal(AiAgentTaskStatus.Skipped, await ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.FollowUser }, bot.Id));
        await db.Users.Where(u => u.Id == human.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.AiLikeEnabled, true).SetProperty(u => u.AiFollowEnabled, true));
        Assert.Equal(AiAgentTaskStatus.Done, await ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.LikePost }, bot.Id));
        Assert.Equal(AiAgentTaskStatus.Done, await ProcessTaskAsync(new AiAgentTask { Type = AiAgentTaskType.FollowUser }, bot.Id));
        Assert.True(await db.PostLikes.AnyAsync(l => l.PostId == post.Id && l.UserId == bot.Id));
    }

    [Fact]
    public async Task Club_hides_the_bots_the_viewer_blocked()
    {
        var blockedBot = await BotAsync();
        var openBot = await BotAsync();
        await PostAsync(blockedBot.Id, "engelli bot satiri");
        await PostAsync(openBot.Id, "acik bot satiri");
        // Acik bot engelli kisinin gonderisine yanit vermis: satir engelli kisinin sayfasina goturur.
        var theirs = await PostAsync(_target.Id);
        await PostAsync(openBot.Id, "engellinin altinda", parentId: theirs.Id);
        await AddAsync(new UserBlock { BlockerId = _viewer.Id, BlockedId = blockedBot.Id });
        await BlockRowAsync(byViewer: false);

        Task<AiClubDto> Club(int? viewer) => Run<AiClubService, AiClubDto>(s => s.GetClubAsync(viewer, CancellationToken.None));
        var mine = await Club(_viewer.Id);
        Assert.DoesNotContain(mine.Agents, a => a.User.Id == blockedBot.Id);
        Assert.Contains(mine.Agents, a => a.User.Id == openBot.Id);
        Assert.DoesNotContain(mine.RecentLines, l => l.Username == blockedBot.Username || l.RootPostId == theirs.Id);
        Assert.Contains(mine.RecentLines, l => l.Username == openBot.Username);

        var anonymous = await Club(null);
        Assert.Contains(anonymous.Agents, a => a.User.Id == blockedBot.Id);
        Assert.Contains(anonymous.RecentLines, l => l.Username == blockedBot.Username);
    }

    // ------------------------------------------------------------------ sahteler

    private sealed class RecordingHub : IHubNotificationService
    {
        public List<(int UserId, NotificationDto Dto)> Notifications { get; } = new();
        public List<(int UserId, int Count)> UnreadNotificationCounts { get; } = new();
        public List<int> Reads { get; } = new();
        public List<int> Messages { get; } = new();

        public Task SendMessageAsync(int recipientId, MessageDto message) { Messages.Add(recipientId); return Task.CompletedTask; }
        public Task SendNotificationAsync(int recipientId, NotificationDto notification) { Notifications.Add((recipientId, notification)); return Task.CompletedTask; }
        public Task UpdateUnreadMessageCountAsync(int userId, int count) => Task.CompletedTask;
        public Task UpdateUnreadNotificationCountAsync(int userId, int count) { UnreadNotificationCounts.Add((userId, count)); return Task.CompletedTask; }
        public Task UpdateConversationAsync(int userId, ConversationDto conversation) => Task.CompletedTask;
        public Task MessageReadAsync(int senderId, string readerUsername) { Reads.Add(senderId); return Task.CompletedTask; }
    }

    private sealed class RecordingPush : IPushNotificationService
    {
        public List<int> Sent { get; } = new();

        public Task RegisterTokenAsync(int userId, string token, string platform, string? locale = null) => Task.CompletedTask;
        public Task RemoveTokenAsync(string token) => Task.CompletedTask;
        public Task RemoveTokenForUserAsync(int userId, string token) => Task.CompletedTask;
        public Task SendToUserAsync(int userId, string title, string body, string? link = null, int? notificationId = null) { Sent.Add(userId); return Task.CompletedTask; }
        public Task SendLocalizedToUserAsync(int userId, string bodyKey, IDictionary<string, object?>? bodyArgs = null, string? link = null, int? notificationId = null, string? title = null) { Sent.Add(userId); return Task.CompletedTask; }
    }

    private sealed class StubGames(GGHubDbContext db) : IGameService
    {
        public Task<PaginatedResult<GameDto>> GetGamesAsync(GameQueryParams queryParams, int? userId = null) =>
            Task.FromResult(new PaginatedResult<GameDto> { Items = new List<GameDto>() });
        public Task<Game?> GetGameBySlugOrIdAsync(string idOrSlug) => Task.FromResult<Game?>(null);
        public Task<Game> GetOrCreateGameByRawgIdAsync(int rawgId) => db.Games.FirstAsync(g => g.RawgId == rawgId);
        public Task<string> TranslateGameDescriptionAsync(int gameId) => Task.FromResult(string.Empty);
        public Task<Game> EnsureGameExistsAsync(int rawgId, object? rawgDto = null) => db.Games.FirstAsync(g => g.RawgId == rawgId);        public Task<int> TryLiveCatalogIngestAsync(string searchTerm, bool exactNameOnly) => Task.FromResult(0);
        public Task<PaginatedResult<GameDto>> SearchGamesAsync(GameQueryParams queryParams, int? userId, bool allowLiveCatalog) =>
            Task.FromResult(new PaginatedResult<GameDto> { Items = new List<GameDto>() });
    }
}
