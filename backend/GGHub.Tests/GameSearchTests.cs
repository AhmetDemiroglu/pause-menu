using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Services.News;
using GGHub.Infrastructure.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace GGHub.Tests;

/// <summary>
/// Oyun aramasi tek motordan gecer: ust cubuk, kesfet ve "listeye ekle" ayni sorguda ayni oyunlari
/// ayni sirayla dondurur. 3 Aralik 2026 hatasi: kesfette "marvels" hic sonuc vermiyordu, telefonda
/// egik kesme isaretiyle "Marvel’s" yalniz tek oyunu buluyordu; ust cubuk hepsini buluyordu.
/// </summary>
[Collection("gamification")]
public sealed class GameSearchTests(GamificationFixture fx) : IAsyncLifetime
{
    private const int BaseRawgId = 9_100_000;

    // Ad, cikis, bilinirlik (RawgAdded). "Marvel’s Avengers" katalogda egik kesme isaretiyle kayitli.
    private static readonly (string Name, string? Released, int Added)[] Catalog =
    {
        ("Marvel's Wolverine", "2026-09-15", 900),
        ("Marvel's Spider-Man", "2018-09-07", 10500),
        ("Marvel's Guardians of the Galaxy", "2021-10-26", 3000),
        ("Marvel's Spider-Man: Miles Morales", "2020-11-12", 5000),
        ("Marvel’s Avengers", "2020-09-04", 2500),
        ("Marvel's Iron Man VR", "2020-07-03", 209),
        ("The Witcher 3: Wild Hunt", "2015-05-18", 22000),
        ("Grand Theft Auto VI", "2027-05-26", 8000),
        ("Baldur's Gate III", "2023-08-03", 9000),
        ("Hades II", "2025-09-25", 4000),
        ("Minecraft", "2011-11-18", 15000),
        ("Elden Ring", "2022-02-25", 14000),
        ("Ring Fit Adventure", "2019-10-18", 800),
    };

    // Haber testi icin: adi, kaynaklardaki kisa bicimle ("Iron Man") birebir ayni olan eski oyun.
    private const string OldIronMan = "Iron Man";

    public async Task InitializeAsync()
    {
        await using var db = fx.CreateContext();
        if (await db.Games.AnyAsync(g => g.RawgId == BaseRawgId)) return;

        for (var i = 0; i < Catalog.Length; i++)
        {
            var (name, released, added) = Catalog[i];
            db.Games.Add(new Game
            {
                RawgId = BaseRawgId + i,
                Slug = "search-test-" + string.Join('-', GameSearchKeys.Tokenize(name)),
                Name = name,
                Released = released,
                RawgAdded = added,
                BackgroundImage = $"https://img.test/{i}.jpg",
            });
        }
        await db.SaveChangesAsync();
    }

    public Task DisposeAsync() => Task.CompletedTask;

    private async Task<IAsyncDisposable> WithGameAsync(string name, string? released, int rawgId)
    {
        await using var db = fx.CreateContext();
        db.Games.Add(new Game
        {
            RawgId = rawgId, Slug = $"search-test-extra-{rawgId}", Name = name, Released = released,
            RawgAdded = 284, BackgroundImage = "https://img.test/extra.jpg",
        });
        await db.SaveChangesAsync();
        return new Removal(fx, rawgId);
    }

    private sealed class Removal(GamificationFixture fx, int rawgId) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync()
        {
            await using var db = fx.CreateContext();
            await db.Games.Where(g => g.RawgId == rawgId).ExecuteDeleteAsync();
        }
    }

    private static RawgGameService GameService(GGHubDbContext db, IMemoryCache cache, IIgdbCatalogService igdb) => new(
        new PlainHttpClientFactory(),
        Options.Create(new RawgApiSettings()),
        db,
        null!,
        NullLogger<RawgGameService>.Instance,
        cache,
        new NoSteam(),
        Options.Create(new SteamCatalogSettings { OnDemandEnabled = false }),
        igdb);

    private async Task<List<string>> TopbarAsync(string query, IIgdbCatalogService? igdb = null)
    {
        await using var db = fx.CreateContext();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var search = new SearchService(db, GameService(db, cache, igdb ?? new NoIgdb()));
        return (await search.SearchAsync(query)).Where(r => r.Type == "Oyun").Select(r => r.Title).ToList();
    }

    private async Task<(List<string> Names, int Total)> DiscoverAsync(string query, string? ordering = null, int page = 1, int pageSize = 8)
    {
        await using var db = fx.CreateContext();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var discover = new DiscoverService(db, cache, GameService(db, cache, new NoIgdb()));
        var result = await discover.DiscoverAsync(new DiscoverQueryParams { Search = query, Ordering = ordering, Page = page, PageSize = pageSize });
        return (result.Items.Select(g => g.Name).ToList(), result.TotalCount);
    }

    private async Task<List<string>> ListSearchAsync(string query)
    {
        await using var db = fx.CreateContext();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var result = await GameService(db, cache, new NoIgdb()).GetGamesAsync(new GameQueryParams { Search = query, Page = 1, PageSize = 8 });
        return result.Items.Select(g => g.Name).ToList();
    }

    [Theory]
    [InlineData("marvels")]
    [InlineData("marvel's")]
    [InlineData("marvel’s")]
    [InlineData("MARVELS")]
    [InlineData("Marvel`s")]
    public async Task Apostrophe_spelling_never_changes_the_result(string query)
    {
        var expected = await TopbarAsync("marvels");
        Assert.Equal(6, expected.Count);
        Assert.Contains("Marvel’s Avengers", expected);
        Assert.Contains("Marvel's Wolverine", expected);

        Assert.Equal(expected, await TopbarAsync(query));
        Assert.Equal(expected, (await DiscoverAsync(query)).Names);
        Assert.Equal(expected, await ListSearchAsync(query));
    }

    [Fact]
    public async Task Skipped_words_and_word_order_still_match()
    {
        // "marvels man": aradaki "iron" / "spider" atlandi.
        var skipped = (await DiscoverAsync("marvels man")).Names;
        Assert.Equal(
            new[] { "Marvel's Iron Man VR", "Marvel's Spider-Man", "Marvel's Spider-Man: Miles Morales" },
            skipped.OrderBy(n => n, StringComparer.Ordinal));
        Assert.Equal(skipped, await TopbarAsync("marvels man"));

        // Iki kelime de tuttuysa tek kelimesi tutanlar eklenmez: "elden ring" altina "Ring Fit" gelmez.
        Assert.Equal(new[] { "Elden Ring" }, (await DiscoverAsync("elden ring")).Names);

        Assert.Contains("Marvel's Spider-Man: Miles Morales", (await DiscoverAsync("morales spider")).Names);
        Assert.Equal("The Witcher 3: Wild Hunt", (await DiscoverAsync("witcher 3")).Names[0]);
        Assert.Equal("Grand Theft Auto VI", (await DiscoverAsync("gta 6")).Names[0]);
    }

    [Fact]
    public async Task One_wrong_word_or_a_typo_still_finds_the_game()
    {
        // Bir kelime tutmuyor ("marvls"): diger ikisi yeter.
        Assert.Contains("Marvel's Spider-Man", (await DiscoverAsync("marvls spider man")).Names);
        // Bitisik yazim: "spiderman" takma ad olarak kayitli.
        Assert.Contains("Marvel's Spider-Man", (await DiscoverAsync("marvels spiderman")).Names);
        // Bitisik yazim, takma ad yok: "ironman". Tek kelimesi tutan daha populer oyunlarin onunde.
        Assert.Equal("Marvel's Iron Man VR", (await DiscoverAsync("marvels ironman")).Names[0]);
        Assert.Equal("Marvel's Iron Man VR", (await DiscoverAsync("ironman")).Names[0]);
        // Yazim hatasi (pg_trgm).
        Assert.Contains("The Witcher 3: Wild Hunt", (await DiscoverAsync("witcer")).Names);
        Assert.Equal((await DiscoverAsync("witcer")).Names, await TopbarAsync("witcer"));
        // Adin icinde harf dizisi.
        Assert.Contains("Minecraft", (await DiscoverAsync("craft")).Names);
    }

    [Fact]
    public async Task Exact_matches_stay_above_relaxed_ones()
    {
        // "marvels iron man": tam uyan tek oyun en ustte; bir kelimesi tutmayan populer oyunlar altinda.
        var names = (await DiscoverAsync("marvels iron man")).Names;
        Assert.Equal("Marvel's Iron Man VR", names[0]);
        Assert.Contains("Marvel's Spider-Man", names);
    }

    [Fact]
    public async Task Discover_search_pages_and_sorts_the_same_matches()
    {
        var (all, total) = await DiscoverAsync("marvels", pageSize: 50);
        Assert.Equal(6, total);

        var (firstPage, firstTotal) = await DiscoverAsync("marvels", pageSize: 4);
        var (secondPage, _) = await DiscoverAsync("marvels", page: 2, pageSize: 4);
        Assert.Equal(6, firstTotal);
        Assert.Equal(all, firstPage.Concat(secondPage).ToList());

        var (byDate, _) = await DiscoverAsync("marvels", ordering: "-released", pageSize: 50);
        Assert.Equal("Marvel's Wolverine", byDate[0]);
        Assert.Equal(all.OrderBy(n => n), byDate.OrderBy(n => n));

        // Yalniz noktalama: bos sonuc, hata yok.
        Assert.Equal(0, (await DiscoverAsync("'’")).Total);
    }

    [Fact]
    public async Task Missing_game_is_requested_from_the_live_catalog()
    {
        await using var db = fx.CreateContext();
        async Task<GameSearchEngine.LiveCatalogNeed> NeedAsync(string query)
        {
            var parsed = GameSearch.Parse(query);
            return GameSearchEngine.NeedsLiveCatalog(parsed, await GameSearchEngine.RankAsync(db, db.Games.AsNoTracking(), parsed));
        }

        // Cok sonuclu genel arama disari cikmaz.
        Assert.Equal(GameSearchEngine.LiveCatalogNeed.None, await NeedAsync("marvels"));
        // Neredeyse hic sonuc yok: genis arama (eski kural).
        Assert.Equal(GameSearchEngine.LiveCatalogNeed.Broad, await NeedAsync("hades"));
        // Serinin 3+ oyunu var ama tam bu adla oyun yok: eski kural hic tetiklenmiyordu.
        Assert.Equal(GameSearchEngine.LiveCatalogNeed.ExactNameOnly, await NeedAsync("marvels man"));

        var broad = new IngestingIgdb(fx, "Hades", BaseRawgId + 500);
        await TopbarAsync("hades", broad);
        Assert.Equal(new[] { "hades" }, broad.BroadTerms);
        Assert.Empty(broad.ExactNames);

        // Kesfet katalogdan cikmaz: ayni sorgu orada canli kataloga hic sormaz.
        var quiet = new IngestingIgdb(fx, "Hades", BaseRawgId + 500);
        await using (var db2 = fx.CreateContext())
        {
            using var cache = new MemoryCache(new MemoryCacheOptions());
            var discover = new DiscoverService(db2, cache, GameService(db2, cache, quiet));
            Assert.Single((await discover.DiscoverAsync(new DiscoverQueryParams { Search = "hades" })).Items);
        }
        Assert.Empty(quiet.BroadTerms);
        Assert.Empty(quiet.ExactNames);

        // Tam adla istenen oyun eklenir ve AYNI aramada en ustte gelir.
        var exact = new IngestingIgdb(fx, "Marvel's Man", BaseRawgId + 501);
        try
        {
            var names = await TopbarAsync("marvels man", exact);
            Assert.Equal(new[] { "marvels man" }, exact.ExactNames);
            Assert.Empty(exact.BroadTerms);
            Assert.Equal("Marvel's Man", names[0]);
            Assert.Contains("Marvel's Iron Man VR", names);
        }
        finally
        {
            await using var cleanup = fx.CreateContext();
            await cleanup.Games.Where(g => g.RawgId == BaseRawgId + 501).ExecuteDeleteAsync();
        }
    }

    // ------------------------------------------------------------------ haber - oyun eslesmesi

    private static NewsImageStore Images() =>
        new(new ConfigurationBuilder().Build(), NullLogger<NewsImageStore>.Instance);

    private async Task<string?> NewsGameAsync(string officialName, string? nameInSources, string title, IIgdbCatalogService? live = null)
    {
        await using var db = fx.CreateContext();
        using var images = Images();
        var match = await images.FindCatalogGameAsync(db, officialName, nameInSources, new[] { title }, Array.Empty<string>(), default, live);
        return match?.Name;
    }

    [Fact]
    public async Task News_is_not_linked_to_a_different_edition_of_the_game()
    {
        // 3 Aralik 2026: "Marvel's Iron Man" haberi katalogda olmadigi icin "Marvel's Iron Man VR"a baglandi.
        Assert.Null(await NewsGameAsync("Marvel's Iron Man", "Iron Man", "Marvel's Iron Man gets its first trailer"));
        // Devam oyunu baska oyundur.
        Assert.Null(await NewsGameAsync("Hades", "Hades", "Hades gets a surprise update"));
    }

    [Fact]
    public async Task News_still_links_short_forms_and_subtitles()
    {
        Assert.Equal("Grand Theft Auto VI", await NewsGameAsync("Grand Theft Auto VI", "GTA 6", "GTA 6 trailer 3 released"));
        Assert.Equal("Grand Theft Auto VI", await NewsGameAsync("GTA 6", null, "GTA 6 trailer 3 released"));
        Assert.Equal("Baldur's Gate III", await NewsGameAsync("Baldur's Gate 3", null, "Baldur's Gate 3 patch 9 is out"));
        Assert.Equal("The Witcher 3: Wild Hunt", await NewsGameAsync("The Witcher 3", null, "The Witcher 3 gets a new expansion"));
        Assert.Equal("Marvel's Spider-Man: Miles Morales", await NewsGameAsync("Spider-Man: Miles Morales", null, "Spider-Man: Miles Morales comes to PC"));
        // Yazim farki: ad ayni kelimelerden olusuyor.
        Assert.Equal("Marvel’s Avengers", await NewsGameAsync("Marvel's Avengers", null, "Marvel's Avengers is delisted"));
        // Kaynakta gecmeyen ad aranmaz.
        Assert.Null(await NewsGameAsync("Minecraft", null, "A block building game is updated"));
    }

    [Fact]
    public async Task News_prefers_the_official_name_over_the_short_form_in_sources()
    {
        // Katalogda kaynaklardaki kisa bicimle ("Iron Man") birebir ayni adli ESKI oyun var.
        await using var old = await WithGameAsync(OldIronMan, "2008-05-02", BaseRawgId + 503);

        // Resmi ad baska oyun: eski "Iron Man"a da "Iron Man VR"a da baglanmaz.
        Assert.Null(await NewsGameAsync("Marvel's Iron Man", "Iron Man", "Marvel's Iron Man gets its first trailer"));

        // Canli katalog resmi adi getirirse o kazanir.
        var live = new IngestingIgdb(fx, "Marvel's Iron Man", BaseRawgId + 504);
        try
        {
            Assert.Equal("Marvel's Iron Man", await NewsGameAsync("Marvel's Iron Man", "Iron Man", "Marvel's Iron Man gets its first trailer", live));
            Assert.Equal(new[] { "marvels iron man" }, live.ExactNames);
        }
        finally
        {
            await using var cleanup = fx.CreateContext();
            await cleanup.Games.Where(g => g.RawgId == BaseRawgId + 504).ExecuteDeleteAsync();
        }

        // Haber gercekten eski oyun hakkindaysa (resmi ad o) ona baglanir.
        Assert.Equal(OldIronMan, await NewsGameAsync("Iron Man", null, "Iron Man from 2008 is delisted"));
        // Resmi ad alt baslikli uzun adin kisa hali: celiski yok, kabul.
        Assert.Equal("The Witcher 3: Wild Hunt", await NewsGameAsync("Witcher 3", "The Witcher 3: Wild Hunt", "The Witcher 3: Wild Hunt gets a patch"));
    }

    [Fact]
    public async Task News_adds_the_missing_game_before_falling_back()
    {
        var live = new IngestingIgdb(fx, "Marvel's Iron Man", BaseRawgId + 502);
        try
        {
            Assert.Equal("Marvel's Iron Man", await NewsGameAsync("Marvel's Iron Man", "Iron Man", "Marvel's Iron Man gets its first trailer", live));
            // Ikinci haber canli kataloga gitmeden ayni oyunu bulur.
            Assert.Equal("Marvel's Iron Man", await NewsGameAsync("Marvel's Iron Man", "Iron Man", "Marvel's Iron Man release window"));
            Assert.Single(live.ExactNames);
        }
        finally
        {
            await using var cleanup = fx.CreateContext();
            await cleanup.Games.Where(g => g.RawgId == BaseRawgId + 502).ExecuteDeleteAsync();
        }
    }

    [Fact]
    public void Existing_links_are_flagged_only_when_clearly_wrong()
    {
        string Text(string name) => GameSearchKeys.Build(name)!;

        // Yanlis bag: haberde "Marvel's Iron Man" geciyor, "VR" hic gecmiyor.
        Assert.Equal("marvels iron man", NewsImageStore.SuspectLinkQuery(Text("Marvel's Iron Man VR"),
            new[] { "Marvel's Iron Man gets its first trailer", "EA Motive showed the game today." }));
        Assert.Equal("hades", NewsImageStore.SuspectLinkQuery(Text("Hades II"), new[] { "Hades is free this week" }));

        // Dogru baglar: tam ad, rakam karsiligi, kisaltma, alt baslik, onek.
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Marvel's Iron Man VR"), new[] { "Marvel's Iron Man VR comes to Quest" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Grand Theft Auto V"), new[] { "Grand Theft Auto 5 sells 200 million" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Grand Theft Auto VI"), new[] { "GTA 6 trailer 3 released" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("The Witcher 3: Wild Hunt"), new[] { "The Witcher 3 gets a new expansion" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Marvel's Spider-Man 2"), new[] { "Spider-Man 2 PC port announced" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Hades II"), new[] { "Hades 2 leaves early access" }));
        // Emin olunamayan durum: dokunma.
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Grand Theft Auto V"), new[] { "Rockstar updates its launcher" }));

        // Canli kuru kosuda (3 Aralik 2026) yanlis alarm veren iki dogru bag: uzun alt baslik.
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Star Wars: Knights of the Old Republic II - The Sith Lords"),
            new[] { "Reason why BioWare rejected Knights of the Old Republic II revealed" }));
        Assert.Null(NewsImageStore.SuspectLinkQuery(Text("Dragon Quest VII: Fragments of the Forgotten Past"),
            new[] { "The evolution of Dragon Quest 7 across ports", "Fragments of the Forgotten Past arrived on 3DS." }));
        // Aradaki numara haberde yok: geri kalan ad haberde aynen geciyor.
        Assert.Equal("need for speed special edition", NewsImageStore.SuspectLinkQuery(Text("Need for Speed 2 Special Edition"),
            new[] { "Need for Speed Special Edition updated for modern PCs" }));
    }

    // ------------------------------------------------------------------ sahte servisler

    private sealed class PlainHttpClientFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new();
    }

    private sealed class NoSteam : ISteamCatalogService
    {
        public Task<int> SearchAndIngestAsync(string term, int maxIngest, CancellationToken ct = default) => Task.FromResult(0);
        public Task<Game?> IngestAppAsync(int steamAppId, CancellationToken ct = default, int? popularityHint = null) => Task.FromResult<Game?>(null);
        public Task<IReadOnlyList<int>> GetFeaturedAppIdsAsync(CancellationToken ct = default) => Task.FromResult<IReadOnlyList<int>>(Array.Empty<int>());
        public Task<IReadOnlyList<int>> GetComingSoonAppIdsAsync(int count, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<int>>(Array.Empty<int>());
        public Task<IReadOnlyList<int>> GetTopSellerAppIdsAsync(int count, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<int>>(Array.Empty<int>());
        public Task<int> RefreshUpcomingReleaseDatesAsync(int max, CancellationToken ct = default) => Task.FromResult(0);
    }

    private class NoIgdb : IIgdbCatalogService
    {
        public bool IsConfigured => true;
        public Task<(int Added, int Updated)> SyncReleaseWindowAsync(CancellationToken ct = default) => Task.FromResult((0, 0));
        public Task<int> EnrichExistingGamesAsync(int batchSize, CancellationToken ct = default) => Task.FromResult(0);
        public virtual Task<int> SearchAndIngestAsync(string term, int maxIngest, CancellationToken ct = default) => Task.FromResult(0);
        public Task<Game?> IngestBySlugOrNameAsync(string slugOrName, CancellationToken ct = default) => Task.FromResult<Game?>(null);
        public Task<int> SyncAnticipatedAsync(CancellationToken ct = default) => Task.FromResult(0);
        public virtual Task<(Game? Game, bool Added)> IngestExactNameAsync(string name, CancellationToken ct = default) => Task.FromResult<(Game?, bool)>((null, false));
        public Task EnrichGameAsync(Game game, CancellationToken ct = default) => Task.CompletedTask;
        public Task<Dictionary<int, double>> GetPopularitySignalsAsync(int limitPerType, CancellationToken ct = default) => Task.FromResult(new Dictionary<int, double>());
        public Task<int> SyncPopularAsync(int limitPerType, CancellationToken ct = default) => Task.FromResult(0);
        public Task<int> RepairShiftedReleaseDatesAsync(int batchSize, CancellationToken ct = default) => Task.FromResult(0);
        public Task<int> SyncTagsAsync(int batchSize, CancellationToken ct = default) => Task.FromResult(0);
    }

    /// <summary>Canli katalog yerine: yalniz adi tam tutan oyunu test veritabanina ekler.</summary>
    private sealed class IngestingIgdb(GamificationFixture fx, string gameName, int rawgId) : NoIgdb
    {
        public List<string> ExactNames { get; } = new();
        public List<string> BroadTerms { get; } = new();

        public override Task<int> SearchAndIngestAsync(string term, int maxIngest, CancellationToken ct = default)
        {
            BroadTerms.Add(term);
            return Task.FromResult(0);
        }

        public override async Task<(Game? Game, bool Added)> IngestExactNameAsync(string name, CancellationToken ct = default)
        {
            ExactNames.Add(GameSearchKeys.NormalizeName(name));
            if (GameSearchKeys.NormalizeName(name) != GameSearchKeys.NormalizeName(gameName)) return (null, false);

            await using var db = fx.CreateContext();
            var game = new Game
            {
                RawgId = rawgId,
                Slug = $"search-test-ingested-{rawgId}",
                Name = gameName,
                RawgAdded = 12,
                BackgroundImage = "https://img.test/ingested.jpg",
            };
            db.Games.Add(game);
            await db.SaveChangesAsync(ct);
            return (game, true);
        }
    }
}
