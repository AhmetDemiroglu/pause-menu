using GGHub.Application.Dtos.SiteAnalytics;
using GGHub.Core.Entities;
using GGHub.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace GGHub.Tests;

/// <summary>
/// Site analitigi bot ayiklamasi. Kural: oturumda insan kaniti (engage, page_leave, action ya da giris
/// yapmis kullanici) yoksa oturum bottur. Sayfayi acip kapatan tarayici botlari yalniz page_view birakir.
/// Kural iki ayri yolda yazili (EF ve ham SQL); testler ikisinin ayni sonucu verdigini de dogrular.
/// Olaylar 2020'ye yazilir: "su an aktif" sayaci ve diger testlerin verisi karismaz.
/// </summary>
[Collection("gamification")]
public sealed class SiteAnalyticsTests(GamificationFixture fx) : IAsyncLifetime
{
    private static readonly DateTime Day = new(2020, 3, 10, 12, 0, 0, DateTimeKind.Utc);

    private readonly Guid _loneView = Guid.NewGuid();
    private readonly Guid _viewLeave = Guid.NewGuid();
    private readonly Guid _viewEngage = Guid.NewGuid();
    private readonly Guid _signedInLoneView = Guid.NewGuid();
    private readonly Guid _uaBot = Guid.NewGuid();
    private readonly Guid _leaveOutsideRange = Guid.NewGuid();
    private readonly Guid _viewAction = Guid.NewGuid();
    private readonly Guid _twoViewsNoEvidence = Guid.NewGuid();

    public async Task InitializeAsync()
    {
        await using var db = fx.CreateContext();
        await db.SiteEvents.ExecuteDeleteAsync();

        db.SiteEvents.AddRange(
            // Yalniz sayfayi acti: bot.
            Event(_loneView, "page_view", 0),
            // Sekmeyi gizledi (ayrilis geldi): insan.
            Event(_viewLeave, "page_view", 0), Event(_viewLeave, "page_leave", 30, dwellMs: 30_000, scroll: 60),
            // Fare/dokunma/klavye girdisi: insan.
            Event(_viewEngage, "page_view", 0), Event(_viewEngage, "engage", 2),
            // Giris yapmis kullanici tek sayfa: insan.
            Event(_signedInLoneView, "page_view", 0, userId: 424242),
            // UA bot listesinde: ayrilisi olsa da bot.
            Event(_uaBot, "page_view", 0, isBot: true), Event(_uaBot, "page_leave", 5, isBot: true, dwellMs: 5_000, scroll: 10),
            // Kanit tarih araliginin DISINDA: oturum yine insan.
            Event(_leaveOutsideRange, "page_view", 0), Event(_leaveOutsideRange, "page_leave", 60 * 60 * 24 * 10, dwellMs: 1_000, scroll: 5),
            // Arama yapti: insan.
            Event(_viewAction, "page_view", 0, route: "/discover"), Event(_viewAction, "action", 4, route: "/discover", action: "search"),
            // Iki sayfa acti ama hicbir kanit yok: bot.
            Event(_twoViewsNoEvidence, "page_view", 0), Event(_twoViewsNoEvidence, "page_view", 1, route: "/discover"));
        await db.SaveChangesAsync();
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Kanitsiz_oturumlar_raporlardan_duser()
    {
        await using var db = fx.CreateContext();
        var service = new SiteAnalyticsService(db, NullLogger<SiteAnalyticsService>.Instance);
        var filter = Range();

        var summary = await service.GetSummaryAsync(filter);
        Assert.Equal(5, summary.Sessions);
        Assert.Equal(5, summary.PageViews);
        // Elenen olaylar: tek goruntuleme (1) + UA bot (2) + kanitsiz iki goruntuleme (2).
        Assert.Equal(5, summary.BotHits);
        Assert.Equal(0, summary.ActiveNow);

        // Ham SQL yolu (oturum listesi) EF yolu (ozet) ile ayni oturumlari gormeli.
        var sessions = await service.GetSessionsAsync(Range(pageSize: 100));
        Assert.Equal(5, sessions.TotalCount);
        var ids = sessions.Items.Select(s => s.SessionId).ToHashSet();
        Assert.Equal(new[] { _viewLeave, _viewEngage, _signedInLoneView, _leaveOutsideRange, _viewAction }.ToHashSet(), ids);
        Assert.All(sessions.Items, s => Assert.False(s.IsBot));

        var series = await service.GetTimeSeriesAsync(filter);
        Assert.Equal(5, series.Sum(p => p.Sessions));
        Assert.Equal(5, series.Sum(p => p.PageViews));

        var entries = await service.GetEntryPagesAsync(filter);
        Assert.Equal(5, entries.Sum(e => e.Sessions));
    }

    [Fact]
    public async Task Bot_dahil_edilince_kanitsiz_oturum_bot_rozetiyle_gorunur()
    {
        await using var db = fx.CreateContext();
        var service = new SiteAnalyticsService(db, NullLogger<SiteAnalyticsService>.Instance);

        var summary = await service.GetSummaryAsync(Range(includeBots: true));
        Assert.Equal(8, summary.Sessions);

        var sessions = await service.GetSessionsAsync(Range(includeBots: true, pageSize: 100));
        Assert.Equal(8, sessions.TotalCount);
        var bots = sessions.Items.Where(s => s.IsBot).Select(s => s.SessionId).ToHashSet();
        Assert.Equal(new[] { _loneView, _uaBot, _twoViewsNoEvidence }.ToHashSet(), bots);
    }

    [Fact]
    public async Task Tum_rapor_uclari_yeni_kuralla_calisir()
    {
        await using var db = fx.CreateContext();
        var service = new SiteAnalyticsService(db, NullLogger<SiteAnalyticsService>.Instance);
        var filter = Range();

        await service.GetHeatmapAsync(filter, 180);
        var sections = await service.GetSectionsAsync(filter);
        Assert.Equal(5, sections.Sum(s => s.PageViews));
        Assert.Equal(5, (await service.GetRoutesAsync(filter)).Sum(r => r.PageViews));
        // Kanitsiz iki goruntulemeli oturumun "/games/[id] -> /discover" gecisi sayilmamali.
        Assert.Empty(await service.GetTransitionsAsync(filter));
        await service.GetTopContentAsync("games", filter);
        Assert.Single(await service.GetActionsAsync(filter));
        var segments = await service.GetSegmentsAsync(filter);
        Assert.Equal(4, segments.Single(s => s.Segment == "anonymous").Sessions);
        Assert.Equal(1, segments.Single(s => s.Segment == "registered").Sessions);
        await service.GetTopUsersAsync(filter);
        Assert.Equal(5, (await service.GetExitPagesAsync(filter)).Sum(e => e.Sessions));
        foreach (var dimension in new[] { "channel", "country", "device", "browser", "platform", "language", "locale", "referrer" })
            Assert.Equal(5, (await service.GetBreakdownAsync(dimension, filter)).Sum(b => b.Sessions));
    }

    [Fact]
    public async Task Engage_olayi_kaydedilir_bilinmeyen_tip_kaydedilmez()
    {
        await using var db = fx.CreateContext();
        var service = new SiteAnalyticsService(db, NullLogger<SiteAnalyticsService>.Instance);
        var session = Guid.NewGuid();
        var context = new SiteEventContext { UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36" };

        await service.CollectAsync(new SiteEventForCreationDto { EventType = "engage", SessionId = session.ToString(), Route = "/games/[id]", PathKey = "ornek-oyun" }, context);
        await service.CollectAsync(new SiteEventForCreationDto { EventType = "uydurma", SessionId = session.ToString(), Route = "/" }, context);

        var stored = await db.SiteEvents.AsNoTracking().Where(e => e.SessionId == session).ToListAsync();
        var engage = Assert.Single(stored);
        Assert.Equal("engage", engage.EventType);
        Assert.Null(engage.DwellMs);

        await db.SiteEvents.Where(e => e.SessionId == session).ExecuteDeleteAsync();
    }

    private static SiteAnalyticsFilterParams Range(bool includeBots = false, int pageSize = 25) => new()
    {
        StartDate = Day.Date.AddDays(-1),
        EndDate = Day.Date.AddDays(1),
        IncludeBots = includeBots,
        PageSize = pageSize,
    };

    private static SiteEvent Event(Guid session, string type, int offsetSeconds, string route = "/games/[id]", int? userId = null,
        bool isBot = false, int? dwellMs = null, int? scroll = null, string? action = null) => new()
    {
        EventType = type,
        SessionId = session,
        OccurredAt = Day.AddSeconds(offsetSeconds),
        Route = route,
        PathKey = route == "/games/[id]" ? "ornek-oyun" : null,
        ActionName = action,
        UserId = userId,
        IsBot = isBot,
        DeviceType = "desktop",
        Browser = "chrome",
        Platform = "other",
        CountryCode = "TR",
        Language = "tr-TR",
        Locale = "tr",
        VisitorId = Guid.NewGuid(),
        DwellMs = dwellMs,
        ScrollDepth = scroll,
    };
}
