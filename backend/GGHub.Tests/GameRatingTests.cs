using GGHub.Application.Dtos;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Migrations;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Tests;

/// <summary>
/// Oyun puanina hangi incelemenin girdigi (GameScore.Counts): bot, banli ve silinmis hesap disarida,
/// profili gizli olan iceride. Canli ozet, saklanan ortalama, ban/ban kaldirma ve veri duzeltme
/// migration'i ayni sonucu vermeli.
/// </summary>
[Collection("gamification")]
public sealed class GameRatingTests(GamificationFixture fx)
{
    [Fact]
    public async Task Live_summary_skips_bots_banned_and_deleted_but_keeps_private_profiles()
    {
        var game = await fx.CreateGameAsync();
        await ReviewAsync(await fx.CreateUserAsync(), game.Id, 6);
        await ReviewAsync(await fx.CreateUserAsync(u => u.ProfileVisibility = ProfileVisibilitySetting.Private), game.Id, 10);
        await ReviewAsync(await fx.CreateUserAsync(u => u.IsBanned = true), game.Id, 1);
        await ReviewAsync(await fx.CreateUserAsync(u => u.IsDeleted = true), game.Id, 1);
        await ReviewAsync(await fx.CreateUserAsync(u => u.IsAiAgent = true), game.Id, 1);

        await using var db = fx.CreateContext();
        var summary = await ReviewsOnly(db).GetGameRatingSummaryAsync(game.Id);

        Assert.Equal((8d, 2), summary);
    }

    [Fact]
    public async Task Ban_removes_the_score_and_unban_brings_it_back()
    {
        var game = await fx.CreateGameAsync();
        var admin = await fx.CreateUserAsync();
        var target = await fx.CreateUserAsync();
        await ReviewAsync(await fx.CreateUserAsync(), game.Id, 6);
        await ReviewAsync(target, game.Id, 2);

        await using (var db = fx.CreateContext())
            await GameRatingStats.RecalculateAsync(db, new[] { game.Id });
        Assert.Equal((4d, 2), await StoredAsync(game.Id));

        await using (var db = fx.CreateContext())
            Assert.True(await new AdminService(db, null!, new FakeMediaStore())
                .BanUserAsync(target.Id, new BanUserRequestDto { Reason = "ornek ban gerekcesi" }, admin.Id));
        Assert.Equal((6d, 1), await StoredAsync(game.Id));

        await using (var db = fx.CreateContext())
            Assert.True(await new AdminService(db, null!, new FakeMediaStore()).UnbanUserAsync(target.Id, admin.Id));
        Assert.Equal((4d, 2), await StoredAsync(game.Id));
    }

    [Fact]
    public async Task Migration_sql_fixes_only_games_with_banned_or_deleted_reviews()
    {
        var mixed = await fx.CreateGameAsync();
        await ReviewAsync(await fx.CreateUserAsync(), mixed.Id, 6);
        await ReviewAsync(await fx.CreateUserAsync(u => u.IsBanned = true), mixed.Id, 2);

        var onlyBanned = await fx.CreateGameAsync();
        await ReviewAsync(await fx.CreateUserAsync(u => u.IsDeleted = true), onlyBanned.Id, 2);

        // Banli/silinmis incelemesi olmayan oyuna dokunulmaz (bilerek tutarsiz birakilan deger kalir).
        var untouched = await fx.CreateGameAsync();
        await ReviewAsync(await fx.CreateUserAsync(), untouched.Id, 6);

        await using var db = fx.CreateContext();
        await SetStoredAsync(db, mixed.Id, 4, 2);
        await SetStoredAsync(db, onlyBanned.Id, 2, 1);
        await SetStoredAsync(db, untouched.Id, 9, 9);

        await db.Database.ExecuteSqlRawAsync(ExcludeBannedUsersFromGameRatings.RecalculateSql);
        // Tekrar calistirilabilir olmali.
        await db.Database.ExecuteSqlRawAsync(ExcludeBannedUsersFromGameRatings.RecalculateSql);

        Assert.Equal((6d, 1), await StoredAsync(mixed.Id));
        Assert.Equal((0d, 0), await StoredAsync(onlyBanned.Id));
        Assert.Equal((9d, 9), await StoredAsync(untouched.Id));
    }

    // Ozet yalniz baglami kullanir; diger bagimliliklar bu testte cagrilmaz.
    private static ReviewService ReviewsOnly(GGHubDbContext db) =>
        new(db, null!, null!, null!, null!, null!, null!, null!);

    private async Task ReviewAsync(User user, int gameId, int rating)
    {
        await using var db = fx.CreateContext();
        db.Reviews.Add(new Review
        {
            UserId = user.Id, GameId = gameId, Content = "ornek inceleme", Rating = rating,
            CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow,
        });
        await db.SaveChangesAsync();
    }

    private async Task<(double Average, int Count)> StoredAsync(int gameId)
    {
        await using var db = fx.CreateContext();
        var g = await db.Games.AsNoTracking().SingleAsync(x => x.Id == gameId);
        return (g.AverageRating, g.RatingCount);
    }

    private static Task SetStoredAsync(GGHubDbContext db, int gameId, double average, int count) =>
        db.Games.Where(g => g.Id == gameId).ExecuteUpdateAsync(s => s
            .SetProperty(g => g.AverageRating, average)
            .SetProperty(g => g.RatingCount, count));
}
