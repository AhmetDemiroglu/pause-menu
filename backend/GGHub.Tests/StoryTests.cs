using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace GGHub.Tests;

/// <summary>
/// Hikayeler: geri sayim hedefinin okurken cozulmesi, yayinda olma kurali, gorunurluk salteri,
/// daire kurulumu, izlenme sayimi ve yeniden yayin.
/// </summary>
[Collection("gamification")]
public sealed class StoryTests(GamificationFixture fx) : IAsyncLifetime
{
    private const string Assets = "https://assets.example.test";

    private ServiceProvider _provider = null!;
    private FakeStoryPhotos _photos = null!;
    private User _admin = null!;
    private User _member = null!;
    private User _other = null!;

    public async Task InitializeAsync()
    {
        _photos = new FakeStoryPhotos();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddMemoryCache();
        services.AddDbContext<GGHubDbContext>(o =>
            o.UseNpgsql(fx.ConnectionString, n => n.EnableRetryOnFailure(3, TimeSpan.FromSeconds(2), null)));
        services.AddSingleton<IPhotoService>(_photos);
        services.AddScoped<IStoryService, StoryService>();
        _provider = services.BuildServiceProvider();

        await using (var db = fx.CreateContext())
        {
            await db.Stories.ExecuteDeleteAsync();
            await db.StorySettings.ExecuteDeleteAsync();
        }

        _admin = await fx.CreateUserAsync(u => u.Role = "Admin");
        _member = await fx.CreateUserAsync();
        _other = await fx.CreateUserAsync();
    }

    public async Task DisposeAsync()
    {
        await using (var db = fx.CreateContext())
        {
            await db.Stories.ExecuteDeleteAsync();
            await db.StorySettings.ExecuteDeleteAsync();
        }
        await _provider.DisposeAsync();
    }

    private async Task<T> Run<T>(Func<IStoryService, Task<T>> work)
    {
        using var scope = _provider.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<IStoryService>());
    }

    private Task Run(Func<IStoryService, Task> work) => Run<bool>(async s => { await work(s); return true; });

    private void ClearCache() => ((MemoryCache)_provider.GetRequiredService<IMemoryCache>()).Clear();

    private async Task<StoryFeedDto> FeedAsync(User? viewer = null, string? language = "tr")
    {
        ClearCache();
        return await Run(s => s.GetFeedAsync(viewer?.Id, viewer?.Role == "Admin", language));
    }

    private Task EveryoneAsync() => Run(s => s.UpdateSettingsAsync(new StorySettingsDto { Visibility = "everyone" }));

    private static StorySaveDto FreeDto(string name = "a") => new()
    {
        Kind = "free",
        MediaUrl = $"{Assets}/stories/{name}.webp",
        DurationSeconds = 20,
    };

    private static StorySaveDto CountdownDto(int gameId, string name = "c") => new()
    {
        Kind = "countdown",
        GameId = gameId,
        MediaUrl = $"{Assets}/stories/{name}.webp",
        DurationSeconds = 20,
        LinkToGame = true,
    };

    private async Task<StoryAdminDto> PublishFreeAsync(string name = "a", int hours = 48)
    {
        var story = await Run(s => s.CreateAsync(_admin.Id, FreeDto(name)));
        return await Run(s => s.PublishAsync(story.Id, new StoryPublishDto { LifetimeHours = hours }));
    }

    private async Task<Game> GameAsync(string? released)
    {
        var game = await fx.CreateGameAsync();
        await using var db = fx.CreateContext();
        await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, released));
        game.Released = released;
        return game;
    }

    private static string TurkeyDate(int daysFromToday) =>
        DateOnly.FromDateTime(DateTime.UtcNow.AddHours(3)).AddDays(daysFromToday).ToString("yyyy-MM-dd");

    // ------------------------------------------------------------------ tarih kurali

    /// <summary>Birim testlerinin "simdi"si: 2027-03-10 ve 2027-12-31 ilerde kalir.</summary>
    private static readonly DateTime Now = new(2026, 12, 3, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Target_IsMidnightInTurkey()
    {
        var target = StoryRelease.TargetUtc("2027-03-10", null, null, null, Now);
        Assert.Equal(new DateTime(2027, 3, 9, 21, 0, 0, DateTimeKind.Utc), target);
        Assert.Equal(DateTimeKind.Utc, target!.Value.Kind);
    }

    [Fact]
    public void Target_UsesReleaseTimeWhenGiven()
    {
        var target = StoryRelease.TargetUtc("2027-03-10", null, null, new TimeOnly(19, 30), Now);
        Assert.Equal(new DateTime(2027, 3, 10, 16, 30, 0, DateTimeKind.Utc), target);
    }

    [Fact]
    public void SystemDate_WinsOverManualDate()
    {
        var manual = new DateOnly(2027, 1, 1);
        Assert.Equal(new DateOnly(2027, 3, 10), StoryRelease.EffectiveDate("2027-03-10", null, manual, Now));
        Assert.True(StoryRelease.UsesSystemDate("2027-03-10", null, Now));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("2027")]
    [InlineData("2027-03")]
    [InlineData("TBA")]
    public void ManualDate_IsUsedWhenSystemDateIsMissingOrPartial(string? released)
    {
        var manual = new DateOnly(2027, 1, 1);
        Assert.Equal(manual, StoryRelease.EffectiveDate(released, null, manual, Now));
        Assert.False(StoryRelease.UsesSystemDate(released, null, Now));
        Assert.Null(StoryRelease.TargetUtc(released, null, null, null, Now));
    }

    [Fact]
    public void YearEndPlaceholder_IsNotACountdownTarget()
    {
        // IGDB "2027" duyurusunu 31 Aralik 2027 diye veriyor: sayac bir yil sayardi.
        Assert.True(StoryRelease.IsTentative("2027-12-31", null, Now));
        Assert.Null(StoryRelease.TargetUtc("2027-12-31", null, null, null, Now));
        Assert.Equal(2027, StoryRelease.TentativeYear("2027-12-31", null, Now));
        Assert.False(StoryRelease.UsesSystemDate("2027-12-31", null, Now));

        // Admin'in bildigi gun one gecer.
        var manual = new DateOnly(2027, 6, 5);
        Assert.Equal(manual, StoryRelease.EffectiveDate("2027-12-31", null, manual, Now));

        // Kesin tarih yer tutucu sayilmaz.
        Assert.False(StoryRelease.IsTentative("2027-03-10", null, Now));
        Assert.Null(StoryRelease.TentativeYear("2027-03-10", null, Now));
    }

    [Fact]
    public void UnconfirmedMark_HoldsOnlyWhileCatalogDateIsUnchanged()
    {
        Assert.True(StoryRelease.IsTentative("2027-03-31", "2027-03-31", Now));
        Assert.Null(StoryRelease.TargetUtc("2027-03-31", "2027-03-31", null, null, Now));
        Assert.Equal(2027, StoryRelease.TentativeYear("2027-03-31", "2027-03-31", Now));

        // Katalog gercek gunu yazdi: isaret tutmaz, sayac yeni tarihle baslar.
        Assert.False(StoryRelease.IsTentative("2027-04-20", "2027-03-31", Now));
        Assert.Equal(new DateTime(2027, 4, 19, 21, 0, 0, DateTimeKind.Utc), StoryRelease.TargetUtc("2027-04-20", "2027-03-31", null, null, Now));
    }

    [Fact]
    public void TentativeDate_EndsTheSameDayTheSiteCallsTheGameReleased()
    {
        var story = new Story
        {
            Kind = StoryKind.Countdown,
            Status = StoryStatus.Published,
            MediaUrl = "x",
            PublishedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc),
        };

        // 30 Aralik (Turkiye): tarih bekleniyor, hikaye durur, site de "cikmadi" der.
        var before = new DateTime(2026, 12, 30, 12, 0, 0, DateTimeKind.Utc);
        Assert.True(StoryRelease.IsTentative("2026-12-31", null, before));
        Assert.True(StoryRelease.IsActive(story, "2026-12-31", before));
        Assert.True(GameRelease.IsUnreleased("2026-12-31", null, before));

        // 31 Aralik 00:00 Turkiye: site "cikti" der, hikaye de kalkar.
        var on = new DateTime(2026, 12, 30, 21, 0, 0, DateTimeKind.Utc);
        Assert.False(GameRelease.IsUnreleased("2026-12-31", null, on));
        Assert.False(StoryRelease.IsTentative("2026-12-31", null, on));
        Assert.False(StoryRelease.IsActive(story, "2026-12-31", on));
    }

    [Fact]
    public void IsActive_FollowsStatusScheduleAndExpiry()
    {
        var now = new DateTime(2027, 1, 10, 12, 0, 0, DateTimeKind.Utc);
        Story Free(Action<Story>? change = null)
        {
            var story = new Story
            {
                Kind = StoryKind.Free,
                Status = StoryStatus.Published,
                MediaUrl = "x",
                PublishedAt = now.AddHours(-1),
                ExpiresAt = now.AddHours(1),
            };
            change?.Invoke(story);
            return story;
        }

        Assert.True(StoryRelease.IsActive(Free(), null, now));
        Assert.False(StoryRelease.IsActive(Free(s => s.Status = StoryStatus.Draft), null, now));
        Assert.False(StoryRelease.IsActive(Free(s => s.Status = StoryStatus.Unpublished), null, now));
        Assert.False(StoryRelease.IsActive(Free(s => s.PublishedAt = now.AddMinutes(1)), null, now));
        Assert.False(StoryRelease.IsActive(Free(s => s.ExpiresAt = now), null, now));
        Assert.False(StoryRelease.IsActive(Free(s => s.MediaUrl = null), null, now));
    }

    [Fact]
    public void IsActive_CountdownEndsAtReleaseUnlessKept()
    {
        var story = new Story
        {
            Kind = StoryKind.Countdown,
            Status = StoryStatus.Published,
            MediaUrl = "x",
            PublishedAt = new DateTime(2027, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        };
        var target = new DateTime(2027, 3, 9, 21, 0, 0, DateTimeKind.Utc);

        Assert.True(StoryRelease.IsActive(story, "2027-03-10", target.AddSeconds(-1)));
        Assert.False(StoryRelease.IsActive(story, "2027-03-10", target));

        // Kesin tarih yok: hikaye "tarih bekleniyor" haliyle durur.
        Assert.True(StoryRelease.IsActive(story, null, target.AddDays(-30)));
        Assert.True(StoryRelease.IsActive(story, "2027-12-31", target));

        story.KeepAfterReleaseHours = 24;
        Assert.True(StoryRelease.IsActive(story, "2027-03-10", target.AddHours(23)));
        Assert.False(StoryRelease.IsActive(story, "2027-03-10", target.AddHours(24)));
    }

    // ------------------------------------------------------------------ baglanti ve vekil

    [Theory]
    [InlineData("/news/gta", "/news/gta")]
    [InlineData("https://pausemenu.app/agenda?x=1", "/agenda?x=1")]
    [InlineData("https://www.pausemenu.app", "/")]
    [InlineData("https://store.steampowered.com/app/1", "https://store.steampowered.com/app/1")]
    [InlineData("  ", null)]
    public void Link_IsNormalized(string input, string? expected)
    {
        Assert.Equal(expected, StoryService.NormalizeLink(input));
    }

    [Theory]
    [InlineData("http://site.test/a")]
    [InlineData("javascript:alert(1)")]
    [InlineData("//evil.test/a")]
    [InlineData("site.test/a")]
    public void Link_RejectsUnsafeValues(string input)
    {
        Assert.Throws<ArgumentException>(() => StoryService.NormalizeLink(input));
    }

    [Theory]
    [InlineData("https://media.rawg.io/media/games/a.jpg", true)]
    [InlineData("https://assets.example.test/stories/a.webp", true)]
    [InlineData("http://media.rawg.io/media/games/a.jpg", false)]
    [InlineData("https://media.rawg.io:8443/a.jpg", false)]
    [InlineData("https://user@media.rawg.io/a.jpg", false)]
    [InlineData("https://media.rawg.io.evil.test/a.jpg", false)]
    [InlineData("https://169.254.169.254/latest", false)]
    [InlineData("https://localhost/a.jpg", false)]
    [InlineData("", false)]
    public void ImageSource_AllowsOnlyKnownHosts(string url, bool expected)
    {
        Assert.Equal(expected, StoryImageSource.IsAllowed(url, Assets, out _));
    }

    // ------------------------------------------------------------------ gorunurluk

    [Fact]
    public async Task Feed_IsAdminOnlyByDefault()
    {
        await PublishFreeAsync();

        Assert.Empty((await FeedAsync()).Rings);
        Assert.Empty((await FeedAsync(_member)).Rings);
        Assert.Single((await FeedAsync(_admin)).Rings);
    }

    [Fact]
    public async Task Feed_FollowsVisibilitySwitch()
    {
        await PublishFreeAsync();

        await EveryoneAsync();
        Assert.Single((await FeedAsync()).Rings);
        Assert.Single((await FeedAsync(_member)).Rings);

        await Run(s => s.UpdateSettingsAsync(new StorySettingsDto { Visibility = "off" }));
        Assert.Empty((await FeedAsync(_admin)).Rings);

        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.UpdateSettingsAsync(new StorySettingsDto { Visibility = "x" })));
    }

    // ------------------------------------------------------------------ daireler

    [Fact]
    public async Task Feed_GroupsFreeStoriesInOneRingAndCountdownsPerGame()
    {
        await EveryoneAsync();
        await PublishFreeAsync("a");
        await PublishFreeAsync("b");

        var later = await GameAsync(TurkeyDate(40));
        var sooner = await GameAsync(TurkeyDate(5));
        foreach (var game in new[] { later, sooner })
        {
            var story = await Run(s => s.CreateAsync(_admin.Id, CountdownDto(game.Id, $"g{game.Id}")));
            await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));
        }

        var feed = await FeedAsync();

        // Sira yayinlanma sirasidir, geri sayim hedefi degil: once yayinlanan "later" one gecer.
        Assert.Equal(new[] { "official", $"game-{later.Id}", $"game-{sooner.Id}" }, feed.Rings.Select(r => r.Id));
        Assert.Equal(2, feed.Rings[0].Items.Count);
        Assert.All(feed.Rings[0].Items, i => Assert.Null(i.Countdown));

        var ring = feed.Rings[2];
        Assert.Equal("game", ring.Kind);
        Assert.Equal(sooner.Name, ring.Title);
        var item = Assert.Single(ring.Items);
        Assert.Equal("countdown", item.Kind);
        Assert.Equal("image", item.MediaType);
        Assert.Equal(StoryRelease.TargetUtc(sooner.Released, null, null, null, DateTime.UtcNow), item.Countdown!.TargetUtc);
        Assert.Equal("game", item.Link!.Kind);
        Assert.Equal($"/games/{sooner.Slug}", item.Link.Url);
    }

    [Fact]
    public async Task Countdown_FollowsCatalogDateAndLeavesWhenReleased()
    {
        await EveryoneAsync();
        var game = await GameAsync(TurkeyDate(10));
        var story = await Run(s => s.CreateAsync(_admin.Id, CountdownDto(game.Id)));
        await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));

        // Katalog isi tarihi erteledi: hikayeye dokunulmadan hedef kayar.
        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(25)));
        }
        var moved = Assert.Single((await FeedAsync()).Rings).Items[0].Countdown!.TargetUtc;
        Assert.Equal(StoryRelease.TargetUtc(TurkeyDate(25), null, null, null, DateTime.UtcNow), moved);

        // Oyun cikti: geri sayim kendiliginden kalkar ve arsive duser.
        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(-1)));
        }
        Assert.Empty((await FeedAsync()).Rings);

        var archived = await Run(s => s.GetAsync(story.Id));
        Assert.Equal("archived", archived.State);
        Assert.Equal("released", archived.ArchiveReason);
    }

    [Fact]
    public async Task Countdown_ManualDateWorksUntilCatalogHasOne()
    {
        await EveryoneAsync();
        var game = await GameAsync(null);
        var dto = CountdownDto(game.Id);

        var story = await Run(s => s.CreateAsync(_admin.Id, dto));

        // Tarihsiz oyun da yayinlanir: sayac yerine "tarih bekleniyor" plakasi gider.
        var waiting = await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));
        Assert.Equal("live", waiting.State);
        Assert.True(waiting.DatePending);
        Assert.Null(waiting.TargetUtc);
        var ring = Assert.Single((await FeedAsync()).Rings);
        Assert.Null(ring.Items[0].Countdown);
        Assert.NotNull(ring.Items[0].CountdownPending);
        Assert.Null(ring.Items[0].CountdownPending!.Year);
        Assert.Null(ring.TargetUtc);
        Assert.Null(ring.ReleaseYear);

        dto.ManualReleaseDate = TurkeyDate(12);
        dto.ReleaseTime = "19:00";
        var saved = await Run(s => s.UpdateAsync(story.Id, dto));
        Assert.False(saved.UsesSystemDate);
        Assert.False(saved.DatePending);
        Assert.Equal("19:00", saved.ReleaseTime);

        var manualItem = Assert.Single((await FeedAsync()).Rings).Items[0];
        Assert.Null(manualItem.CountdownPending);
        Assert.Equal(StoryRelease.TargetUtc(null, null, DateOnly.Parse(TurkeyDate(12)), new TimeOnly(19, 0), DateTime.UtcNow), manualItem.Countdown!.TargetUtc);

        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(30)));
        }
        var systemTarget = Assert.Single((await FeedAsync()).Rings).Items[0].Countdown!.TargetUtc;
        Assert.Equal(StoryRelease.TargetUtc(TurkeyDate(30), null, null, new TimeOnly(19, 0), DateTime.UtcNow), systemTarget);
        Assert.True((await Run(s => s.GetAsync(story.Id))).UsesSystemDate);
    }

    [Fact]
    public async Task Countdown_WaitsOnYearOnlyDateThenStartsWhenCatalogHasTheDay()
    {
        await EveryoneAsync();
        var year = DateTime.UtcNow.Year + 1;
        var game = await GameAsync($"{year}-12-31");
        var story = await Run(s => s.CreateAsync(_admin.Id, CountdownDto(game.Id)));
        var published = await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));
        Assert.True(published.DatePending);
        Assert.Equal(year, published.TentativeYear);

        var ring = Assert.Single((await FeedAsync()).Rings);
        Assert.Null(ring.Items[0].Countdown);
        Assert.Equal(year, ring.Items[0].CountdownPending!.Year);
        Assert.Null(ring.TargetUtc);
        Assert.Equal(year, ring.ReleaseYear);

        // Katalog gunu yazdi: hikayeye dokunulmadan sayac baslar.
        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(40)));
        }
        ring = Assert.Single((await FeedAsync()).Rings);
        Assert.Null(ring.Items[0].CountdownPending);
        Assert.Equal(StoryRelease.TargetUtc(TurkeyDate(40), null, null, null, DateTime.UtcNow), ring.Items[0].Countdown!.TargetUtc);
        Assert.Equal(ring.Items[0].Countdown!.TargetUtc, ring.TargetUtc);
        Assert.Null(ring.ReleaseYear);
    }

    [Fact]
    public async Task Countdown_UnconfirmedMarkWaitsUntilCatalogDateChanges()
    {
        await EveryoneAsync();
        var game = await GameAsync(TurkeyDate(20));
        var dto = CountdownDto(game.Id);
        dto.UnconfirmedRelease = TurkeyDate(20);
        var story = await Run(s => s.CreateAsync(_admin.Id, dto));
        await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));

        var item = Assert.Single((await FeedAsync()).Rings).Items[0];
        Assert.Null(item.Countdown);
        Assert.NotNull(item.CountdownPending);
        Assert.Equal(TurkeyDate(20), (await Run(s => s.GetAsync(story.Id))).UnconfirmedRelease);

        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(50)));
        }
        item = Assert.Single((await FeedAsync()).Rings).Items[0];
        Assert.Null(item.CountdownPending);
        Assert.Equal(StoryRelease.TargetUtc(TurkeyDate(50), null, null, null, DateTime.UtcNow), item.Countdown!.TargetUtc);
    }

    [Fact]
    public async Task Countdown_HiddenSendsNoCounterButStillLeavesAtRelease()
    {
        await EveryoneAsync();
        var game = await GameAsync(TurkeyDate(15));
        var dto = CountdownDto(game.Id);
        dto.CountdownHidden = true;
        var story = await Run(s => s.CreateAsync(_admin.Id, dto));
        await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));

        var ring = Assert.Single((await FeedAsync()).Rings);
        Assert.Null(ring.Items[0].Countdown);
        Assert.Null(ring.Items[0].CountdownPending);
        Assert.Null(ring.TargetUtc);
        Assert.Null(ring.ReleaseYear);
        Assert.True((await Run(s => s.GetAsync(story.Id))).CountdownHidden);

        await using (var db = fx.CreateContext())
        {
            await db.Games.Where(g => g.Id == game.Id).ExecuteUpdateAsync(g => g.SetProperty(x => x.Released, TurkeyDate(-1)));
        }
        Assert.Empty((await FeedAsync()).Rings);
        Assert.Equal("released", (await Run(s => s.GetAsync(story.Id))).ArchiveReason);
    }

    [Fact]
    public async Task Feed_FiltersByLanguage()
    {
        await EveryoneAsync();
        var dto = FreeDto("tr");
        dto.Language = "tr";
        var story = await Run(s => s.CreateAsync(_admin.Id, dto));
        await Run(s => s.PublishAsync(story.Id, new StoryPublishDto()));

        Assert.Single((await FeedAsync(language: "tr-TR,tr;q=0.9")).Rings);
        Assert.Empty((await FeedAsync(language: "en-US")).Rings);
        Assert.Empty((await FeedAsync(language: null)).Rings);
    }

    // ------------------------------------------------------------------ izlenme

    [Fact]
    public async Task Views_CountUniqueMembersAndIgnoreAdmins()
    {
        await EveryoneAsync();
        var story = await PublishFreeAsync();

        await Run(s => s.RecordViewsAsync(_member.Id, false, new[] { story.Id }));
        await Run(s => s.RecordViewsAsync(_member.Id, false, new[] { story.Id, story.Id }));
        await Run(s => s.RecordViewsAsync(_other.Id, false, new[] { story.Id }));
        await Run(s => s.RecordViewsAsync(_admin.Id, true, new[] { story.Id }));
        await Run(s => s.RecordViewsAsync(_member.Id, false, new[] { 987654 }));

        Assert.Equal(2, (await Run(s => s.GetAsync(story.Id))).ViewCount);
        Assert.Equal(2, (await Run(s => s.ListAsync("live", 1, 20))).Items.Single().ViewCount);

        var viewers = await Run(s => s.GetViewersAsync(story.Id, 1, 20));
        Assert.Equal(2, viewers.TotalCount);
        Assert.DoesNotContain(viewers.Items, v => v.UserId == _admin.Id);

        Assert.Equal(new[] { story.Id }, (await FeedAsync(_member)).SeenIds);
        Assert.Equal(new[] { story.Id }, (await FeedAsync(_admin)).SeenIds);
        Assert.Empty((await FeedAsync()).SeenIds);
    }

    [Fact]
    public async Task Views_AreNotRecordedWhileHiddenFromViewer()
    {
        var story = await PublishFreeAsync();

        // Salter "yalniz adminler": uye bu hikayeyi goremez, izlenme de yazilamaz.
        await Run(s => s.RecordViewsAsync(_member.Id, false, new[] { story.Id }));
        Assert.Equal(0, (await Run(s => s.GetAsync(story.Id))).ViewCount);
    }

    [Fact]
    public async Task Republish_ResetsSeenAndKeepsCount()
    {
        await EveryoneAsync();
        var story = await PublishFreeAsync();
        await Run(s => s.RecordViewsAsync(_member.Id, false, new[] { story.Id }));

        var unpublished = await Run(s => s.UnpublishAsync(story.Id));
        Assert.Equal("archived", unpublished.State);
        Assert.Equal("unpublished", unpublished.ArchiveReason);
        Assert.Empty((await FeedAsync(_member)).Rings);

        await Task.Delay(30);
        var live = await Run(s => s.PublishAsync(story.Id, new StoryPublishDto { LifetimeHours = 24 }));
        Assert.Equal("live", live.State);
        Assert.Equal(1, live.ViewCount);

        var feed = await FeedAsync(_member);
        Assert.Single(feed.Rings);
        Assert.Empty(feed.SeenIds);
    }

    // ------------------------------------------------------------------ yonetim

    [Fact]
    public async Task List_ClassifiesStates()
    {
        var draft = await Run(s => s.CreateAsync(_admin.Id, FreeDto("d")));
        var live = await PublishFreeAsync("l");
        var scheduled = await Run(s => s.CreateAsync(_admin.Id, FreeDto("s")));
        await Run(s => s.PublishAsync(scheduled.Id, new StoryPublishDto { PublishAt = DateTime.UtcNow.AddDays(2), LifetimeHours = 24 }));
        var expired = await PublishFreeAsync("e");
        await using (var db = fx.CreateContext())
        {
            await db.Stories.Where(s => s.Id == expired.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.ExpiresAt, DateTime.UtcNow.AddMinutes(-1)));
        }

        var list = await Run(s => s.ListAsync("archived", 1, 20));
        Assert.Equal((1, 1, 1, 1), (list.LiveCount, list.ScheduledCount, list.DraftCount, list.ArchivedCount));
        Assert.Equal("expired", Assert.Single(list.Items).ArchiveReason);
        Assert.Equal(draft.Id, (await Run(s => s.ListAsync("draft", 1, 20))).Items.Single().Id);
        Assert.Equal(live.Id, (await Run(s => s.ListAsync("live", 1, 20))).Items.Single().Id);
        Assert.Equal(scheduled.Id, (await Run(s => s.ListAsync("scheduled", 1, 20))).Items.Single().Id);

        // Zamanlanmis hikaye henuz kimseye gorunmez.
        await EveryoneAsync();
        Assert.Single((await FeedAsync()).Rings.SelectMany(r => r.Items));
    }

    [Fact]
    public async Task Save_ValidatesInput()
    {
        var game = await GameAsync(TurkeyDate(10));

        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.CreateAsync(_admin.Id, new StorySaveDto { Kind = "video" })));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.CreateAsync(_admin.Id, new StorySaveDto { Kind = "countdown" })));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.CreateAsync(_admin.Id, new StorySaveDto { Kind = "countdown", GameId = -5 })));

        var foreign = FreeDto();
        foreign.MediaUrl = "https://evil.test/stories/a.webp";
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.CreateAsync(_admin.Id, foreign)));

        var slow = FreeDto();
        slow.DurationSeconds = 90;
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.CreateAsync(_admin.Id, slow)));

        var noImage = await Run(s => s.CreateAsync(_admin.Id, new StorySaveDto { Kind = "free" }));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.PublishAsync(noImage.Id, new StoryPublishDto())));

        var story = await Run(s => s.CreateAsync(_admin.Id, CountdownDto(game.Id)));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.UpdateAsync(story.Id, FreeDto())));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Run(s => s.GetAsync(987654)));

        var wild = CountdownDto(game.Id);
        wild.CountdownX = 7;
        wild.CountdownScale = double.NaN;
        wild.CountdownStyle = "hologram";
        var saved = await Run(s => s.UpdateAsync(story.Id, wild));
        Assert.Equal((1d, 1d, "glass"), (saved.CountdownX, saved.CountdownScale, saved.CountdownStyle));
    }

    [Fact]
    public async Task Publish_RejectsReleasedGameAndBadLifetime()
    {
        var released = await GameAsync(TurkeyDate(-3));
        var countdown = await Run(s => s.CreateAsync(_admin.Id, CountdownDto(released.Id)));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.PublishAsync(countdown.Id, new StoryPublishDto())));

        var free = await Run(s => s.CreateAsync(_admin.Id, FreeDto()));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.PublishAsync(free.Id, new StoryPublishDto { LifetimeHours = 0 })));
        await Assert.ThrowsAsync<ArgumentException>(() => Run(s => s.PublishAsync(free.Id, new StoryPublishDto { LifetimeHours = 24 * 31 })));
        await Assert.ThrowsAsync<ArgumentException>(() =>
            Run(s => s.PublishAsync(free.Id, new StoryPublishDto { PublishAt = DateTime.UtcNow.AddDays(120) })));
    }

    [Fact]
    public async Task ReplacedAndDeletedImagesAreRemovedFromStorage()
    {
        var dto = FreeDto("first");
        dto.BackgroundUrl = $"{Assets}/stories/bg.webp";
        var story = await Run(s => s.CreateAsync(_admin.Id, dto));

        dto.MediaUrl = $"{Assets}/stories/second.webp";
        await Run(s => s.UpdateAsync(story.Id, dto));
        Assert.Equal(new[] { $"{Assets}/stories/first.webp" }, _photos.Deleted);

        await Run(s => s.DeleteAsync(story.Id));
        Assert.Contains($"{Assets}/stories/second.webp", _photos.Deleted);
        Assert.Contains($"{Assets}/stories/bg.webp", _photos.Deleted);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Run(s => s.GetAsync(story.Id)));
    }

    private sealed class FakeStoryPhotos : IPhotoService
    {
        public List<string> Deleted { get; } = new();

        public bool IsStoryImageUrl(string? url) => url != null && url.StartsWith($"{Assets}/stories/", StringComparison.Ordinal);

        public Task DeleteStoryImageAsync(string? url)
        {
            if (!string.IsNullOrEmpty(url)) Deleted.Add(url);
            return Task.CompletedTask;
        }

        public Task<PostImageUploadResult> UploadStoryImageAsync(int userId, IFormFile file, int maxEdge) => throw new NotSupportedException();
        public Task<string> UploadProfilePhotoAsync(int userId, IFormFile file) => throw new NotSupportedException();
        public Task<string> UploadHeaderPhotoAsync(int userId, IFormFile file) => throw new NotSupportedException();
        public Task DeleteHeaderPhotoAsync(int userId) => throw new NotSupportedException();
        public Task<PostImageUploadResult> UploadPostImageAsync(int userId, IFormFile file) => throw new NotSupportedException();
    }
}
