using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Services.News;
using GGHub.Infrastructure.Settings;
using GGHub.Worker;
using Microsoft.EntityFrameworkCore;
using Serilog;

// Pause Menu katalog botu.
//
// Neden ayri bir konsol projesi (WebAPI'yi tekrar calistirmak yerine):
//  1. Kestrel yok, yani port 7263 catismasi yok: IDE'den gelistirirken bot calismaya devam eder.
//  2. HTTP yuzeyi yok.
//  3. En onemlisi: Railway backend/Dockerfile ile GGHub.WebAPI'yi derliyor. Job'lar bu projede
//     oldugu icin Railway onlari CALISTIRAMAZ. Faturayi yukselten sey job'in kendisi degil,
//     prod container'inda 7/24 calismasiydi; bu ayrim o hata sinifini yapisal olarak kaldiriyor.
//
// Yalnizca gelistirici makinesinde calisir ve prod Railway Postgres'ine yazar (kasitli kurulum).

var builder = Host.CreateApplicationBuilder(args);

// Ayarlar ve gizli anahtarlar app dizininin DISINDA duruyor (~/.gghub-bot/appsettings.json).
// Sebep: "gghub-bot update" her seferinde app/ dizinine yeniden publish ediyor; config orada
// olsaydi her guncellemede silinirdi. Ayrica bu dosya repoya hic girmiyor.
var botHome = Environment.GetEnvironmentVariable("GGHUB_BOT_HOME")
    ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".gghub-bot");

builder.Configuration.AddJsonFile(Path.Combine(botHome, "appsettings.json"), optional: true, reloadOnChange: false);

builder.Services.AddSerilog((services, configuration) => configuration
    .ReadFrom.Configuration(builder.Configuration)
    .ReadFrom.Services(services));

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException(
        "ConnectionStrings:DefaultConnection eksik. ~/.gghub-bot/appsettings.json dosyasini kontrol et.");

builder.Services.AddDbContext<GGHubDbContext>(options =>
{
    options.UseNpgsql(connectionString, npgsql =>
    {
        npgsql.CommandTimeout(30);
        npgsql.EnableRetryOnFailure(maxRetryCount: 3, maxRetryDelay: TimeSpan.FromSeconds(5), errorCodesToAdd: null);
    });
});

builder.Services.AddHttpClient();

// Metacritic: cookie'siz named client (WebAPI'deki kayitla ayni).
builder.Services.AddHttpClient("Metacritic")
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { UseCookies = false });
builder.Services.AddScoped<IMetacriticService, MetacriticService>();

builder.Services.Configure<GeminiSettings>(builder.Configuration.GetSection("Gemini"));
builder.Services.AddMemoryCache();
builder.Services.AddScoped<IAiSettingsProvider, AiSettingsProvider>();
builder.Services.AddScoped<IGeminiBudgetService, GeminiBudgetService>();
builder.Services.AddHttpClient<IGeminiService, GeminiService>(client =>
{
    client.Timeout = TimeSpan.FromMinutes(3);
});

builder.Services.Configure<RawgApiSettings>(builder.Configuration.GetSection("RawgApiSettings"));
builder.Services.Configure<RawgImportSettings>(builder.Configuration.GetSection("Jobs:RawgImport"));
builder.Services.Configure<GameDetailBackfillSettings>(builder.Configuration.GetSection("Jobs:GameDetailBackfill"));
builder.Services.Configure<DescriptionTranslationSettings>(builder.Configuration.GetSection("Jobs:DescriptionTranslation"));
builder.Services.Configure<RawgUpcomingSyncSettings>(builder.Configuration.GetSection("Jobs:RawgUpcomingSync"));

// Steam katalog senkronu: WebAPI ile AYNI "SteamCatalog" bolumunden okur (Jobs:* degil),
// cunku ayarlarin bir kismi (OnDemandEnabled) WebAPI tarafinda da gecerli.
builder.Services.Configure<SteamCatalogSettings>(builder.Configuration.GetSection("SteamCatalog"));
builder.Services.AddHttpClient("Steam");
builder.Services.AddScoped<ISteamCatalogService, SteamCatalogService>();

// IGDB (Twitch): konsol ozel yapimlarin tek ucretsiz kaynagi. Kimlik bilgileri
// ~/.gghub-bot/appsettings.json icinde, repoda DEGIL.
builder.Services.Configure<IgdbSettings>(builder.Configuration.GetSection("Igdb"));
builder.Services.AddHttpClient("Igdb", client => client.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddScoped<IIgdbCatalogService, IgdbCatalogService>();

// Wikipedia: gundem vitrininin hype olcusu. Anahtarsiz; Wikimedia tanimlayici bir
// User-Agent istiyor, varsayilan (bos) User-Agent ile istekler reddediliyor.
builder.Services.Configure<HypeScoreSettings>(builder.Configuration.GetSection("Jobs:HypeScore"));
builder.Services.AddHttpClient("Wikipedia", client =>
{
    client.Timeout = TimeSpan.FromSeconds(30);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("PauseMenuCatalogBot/1.0 (https://pausemenu.app)");
});
builder.Services.AddScoped<IWikipediaHypeService, WikipediaHypeService>();
builder.Services.AddScoped<HypeScoreCalculator>();

// IndexNow: yeni inceleme/liste sayfalarini Bing'e bildirir. Son gonderim zamani bot dizininde
// durur (app/ dizininde degil, "gghub-bot update" onu siliyor).
builder.Services.Configure<IndexNowSettings>(builder.Configuration.GetSection("Jobs:IndexNow"));
builder.Services.PostConfigure<IndexNowSettings>(s => s.StatePath ??= Path.Combine(botHome, "indexnow-state.json"));
builder.Services.AddHttpClient("IndexNow", client => client.Timeout = TimeSpan.FromSeconds(60));

// Haber botu (Oyun dunyasindan haberler). Ana salter AiSettings.NewsEnabled (admin paneli, varsayilan
// kapali). R2 istemcisi NewsImageStore icinde TEMBEL kurulur: "R2" ayari yoksa Worker yine acilir,
// yalniz gorsel uretimi kapali kalir. Mac uyurken ayni turu GitHub Actions atar (--news-once).
builder.Services.AddSingleton<GeminiRateLimiter>();
builder.Services.AddHttpClient(NewsFeedReader.HttpClientName, client =>
{
    client.Timeout = TimeSpan.FromSeconds(20);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("PauseMenuNewsBot/1.0 (+https://pausemenu.app)");
    client.DefaultRequestHeaders.Accept.ParseAdd("application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
{
    AutomaticDecompression = System.Net.DecompressionMethods.All,
    MaxAutomaticRedirections = 5
});
builder.Services.AddSingleton<NewsImageStore>();
builder.Services.AddScoped<NewsFeedReader>();
builder.Services.AddScoped<NewsWriter>();
builder.Services.AddScoped<NewsIngestRunner>();

// Kosulsuz kaydediyoruz; "acik mi kapali mi" sorusunun tek cevap yeri appsettings.json olsun.
// Bunun calismasi icin her job'in Enabled bayragini KENDI ICINDE kontrol etmesi sart. Bayraklar
// eskiden burada (WebAPI Program.cs) kontrol ediliyordu; kayit yeri degisince kontrol tamamen
// kayboluyor ve job kapali sanilirken calisiyordu. Yeni job eklerken ExecuteAsync'in basina
// Enabled guard'ini koymayi unutma.
builder.Services.AddHostedService<MetacriticSyncJob>();
builder.Services.AddHostedService<GameDetailBackfillJob>();
builder.Services.AddHostedService<DescriptionTranslationJob>();
builder.Services.AddHostedService<FutureMetacriticCleanupJob>();
builder.Services.AddHostedService<SteamNewReleasesSyncJob>();
builder.Services.AddHostedService<RawgUpcomingSyncJob>();
builder.Services.AddHostedService<IgdbSyncJob>();
builder.Services.AddHostedService<IgdbEnrichJob>();
builder.Services.AddHostedService<GameTagSyncJob>();
builder.Services.AddHostedService<CatalogDedupeJob>();
builder.Services.AddHostedService<TrendScoreJob>();
builder.Services.AddHostedService<HypeScoreJob>();
builder.Services.AddHostedService<IndexNowJob>();
builder.Services.AddHostedService<NewsIngestJob>();

// RawgImportJob (genisleme/breadth) BILEREK kayitli degil. 4 stratejide de ~950. sayfada duruyor;
// oradaki oyunlari RAWG'de 13 kisi eklemis, kendi MinAdded=20 esigimizin altinda. Sayfa 5000'de
// bu sayi 0. Kalan ~750 bin oyun aramayi kirletir ve oneri algoritmasini guclendirmez.
// Checkpoint'ler RawgImportCheckpoints tablosunda duruyor; gerekirse buraya geri eklenebilir.

var host = builder.Build();

// "--status": ilerleme ve harcama ozetini bas, cik. Build() hosted service'leri BASLATMAZ
// (onu RunAsync yapiyor), yani bu mod hicbir job tetiklemez, sadece okur.
// Ozeti worker'in kendisine sorduruyoruz cunku baglanti dizesi zaten burada; alternatifi
// gghub-bot'un psql'e bagimli olmasiydi ve psql bu makinede kurulu degil.
if (args.Contains("--status"))
{
    await WorkerStatus.PrintAsync(host.Services);
    return 0;
}

// "--check-schema": bu derlemenin bekledigi migration'lar DB'de uygulanmis mi? Uygulanmissa 0,
// degilse 1 doner. HICBIR SEY YAZMAZ. Otomatik guncelleyici (gghub-bot autoupdate) yeni derlemeyi
// devreye almadan once bunu sorar: Railway yeni migration'i henuz uygulamadiysa eski bot calismaya
// devam eder, yeni derleme bir sonraki denemeye kalir.
if (args.Contains("--check-schema"))
{
    using var schemaScope = host.Services.CreateScope();
    var schemaDb = schemaScope.ServiceProvider.GetRequiredService<GGHubDbContext>();
    var pendingForCheck = (await schemaDb.Database.GetPendingMigrationsAsync()).ToList();

    if (pendingForCheck.Count > 0)
    {
        Console.WriteLine($"Bekleyen migration: {string.Join(", ", pendingForCheck)}");
        return 1;
    }

    Console.WriteLine("Sema guncel.");
    return 0;
}

// "--hype-report <yil> <ay>": o ayin oyunlarini hype skoruna gore siralar ve skorun hangi
// kaynaktan geldigini basar. HICBIR SEY YAZMAZ. "Bu oyun neden one cikti / neden cikmadi"
// sorusunun cevabi burada; agirliklari degistirmeden once ve sonra calistirilir.
// Hype kolonlarini okumadigi icin migration uygulanmadan once de calisir.
if (args.Contains("--hype-report"))
{
    var idx = Array.IndexOf(args, "--hype-report");
    if (idx + 2 >= args.Length
        || !int.TryParse(args[idx + 1], out var reportYear)
        || !int.TryParse(args[idx + 2], out var reportMonth)
        || reportMonth < 1 || reportMonth > 12)
    {
        Console.WriteLine("Kullanim: --hype-report <yil> <ay 1-12>");
        return 1;
    }

    await HypeReport.PrintAsync(host.Services, reportYear, reportMonth);
    return 0;
}

// "--recheck-metacritic <baslangic yyyy-MM-dd> [--apply]": remake'lere yanlislikla yazilmis
// orijinal puanlarini bulur (varsayilan kuru kosu). Bkz. MetacriticRecheck.
if (args.Contains("--recheck-metacritic"))
{
    var idx = Array.IndexOf(args, "--recheck-metacritic");
    if (idx + 1 >= args.Length || !DateTime.TryParse(args[idx + 1], out _))
    {
        Console.WriteLine("Kullanim: --recheck-metacritic <baslangic yyyy-MM-dd> [--apply]");
        return 1;
    }

    return await MetacriticRecheck.RunAsync(host.Services, args[idx + 1], args.Contains("--apply"));
}

// "--purge-usage <baslangic> <bitis>": Gemini harcama sayacindan belirtilen GUN ARALIGINI siler.
//
// Neden gerekli: sayac her API cagrisini ucretli sayar, ama hesap UCRETSIZ katmandayken Google
// hicbir sey faturalandirmiyor. 2026-08 ayinda hesap 13 Agustos'ta odemeli katmana gecti;
// 1-12 Agustos arasindaki ~395 TL sayacta duruyor, Google faturasinda YOK. Bu hayali harcama
// aylik tavani erken doldurup ceviriyi durdurdu (olculdu: sayac 989/989 TL derken Google 594/1000).
//
// Salt bu tabloyu ve yalnizca verilen araligi etkiler; once ne silinecegini yazar.
if (args.Contains("--purge-usage"))
{
    var idx = Array.IndexOf(args, "--purge-usage");
    if (idx + 2 >= args.Length)
    {
        Console.WriteLine("Kullanim: --purge-usage <baslangic yyyy-MM-dd> <bitis yyyy-MM-dd>  (iki ucu da DAHIL)");
        return 1;
    }

    var from = args[idx + 1];
    var to = args[idx + 2];

    using var purgeScope = host.Services.CreateScope();
    var purgeContext = purgeScope.ServiceProvider.GetRequiredService<GGHubDbContext>();

    var doomed = await purgeContext.GeminiUsages
        .Where(u => string.Compare(u.PeriodKey, from) >= 0 && string.Compare(u.PeriodKey, to) <= 0)
        .OrderBy(u => u.PeriodKey)
        .ToListAsync();

    if (doomed.Count == 0)
    {
        Console.WriteLine($"Bu aralikta kayit yok: {from} .. {to}");
        return 0;
    }

    Console.WriteLine($"Silinecek {doomed.Count} gun ({from} .. {to}):");
    decimal totalUsd = 0;
    foreach (var row in doomed)
    {
        Console.WriteLine($"  {row.PeriodKey}  {row.CallCount,7:N0} cagri  {row.SpentUsd,10:F4} USD");
        totalUsd += row.SpentUsd;
    }

    purgeContext.GeminiUsages.RemoveRange(doomed);
    var affected = await purgeContext.SaveChangesAsync();

    Console.WriteLine($"Silindi: {affected} satir, toplam {totalUsd:F4} USD sayactan dusuldu.");
    return 0;
}

var logger = host.Services.GetRequiredService<ILogger<Program>>();

// Worker BILEREK migration UYGULAMAZ: semanin sahibi WebAPI (Railway'de Production'da
// Database.Migrate() calisiyor). Ama kod semadan ileri olabilir: ornegin yeni bir kolon
// eklendi, henuz push edilmedi. O halde bot calisirsa hatayi ancak YAZMA aninda gorur:
// Gemini cagrisini yapar, token'i yakar, sonra kaydederken patlar ve ceviri kaybolur.
// Bu yuzden acilista kontrol edip net bir mesajla duruyoruz.
using (var startupScope = host.Services.CreateScope())
{
    var db = startupScope.ServiceProvider.GetRequiredService<GGHubDbContext>();
    List<string> pending;
    try
    {
        pending = (await db.Database.GetPendingMigrationsAsync()).ToList();
    }
    catch (Exception ex) when (args.Contains("--news-once"))
    {
        // Actions: baglanti hatasi mesaji sunucu adresini loga yazmasin.
        Console.WriteLine($"Veritabanina baglanilamadi: {ex.GetType().Name}");
        return 1;
    }

    if (pending.Count > 0)
    {
        logger.LogError(
            "Veritabani semasi kodun GERISINDE. Uygulanmamis {Count} migration var: {List}\n" +
            "Bot baslatilmadi; bu haliyle calissa yazma aninda hata alir ve is kaybolurdu.\n" +
            "Cozum: degisiklikleri main'e push et (Railway deploy sirasinda migration'i uygular),\n" +
            "sonra: gghub-bot start",
            pending.Count, string.Join(", ", pending));
        return 1;
    }
}

// Haber botu tek seferlik modlari. host.RunAsync'ten ONCE donerler: katalog job'lari HIC baslamaz.
//   --news-once [--holder actions] [--skip-if-recent <dk>]   bir tur at, cik (GitHub Actions bunu kullanir)
//   --news-once --dry-run [--sample N]                       hicbir sey yazmadan say, N haberi ekrana yazdir
//   --news-backfill <gun>                                    ilk dolum: gunluk tavan 250, gorsel uretmez
if (args.Contains("--news-refresh-images"))
{
    using var refreshScope = host.Services.CreateScope();
    var refresher = refreshScope.ServiceProvider.GetRequiredService<NewsIngestRunner>();
    using var refreshCts = new CancellationTokenSource(TimeSpan.FromMinutes(5));
    var count = await refresher.RefreshImagesAsync(refreshCts.Token);
    Console.WriteLine($"Kaynak gorseli yazilan haber: {count}");
    return 0;
}

// "--news-dedupe [--dry-run] [--skip 12,34]": ayni olayi anlatan haberleri birlestirir (fazlasi gizlenir, silinmez).
// --skip: benzer gorunen ama farkli olay olan haberler birlestirmeye girmez.
if (args.Contains("--news-dedupe"))
{
    using var dedupeScope = host.Services.CreateScope();
    var deduper = dedupeScope.ServiceProvider.GetRequiredService<NewsIngestRunner>();
    var si = Array.IndexOf(args, "--skip");
    var skip = (si >= 0 && si + 1 < args.Length ? args[si + 1] : "")
        .Split(',', StringSplitOptions.RemoveEmptyEntries)
        .Select(x => int.TryParse(x, out var id) ? id : 0).Where(id => id > 0).ToHashSet();
    var merges = await deduper.DedupeAsync(args.Contains("--dry-run"), skip, CancellationToken.None);
    foreach (var m in merges) Console.WriteLine(m);
    Console.WriteLine($"Birlestirilen: {merges.Count}{(args.Contains("--dry-run") ? " (kuru kosu, hicbir sey degismedi)" : "")}");
    return 0;
}

// "--news-relink [--days N] [--dry-run]": haberlerin oyun bagini bugunku kurallarla denetler; yanlis oyuna
// baglanmis haberi dogru oyuna baglar, dogru oyun yoksa bagi kaldirir. Once --dry-run ile listeye bak.
if (args.Contains("--news-relink"))
{
    var di = Array.IndexOf(args, "--days");
    var relinkDays = di >= 0 && di + 1 < args.Length && int.TryParse(args[di + 1], out var d) ? d : 30;
    var relinkDry = args.Contains("--dry-run");
    using var relinkScope = host.Services.CreateScope();
    var relinker = relinkScope.ServiceProvider.GetRequiredService<NewsIngestRunner>();
    using var relinkCts = new CancellationTokenSource(TimeSpan.FromMinutes(10));
    var relinked = await relinker.RelinkGamesAsync(relinkDays, relinkDry, relinkCts.Token);
    foreach (var line in relinked) Console.WriteLine(line);
    Console.WriteLine($"Duzeltilen bag: {relinked.Count}{(relinkDry ? " (kuru kosu, hicbir sey degismedi)" : "")}");
    return 0;
}

// "--news-fix-images [--limit N] [--dry-run]": gorselsiz ve ayni katalog gorselini tekrar eden haberlere gorsel uretir.
if (args.Contains("--news-fix-images"))
{
    var li = Array.IndexOf(args, "--limit");
    var limit = li >= 0 && li + 1 < args.Length && int.TryParse(args[li + 1], out var l) ? Math.Clamp(l, 0, 200) : 20;
    using var fixScope = host.Services.CreateScope();
    var fixer = fixScope.ServiceProvider.GetRequiredService<NewsIngestRunner>();
    using var fixCts = new CancellationTokenSource(TimeSpan.FromMinutes(30));
    var (candidates, generated) = await fixer.FixImagesAsync(limit, args.Contains("--dry-run"), fixCts.Token);
    Console.WriteLine($"Aday: {candidates}, uretilen: {generated} (tahmini maliyet {generated * 0.0336m:F2} USD)");
    return 0;
}

if (args.Contains("--news-once") || args.Contains("--news-backfill"))
{
    string? ArgValue(string name)
    {
        var i = Array.IndexOf(args, name);
        return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
    }

    var backfillDays = 0;
    if (args.Contains("--news-backfill") && (!int.TryParse(ArgValue("--news-backfill"), out backfillDays) || backfillDays is < 1 or > 30))
    {
        Console.WriteLine("Kullanim: --news-backfill <gun 1-30>");
        return 1;
    }

    var options = new NewsRunOptions
    {
        Holder = ArgValue("--holder") ?? "manual",
        DryRun = args.Contains("--dry-run"),
        Sample = int.TryParse(ArgValue("--sample"), out var sample) ? Math.Clamp(sample, 0, 20) : 0,
        BackfillDays = backfillDays,
        SkipIfCompletedWithin = int.TryParse(ArgValue("--skip-if-recent"), out var recentMin) && recentMin > 0
            ? TimeSpan.FromMinutes(recentMin)
            : null
    };

    // Actions loglari herkese acik: istisna mesaji baglanti adresini (sunucu, port) tasiyabilir.
    // Yakalanir ve yalniz tipi yazilir. Zaman asiminda yarim tur sorun degil: kilit 15 dk'da duser,
    // islenmeyen yazilar bir sonraki turda yeniden gelir.
    using var newsCts = new CancellationTokenSource(TimeSpan.FromMinutes(backfillDays > 0 ? 120 : 9));
    try
    {
        using var newsScope = host.Services.CreateScope();
        var runner = newsScope.ServiceProvider.GetRequiredService<NewsIngestRunner>();
        var newsReport = await runner.RunAsync(options, newsCts.Token);
        Console.WriteLine(newsReport.ToString());
        return 0;
    }
    catch (OperationCanceledException) when (newsCts.IsCancellationRequested)
    {
        Console.WriteLine("Haber turu zaman asimina ugradi; kalan yazilar bir sonraki turda islenecek.");
        return 0;
    }
    catch (Exception ex)
    {
        // Actions'ta yalniz tip (log herkese acik); yerelde tam hata.
        Console.WriteLine(options.Holder == "actions" ? $"Haber turu hatayla bitti: {ex.GetType().Name}" : $"Haber turu hatayla bitti: {ex}");
        return 1;
    }
    finally
    {
        host.Services.GetService<NewsImageStore>()?.Dispose();
    }
}

logger.LogInformation("=== Pause Menu Worker basladi ===");

await host.RunAsync();
return 0;
