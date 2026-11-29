using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Services;
using Microsoft.Extensions.Caching.Memory;

namespace GGHub.Tests;

[Collection("gamification")]
public sealed class UserSuggestionTests(GamificationFixture fx)
{
    private Task<User> MemberAsync(Action<User>? configure = null) => fx.CreateUserAsync(u =>
    {
        u.IsEmailVerified = true;
        configure?.Invoke(u);
    });

    private async Task FollowAsync(params (int Follower, int Followee)[] pairs)
    {
        await using var db = fx.CreateContext();
        foreach (var (follower, followee) in pairs)
            db.Follows.Add(new Follow { FollowerId = follower, FolloweeId = followee, CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();
    }

    private async Task<List<GGHub.Application.Dtos.SuggestedUserDto>> SuggestAsync(int userId)
    {
        await using var db = fx.CreateContext();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        return (await new UserSuggestionService(db, cache).GetSuggestedUsersAsync(userId, 30)).ToList();
    }

    /// <summary>Canlidaki hata: yeni uye birkac bot takip edince liste bos kaliyordu.</summary>
    [Fact]
    public async Task New_member_who_only_follows_bots_still_gets_people()
    {
        var viewer = await MemberAsync();
        var stranger = await MemberAsync(); // hic takipcisi yok
        var bots = new List<User>();
        for (var i = 0; i < 20; i++) bots.Add(await MemberAsync(u => u.IsAiAgent = true));
        await FollowAsync(bots.SelectMany(a => bots.Where(b => b.Id != a.Id).Select(b => (a.Id, b.Id))).ToArray());
        await FollowAsync(bots.Take(3).Select(b => (viewer.Id, b.Id)).ToArray());

        var result = await SuggestAsync(viewer.Id);

        Assert.NotEmpty(result);
        Assert.DoesNotContain(result, r => r.IsAiAgent || bots.Any(b => b.Id == r.Id));
        Assert.DoesNotContain(result, r => r.Id == viewer.Id);
        Assert.Equal("new", Assert.Single(await SuggestAsync(viewer.Id), r => r.Id == stranger.Id).Reason);
    }

    [Fact]
    public async Task Unsuitable_profiles_are_never_suggested()
    {
        var viewer = await MemberAsync();
        var hidden = await MemberAsync(u => u.ProfileVisibility = ProfileVisibilitySetting.Private);
        var banned = await MemberAsync(u => u.IsBanned = true);
        var deleted = await MemberAsync(u => u.IsDeleted = true);
        var seeded = await MemberAsync(u => u.IsSeeded = true);
        var unverified = await MemberAsync(u => u.IsEmailVerified = false);
        var followed = await MemberAsync();
        var blocked = await MemberAsync();
        var blocker = await MemberAsync();
        await FollowAsync((viewer.Id, followed.Id), (hidden.Id, viewer.Id), (blocker.Id, viewer.Id));
        await using (var db = fx.CreateContext())
        {
            db.UserBlocks.Add(new UserBlock { BlockerId = viewer.Id, BlockedId = blocked.Id });
            db.UserBlocks.Add(new UserBlock { BlockerId = blocker.Id, BlockedId = viewer.Id });
            await db.SaveChangesAsync();
        }

        var ids = (await SuggestAsync(viewer.Id)).Select(r => r.Id).ToList();

        foreach (var user in new[] { hidden, banned, deleted, seeded, unverified, followed, blocked, blocker })
            Assert.DoesNotContain(user.Id, ids);
    }

    [Fact]
    public async Task Real_connections_rank_above_community_fill()
    {
        var viewer = await MemberAsync();
        var friend = await MemberAsync();
        var friendOfFriend = await MemberAsync();
        var follower = await MemberAsync();
        // Baglantisiz ama cok takip edilen, fotografli uye: yine de baglilarin arkasinda kalir.
        var star = await MemberAsync(u => { u.ProfileImageUrl = "https://example.test/a.png"; u.Bio = "bio"; });
        var crowd = new List<User>();
        for (var i = 0; i < 12; i++) crowd.Add(await MemberAsync());
        await FollowAsync(crowd.Select(c => (c.Id, star.Id)).ToArray());
        await FollowAsync((viewer.Id, friend.Id), (friend.Id, friendOfFriend.Id), (follower.Id, viewer.Id));

        var result = await SuggestAsync(viewer.Id);
        var order = result.Select(r => r.Id).ToList();

        Assert.Equal("mutual", result.Single(r => r.Id == friendOfFriend.Id).Reason);
        Assert.Equal("follows_you", result.Single(r => r.Id == follower.Id).Reason);
        Assert.True(order.IndexOf(friendOfFriend.Id) < order.IndexOf(star.Id));
        Assert.True(order.IndexOf(follower.Id) < order.IndexOf(star.Id));
    }

    [Fact]
    public async Task Order_is_stable_within_the_same_day()
    {
        var viewer = await MemberAsync();
        for (var i = 0; i < 5; i++) await MemberAsync();

        var first = (await SuggestAsync(viewer.Id)).Select(r => r.Id).ToList();
        var second = (await SuggestAsync(viewer.Id)).Select(r => r.Id).ToList();

        Assert.Equal(first, second);
    }
}
