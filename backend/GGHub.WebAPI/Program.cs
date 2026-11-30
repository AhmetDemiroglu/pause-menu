using Amazon.S3;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Logging;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Persistence.Seeders;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Services.Media;
using GGHub.Infrastructure.Settings;
using GGHub.WebAPI.Filters;
using GGHub.WebAPI.Hubs;
using GGHub.WebAPI.Logging;
using GGHub.WebAPI.Middleware;
using GGHub.WebAPI.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Localization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Resend;
using Serilog;
using System.Text;
using System.IO.Compression;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using System.Globalization;
using System.Security.Claims;


var builder = WebApplication.CreateBuilder(args);
// Hata kaydi (admin paneli /errors). Kuyruk + sink Serilog'dan ONCE kayitli olmali: sink,
// logger kurulurken servis saglayicidan cozulur. ErrorLog:Enabled yazili degilse yalnizca
// Production'da acilir (localdeki backend canli DB'ye bagli; gelistirme hatalari canli
// tabloya yazilmasin).
builder.Services.Configure<ErrorLogOptions>(builder.Configuration.GetSection("ErrorLog"));
builder.Services.PostConfigure<ErrorLogOptions>(options => options.Enabled ??= builder.Environment.IsProduction());
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<ErrorLogQueue>();
builder.Services.AddSingleton<ErrorLogSink>();
builder.Host.UseSerilog((context, services, configuration) =>
    configuration.ReadFrom.Configuration(context.Configuration)
        .WriteTo.Sink(services.GetRequiredService<ErrorLogSink>())
);

var MyAllowSpecificOrigins = "_myAllowSpecificOrigins";

builder.Services.AddCors(options =>
{
    options.AddPolicy(name: MyAllowSpecificOrigins,
                      policy =>
                      {
                          var allowedOrigins = builder.Configuration
                            .GetSection("CorsOrigins")
                            .Get<string[]>() ?? new[] { "http://localhost:3000" };

                          if (builder.Environment.IsProduction())
                          {
                              var siteOrigins = new[] { "https://pausemenu.app", "https://www.pausemenu.app" };
                              allowedOrigins = allowedOrigins.Union(siteOrigins).ToArray();
                          }

                          policy.WithOrigins(allowedOrigins)
                                                          .AllowAnyHeader()
                                .AllowAnyMethod()
                                .AllowCredentials();
                      });
});
builder.Services.Configure<RawgApiSettings>(builder.Configuration.GetSection("RawgApiSettings"));
builder.Services.AddHttpClient();

// RAWG icin adlandirilmis client. Varsayilan HttpClient.Timeout 100 sn'dir; RAWG'in coktugu
// gunlerde (orn. Cloudflare 522) her oyun detay istegi bu sureyi bekliyor, istemciler ise
// 15 sn'de vazgectigi icin DB fallback'ine hic ulasilamiyordu. Kisa deneme suresi + tek
// retry + circuit breaker: RAWG oluyken istekler milisaniyeler icinde duser ve DB kopyasi
// aninda servis edilir. Toplam but 10 sn: 15 sn'lik istemci timeout'unun icinde DB
// fallback'ine ~5 sn pay birakir.
builder.Services.AddHttpClient("Rawg")
    .AddStandardResilienceHandler(options =>
    {
        options.AttemptTimeout.Timeout = TimeSpan.FromSeconds(4);
        options.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(10);
        options.Retry.MaxRetryAttempts = 1;
        options.CircuitBreaker.FailureRatio = 0.5;
        options.CircuitBreaker.MinimumThroughput = 4;
        options.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30);
        options.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(60);
    });

// Steam magaza uclari (anahtarsiz): arama tamamlamada on-demand ingest icin.
// Ayni kisa-timeout mantigi: Steam yavas/erisilemezse arama DB-only davranisa doner.
builder.Services.Configure<SteamCatalogSettings>(builder.Configuration.GetSection("SteamCatalog"));
builder.Services.AddHttpClient("Steam")
    .AddStandardResilienceHandler(options =>
    {
        options.AttemptTimeout.Timeout = TimeSpan.FromSeconds(5);
        options.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(12);
        options.Retry.MaxRetryAttempts = 1;
    });
builder.Services.AddScoped<ISteamCatalogService, SteamCatalogService>();

// IGDB: WebAPI'de yalnizca DI tamligi icin kayitli (job'lar Worker'da kosar).
builder.Services.Configure<IgdbSettings>(builder.Configuration.GetSection("Igdb"));
builder.Services.AddHttpClient("Igdb", client => client.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddScoped<IIgdbCatalogService, IgdbCatalogService>();

builder.Services.AddSingleton<IAmazonS3>(sp =>
{
    var config = sp.GetRequiredService<IConfiguration>();

    var s3Config = new Amazon.S3.AmazonS3Config
    {
        ServiceURL = $"https://{config["R2:AccountId"]}.r2.cloudflarestorage.com",
        ForcePathStyle = true,
        AuthenticationRegion = "auto",
    };

    return new Amazon.S3.AmazonS3Client(
        config["R2:AccessKeyId"],
        config["R2:SecretAccessKey"],
        s3Config
    );
});

// Gonderi videosu ve gonderi dosyalarinin silinmesi. Istemci dosyayi dogrudan R2'ye yazar.
builder.Services.AddSingleton<IMediaStore>(sp =>
    new R2MediaStore(sp.GetRequiredService<IAmazonS3>, sp.GetRequiredService<IConfiguration>()));
builder.Services.AddScoped<PostMediaCleaner>();
builder.Services.AddScoped<IPostVideoService, PostVideoService>();

builder.Services.AddOptions<ResendClientOptions>().Configure(options =>
{
    options.ApiToken = builder.Configuration["ResendSettings:ApiKey"];
});
builder.Services.AddHttpClient<IResend, ResendClient>();

builder.Services.AddScoped<IGameService, RawgGameService>();
builder.Services.AddScoped<ISimilarGamesService, SimilarGamesService>();
builder.Services.AddScoped<IDiscoverService, DiscoverService>();
builder.Services.AddScoped<IAgendaService, AgendaService>();
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<IUserDtoEnricher, UserDtoEnricher>();
builder.Services.AddScoped<IReviewService, ReviewService>();
builder.Services.AddScoped<IUserListService, UserListService>();
builder.Services.AddScoped<IProfileService, ProfileService>();
builder.Services.AddScoped<IAccountPurgeService, AccountPurgeService>();
builder.Services.AddScoped<IAuditService, AuditService>();
builder.Services.AddScoped<IReportService, ReportService>();
builder.Services.AddScoped<IAdminService, AdminService>();
builder.Services.AddScoped<IAnalyticsService, AnalyticsService>();
builder.Services.AddScoped<IDownloadAnalyticsService, DownloadAnalyticsService>();
builder.Services.AddScoped<ISiteAnalyticsService, SiteAnalyticsService>();
builder.Services.AddScoped<INotificationService, NotificationService>();
builder.Services.AddScoped<INotificationPreferenceService, NotificationPreferenceService>();
builder.Services.AddScoped<IMentionService, MentionService>();
builder.Services.AddHttpClient<IPushNotificationService, ExpoPushNotificationService>();
builder.Services.AddScoped<ISocialService, SocialService>();
builder.Services.AddScoped<IUserSuggestionService, UserSuggestionService>();
builder.Services.AddScoped<IEmailService, ResendEmailService>();
builder.Services.AddScoped<ISearchService, SearchService>();
builder.Services.AddScoped<IPhotoService, PhotoService>();
builder.Services.AddScoped<IUserListRatingService, UserListRatingService>();
builder.Services.AddScoped<IUserListCommentService, UserListCommentService>();
builder.Services.AddScoped<IReviewCommentService, ReviewCommentService>();
// Somut tip de kayitli: ActivityService gonderi kartlarini cizmek icin
// PostService.MapAsync / WithIncludes'i kullaniyor ve bunlar Post entity'siyle
// calistigi icin IPostService'e konamaz (Core entity'leri Application arayuzune
// sizmasin). Arayuz AYNI ornekten cozuluyor, istek basina tek nesne.
// Demo seeder yalnizca DemoSeedController'dan cagriliyor; acilista
// CALISTIRILMAZ (gelistirme baglantisi canli veritabanina gidiyor).
builder.Services.AddScoped<DemoContentSeeder>();
builder.Services.AddScoped<PostService>();
builder.Services.AddScoped<IPostService>(sp => sp.GetRequiredService<PostService>());
builder.Services.Configure<GGHub.Application.Dtos.TrendOptions>(builder.Configuration.GetSection("Trends"));
builder.Services.AddScoped<ITopicService, TopicService>();
builder.Services.AddScoped<IStoryService, StoryService>();
// Hikaye duzenleyicisi dis gorseli canvas'a basabilsin diye admin vekili. Yonlendirme izlenmez:
// izinli alan adi baska bir adrese yonlendirirse istek orada biter.
builder.Services.AddHttpClient("StoryImageSource", client => client.Timeout = TimeSpan.FromSeconds(15))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddSingleton<IEmailQueue, EmailQueue>();
builder.Services.AddHostedService<BackgroundEmailService>();
// Ikinci mesru istisna (bkz. asagidaki katalog job'lari notu): DownloadPageEvents
// tablosunun saklama budamasi PROD'da calismak zorunda, Worker ise yalnizca
// gelistirici makinesinde acilir. Gunde bir kez partili DELETE, CPU acisindan
// crawler job'lariyla kiyaslanamaz.
builder.Services.AddHostedService<DownloadEventRetentionJob>();
// Ucuncu mesru istisna: dogum gunu kutlamasi KULLANICIYA mail ve bildirim gonderir,
// tipki BackgroundEmailService gibi prod'da calismak ZORUNDA. Worker yalnizca
// gelistirici makinesinde acilir, orada dursa hicbir kullanici kutlama almazdi.
// Maliyet gunde birkac kez tek bir dar seq scan; Enabled bayragi job'in icinde
// kontrol ediliyor ve varsayilani false.
builder.Services.AddHostedService<BirthdayGreetingJob>();
// Besinci mesru istisna: hata kaydi yazicisi. Prod'daki hatalari yazmak icin prod'da calismak
// ZORUNDA. Hata olmadikca bos bekler (kuyruk), CPU maliyeti yok.
builder.Services.AddScoped<IErrorLogService, ErrorLogService>();
// Haberler: yalniz okuma. Yazan NewsIngestJob, Worker'da (Railway'de calismaz).
builder.Services.AddScoped<INewsService, GGHub.Infrastructure.Services.News.NewsService>();
builder.Services.AddHostedService<ErrorLogWriter>();
// Dorduncu mesru istisna: AI bot motoru. Kullaniciya DM atan, gonderisine yanit veren bir is
// prod'da calismak ZORUNDA (SignalR ve push yalnizca WebAPI'den gider). Iki kapi: host kapisi
// AiAgents:HostEnabled (varsayilan false, yalnizca Railway env'de true; localdeki backend canli
// DB'ye bagli oldugu icin sart) + admin panelindeki AiSettings.AgentsEnabled. Maliyet: 30 sn'de
// bir kucuk bir kuyruk sorgusu; LLM cagrilari dakikada ~12 ile sinirli.
builder.Services.Configure<AiAgentHostSettings>(builder.Configuration.GetSection("AiAgents"));
builder.Services.AddSingleton<GeminiRateLimiter>();
builder.Services.AddScoped<AiLlmGateway>();
builder.Services.AddScoped<AiContentWriter>();
builder.Services.AddScoped<AiAgentTaskProcessor>();
builder.Services.AddScoped<AiConversationService>();
builder.Services.AddScoped<AiClubService>();
builder.Services.AddScoped<AiAgentPlanner>();
builder.Services.AddScoped<AiAdminService>();
builder.Services.AddHostedService<AiAgentEngine>();
builder.Services.Configure<GeminiSettings>(builder.Configuration.GetSection("Gemini"));
builder.Services.AddScoped<IAiSettingsProvider, AiSettingsProvider>();
builder.Services.AddScoped<IAppReleaseService, AppReleaseService>();
builder.Services.AddScoped<IAiAgentDirectory, AiAgentDirectory>();
builder.Services.AddScoped<IAiInteractionPolicy, AiInteractionPolicy>();
builder.Services.AddScoped<IAiAgentEvents, AiAgentEvents>();
builder.Services.AddScoped<IGeminiBudgetService, GeminiBudgetService>();
builder.Services.AddHttpClient<IGeminiService, GeminiService>(client =>
{
    client.Timeout = TimeSpan.FromMinutes(3);
});
builder.Services.AddScoped<IStatsService, StatsService>();
builder.Services.AddScoped<GamificationService>();
builder.Services.AddScoped<IGamificationService>(sp => sp.GetRequiredService<GamificationService>());
builder.Services.AddScoped<IActivityService, ActivityService>();
builder.Services.AddScoped<IHomeService, HomeService>();
builder.Services.AddScoped<ISitemapService, SitemapService>();
builder.Services.AddHttpClient("Metacritic")
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
    {
        UseCookies = false
    });
builder.Services.AddScoped<IMetacriticService, MetacriticService>();

// Katalog job'lari (Metacritic sync, RAWG import/backfill, ceviri) BILEREK burada kayitli degil.
// Hepsi GGHub.Worker konsol projesinde calisir ve yalnizca gelistirici makinesinde acilir.
// Railway bu Dockerfile ile GGHub.WebAPI'yi derledigi icin job'lari calistiramaz; boylece
// surekli calisan bir crawler'in prod container'inda CPU yakmasi yapisal olarak imkansiz.
// Buraya yeni bir AddHostedService eklemeden once bunu oku: GGHub.Worker'a ekle.
// Tek istisna BackgroundEmailService: kullaniciya mail gonderiyor, prod'da calismasi sart.

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");

// Yerel test veritabani kapisi: Development baglantisi CANLI veritabanina gittigi icin migration,
// yazan seeder'lar ve gecis isi yalniz Production'da calisir. Yerel bir test veritabaninda ayni
// akisi denemek icin LocalDb:AllowStartupWrites=true verilir; host localhost DEGILSE yok sayilir.
var localDbWrites = builder.Configuration.GetValue<bool>("LocalDb:AllowStartupWrites") &&
    IsLocalDatabaseHost(connectionString);

// Gamification 2.0 gecisi (acilis bakiyesi + sessiz rozet tamamlama). Kullanici verisine yazar.
if (builder.Environment.IsProduction() || localDbWrites)
{
    builder.Services.AddHostedService<GamificationBackfillJob>();
}

// Altinci mesru istisna: R2'deki sahipsiz videolari siler ve bucket toplamini olcer. Dosya sildigi icin
// yalniz Production'da (yereldeki backend canli veritabanina bagli).
if (builder.Environment.IsProduction())
{
    builder.Services.AddHostedService<MediaCleanupJob>();
}

//if (builder.Environment.IsProduction())
//{
//    builder.Services.AddDbContext<GGHubDbContext>(options =>
//        options.UseNpgsql(connectionString));
//}
//else
//{
//    builder.Services.AddDbContext<GGHubDbContext>(options =>
//        options.UseSqlite(connectionString));
//}

builder.Services.AddDbContext<GGHubDbContext>(options =>
{
    options.UseNpgsql(connectionString, npgsqlOptions =>
    {
        npgsqlOptions.CommandTimeout(30);
        npgsqlOptions.EnableRetryOnFailure(
            maxRetryCount: 3,
            maxRetryDelay: TimeSpan.FromSeconds(5),
            errorCodesToAdd: null);
    });
});

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(builder.Configuration.GetSection("JwtSettings:Key").Value!)),
            ValidateIssuer = false,
            ValidateAudience = false
        };

        // Allow SignalR to receive the JWT token via query string
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                var path = context.HttpContext.Request.Path;

                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                {
                    context.Token = accessToken;
                }

                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization(options =>
{
options.AddPolicy("Admin", policy => policy.RequireRole("Admin"));
});

// Railway TLS'i kendi proxy'sinde sonlandirip container'a duz HTTP ile gelir; gercek istemci
// IP'si ve semasi X-Forwarded-* basliklarinda tasinir. Bu ayar olmadan RemoteIpAddress herkes
// icin proxy'nin IP'siydi (IP bazli rate limit tek kovaya cokuyordu, asagidaki notlar). Known*
// listeleri bilerek bos: Railway'de container'a proxy disinda erisim yok, ForwardedForHeaderLimit
// varsayilani (1) ise yalnizca proxy'nin EKLEDIGI en sagdaki degeri okur, istemcinin kendi
// yazdigi sahte X-Forwarded-For degerleri dikkate alinmaz.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
});

static string ClientIpPartition(HttpContext httpContext) =>
    httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";

// Telemetri kovasi: web proxy'sinin ilettigi yalniz-IP anahtari (X-Visitor-Ip-Key). Eski anahtar
// X-Visitor-Hash IP + UA icerdigi icin her istekte UA degistiren biri yeni kova acip olay
// tablolarina sinirsiz satir yazdirabiliyordu. Eski web surumu icin X-Visitor-Hash yedek.
static string VisitorRateKey(HttpContext httpContext)
{
    var ipKey = httpContext.Request.Headers["X-Visitor-Ip-Key"].ToString();
    if (ipKey.Length > 0) return ipKey;
    var visitorHash = httpContext.Request.Headers["X-Visitor-Hash"].ToString();
    return visitorHash.Length > 0 ? visitorHash : "unknown";
}

builder.Services.AddRateLimiter(options =>
{
    // Kimlik uclari (login/register/sifre): IP basina 30/dk.
    // ONCEKI HALI HATALIYDI: AddFixedWindowLimiter GLOBAL tek kovadir; tum kullanicilarin
    // login + register + refresh istekleri ayni 30'u paylasiyordu. Trafik artinca /auth/refresh
    // 429 aliyor, web istemcisi bunu oturum reddi sanip kullaniciyi cikisa atiyordu
    // (mobil 429'u gecici hata saydigi icin orada gorunmuyordu). IP artik guvenilir cunku
    // UseForwardedHeaders Railway'in X-Forwarded-For'unu isliyor.
    options.AddPolicy("LoginPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: ClientIpPartition(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 30,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    // Token yenileme ayri kova: 64 baytlik rastgele token kaba kuvvetle bulunamaz, limit
    // yalnizca kotuye kullanim freni. Paylasimli NAT (ofis, okul) arkasindaki onlarca
    // oturum ayni IP'den yenilenir; 120/dk onlara bol pay birakir.
    // Uygulama ici geri bildirim: misafir de gonderir, IP basina 10 dakikada 5.
    options.AddPolicy("FeedbackPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: ClientIpPartition(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 5,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0
            }));

    options.AddPolicy("RefreshPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: ClientIpPartition(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 120,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    // Ceviri ucu Gemini'ye para harcatan tek public yol. Aylik butce tavani zarari sinirliyor,
    // ama tavani yakan biri mesru cevirileri de durdurur; o yuzden kullanici basina sert limit.
    // Partition anahtari kullanici kimligi: uc zaten [Authorize], kimlik her zaman var ve
    // kullanici basina tavan IP'den daha adil (ayni NAT arkasindaki iki kisi birbirini yakmaz).
    options.AddPolicy("TranslatePolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "anonymous",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromHours(1),
                QueueLimit = 0
            }));

    // /download-app telemetri girisi anonim; kotuye kullanimi sinirlamak gerek.
    // Partition anahtari proxy'nin ilettigi ziyaretci hash'i (IP + UA + gun), IP DEGIL:
    // istek Next.js proxy'sinden gelir, yani buradaki RemoteIpAddress Vercel'in IP'sidir;
    // gercek ziyaretciyi yalniz proxy gorur ve hash olarak iletir. Gercek bir ziyaret en
    // fazla 3 olay gonderir; 60 limiti paylasimli NAT'a bol pay birakir.
    // Site geneli telemetri: bir gezinti sayfa basina 2 olay (goruntuleme + ayrilma) + etkilesimler
    // uretir; 5 dakikada 240, hizli gezen gercek bir kullaniciya bol pay birakir.
    options.AddPolicy("SiteTrackPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: VisitorRateKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 240,
                Window = TimeSpan.FromMinutes(5),
                QueueLimit = 0
            }));

    options.AddPolicy("DownloadTrackPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: VisitorRateKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(5),
                QueueLimit = 0
            }));

    // Gonderi olusturma spam'e en acik yazma ucu: akisin en ustune dusuyor ve
    // her kayit bildirim + push zinciri tetikleyebiliyor. Partition anahtari
    // yine kullanici kimligi (IP neden kullanilamaz: yukaridaki not).
    // 20/5dk normal kullanimin cok uzerinde, kotuye kullanimin cok altinda.
    options.AddPolicy("PostCreatePolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "anonymous",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(5),
                QueueLimit = 0
            }));

    // Hashtag onerisi her tus vurusunda (250 ms gecikmeli) cagrilir: yazma hizinin ustunde, taramanin altinda.
    options.AddPolicy("TopicSuggestPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "anonymous",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 120,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    // Hikaye izlenme kaydi: istemci daire degistikce toplu yollar. Izleme hizinin ustunde, taramanin altinda.
    options.AddPolicy("StoryViewPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "anonymous",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    // Video yukleme imzasi. Asil sinir gunluk kota (PostVideoService); bu, yukle-iptal dongusunun freni.
    options.AddPolicy("VideoUploadPolicy", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "anonymous",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0
            }));

    // Yazma istekleri icin genel tavan (GET/HEAD/OPTIONS serbest). Mesaj, yorum, begeni, takip, rapor,
    // liste ve inceleme uclarinin cogunda hiz siniri yoktu; her yazma bildirim + push zinciri tetikliyor.
    // Kimlikli: kullanici basina dakikada 60. Anonim: IP basina dakikada 30 (IP, origin kilidi acikken
    // CF-Connecting-IP). Kendi politikasi olan uclarda ikisi birlikte isler. Telemetri collect uclari
    // web sunucusundan tek IP ile gelir ve kendi politikalari var: haric. SignalR /hubs haric.
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
    {
        var method = httpContext.Request.Method;
        var path = httpContext.Request.Path;
        if (HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method)
            || path.StartsWithSegments("/hubs")
            || path.StartsWithSegments("/api/auth/refresh")
            || path.StartsWithSegments("/api/site-analytics/collect")
            || path.StartsWithSegments("/api/download-analytics/collect"))
        {
            return RateLimitPartition.GetNoLimiter("read");
        }

        var userId = httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        return userId != null
            ? RateLimitPartition.GetFixedWindowLimiter("u:" + userId, _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            })
            : RateLimitPartition.GetFixedWindowLimiter("ip:" + ClientIpPartition(httpContext), _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 30,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            });
    });

    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
});

builder.Services.AddSignalR();
builder.Services.AddSingleton<IUserConnectionService, UserConnectionService>();
builder.Services.AddScoped<IHubNotificationService, HubNotificationService>();

builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(new[]
    {
        "application/json",
        "application/javascript",
        "text/css",
        "text/plain"
    });
});
builder.Services.Configure<BrotliCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
// Fastest, SmallestSize DEGIL: sikistirma her yanit icin CPU harcar ve Railway container'inin
// paylasimli cekirdeginde SmallestSize bir JSON yanitini 5-10 kat daha uzun sikistirir; kazanc
// birkac yuzde bayt. Tarayicilar zaten Brotli'yi tercih eder; gzip'i sunucu tarafi fetch
// (Vercel SSR) ve eski istemciler kullanir, orada da gecikme boyuttan daha kritik.
builder.Services.Configure<GzipCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});

builder.Services.AddMemoryCache();

builder.Services.AddControllers(options =>
{
    // ExternalCatalogUnavailableException -> 503 + code=catalog_unavailable (tum controller'lar).
    options.Filters.Add<ExternalCatalogUnavailableExceptionFilter>();
    // AiConsentRequiredException -> 403 + code=ai_consent_required (bota yazma denemeleri).
    options.Filters.Add<AiConsentRequiredExceptionFilter>();
});
builder.Services.AddLocalization();

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Description = "Please enter the token after the word 'Bearer ' followed by a space.",
        Name = "Authorization",
        Type = SecuritySchemeType.ApiKey,
        Scheme = "Bearer"
    });

    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            new string[] {}
        }
    });
});

var app = builder.Build();

var supportedCultures = new[]
{
    new CultureInfo("en-US"),
    new CultureInfo("tr"),
};

var localizationOptions = new RequestLocalizationOptions
{
    DefaultRequestCulture = new RequestCulture("en-US"),
    SupportedCultures = supportedCultures,
    SupportedUICultures = supportedCultures,
};
localizationOptions.RequestCultureProviders = new List<IRequestCultureProvider>
{
    new AcceptLanguageHeaderRequestCultureProvider(),
};

// Gamification katalogu (seviyeler + rozetler) eskiden burada, Migrate()'TEN ONCE ve HER ortamda
// calisiyordu. Artik upsert yaptigi icin (yeni rozetler canliya ulassin diye) yazan bir seeder:
// asagida migration'dan SONRA ve ayni ortam kosulunda calisir.

if (app.Environment.IsProduction() || localDbWrites)
{
    app.Logger.LogInformation("Applying database migrations (production or local test database)...");
    try
    {
        using (var scope = app.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<GGHubDbContext>();

            dbContext.Database.Migrate();
        }
        app.Logger.LogInformation("Database migration completed successfully.");
    }
    catch (Exception ex)
    {
        app.Logger.LogError(ex, "An error occurred during database migration.");
    }
}

// DIKKAT - SIRALAMA: bu seeder BILEREK migration'dan SONRA calisir; GamificationSeeder'in
// yanina (yukariya) konulamaz. Cunku "UsernameNormalized" kolonunu ilk yaratan sey
// migration'in kendisi. Yukarida calissaydi ilk production deploy'unda kolon henuz
// yokken sorgu atar, patlar, hata yutulur ve uygulama TUM UsernameNormalized degerleri
// null halde hizmet vermeye baslardi: kullanici adiyla giris ve profil aramalari bozulurdu.
//
// DIKKAT - ORTAM: migration ile AYNI kosula bagli, bu bilincli.
// 1) Bu seeder kullanici adlarini YENIDEN ADLANDIRIYOR (geri donusu olmayan, kullaniciya
//    gorunen bir islem). Gelistirme baglantisi CANLI Railway Postgres'i gosteriyor
//    (bkz. appsettings.Development.json, bilincli bir tercih), yani bu kosul olmasaydi
//    yerelde "dotnet run" demek canli hesaplari gelistirici makinesinden yeniden
//    adlandirmak anlamina gelirdi.
// 2) Development'ta Migrate() calismadigi icin kolon henuz yokken sorgu atilirdi.
if (app.Environment.IsProduction() || localDbWrites)
{
    // Gamification katalogu: Migrate() SONRASI (Code/Family kolonlari migration'la gelir).
    using (var scope = app.Services.CreateScope())
    {
        try
        {
            await GamificationSeeder.SeedAsync(scope.ServiceProvider.GetRequiredService<GGHubDbContext>());
        }
        catch (Exception ex)
        {
            app.Logger.LogError(ex, "Gamification katalogu esitlenemedi.");
        }
    }

    using (var scope = app.Services.CreateScope())
    {
        var services = scope.ServiceProvider;
        var context = services.GetRequiredService<GGHubDbContext>();
        var seederLogger = services.GetRequiredService<ILogger<Program>>();
        var auditService = services.GetRequiredService<IAuditService>();

        await UsernameNormalizationSeeder.SeedAsync(context, seederLogger, auditService);
    }

    // Oyun arama metni (Game.SearchText) geri doldurmasi. Migration'dan SONRA (kolon onunla
    // olusur) ve arka planda: ~100 bin satir acilisi bekletmesin. Is yoksa tek sorguda biter.
    app.Lifetime.ApplicationStarted.Register(() =>
    {
        var backfillLogger = app.Services.GetRequiredService<ILogger<Program>>();
        _ = Task.Run(() => GameSearchTextBackfill.RunAsync(app.Services, backfillLogger, app.Lifetime.ApplicationStopping));
    });
}

// Ilk middleware olmali: sonraki her sey (rate limit, log, HSTS) gercek istemci IP'sini gormeli.
app.UseForwardedHeaders();

// Cloudflare'i atlayan istegi en ucuz noktada reddeder ve kilitten gecen istekte RemoteIpAddress'i
// CF-Connecting-IP'ye cevirir (rate limit ve loglar gercek istemciyi gorsun). ORIGIN_AUTH_SECRET
// tanimli degilse hicbir sey yapmaz. Ayrinti: Middleware/OriginAuthMiddleware.cs.
app.UseMiddleware<OriginAuthMiddleware>();

app.UseSerilogRequestLogging();

// Istek logunun ICINDE, diger her seyin DISINDA: yakalanmamis exception burada kayda girer
// ve 500 govdesi buradan doner. CORS basliklari yanit baslarken eklendigi icin bu yanit da tasir.
app.UseMiddleware<ErrorCaptureMiddleware>();

if (app.Environment.IsProduction())
{
    app.UseHsts();

    app.Use(async (context, next) =>
    {
        context.Response.Headers.Append("X-Content-Type-Options", "nosniff");
        context.Response.Headers.Append("X-Frame-Options", "DENY");
        context.Response.Headers.Append("X-XSS-Protection", "1; mode=block");
        context.Response.Headers.Append("Referrer-Policy", "strict-origin-when-cross-origin");

        await next();
    });
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "Pause Menu API v1");
        c.RoutePrefix = "swagger";
    });
}

app.UseResponseCompression();

app.UseCors(MyAllowSpecificOrigins);
app.UseRequestLocalization(localizationOptions);

if (app.Environment.IsProduction())
{
    app.UseHttpsRedirection();
}

// Kimlik dogrulamadan SONRA: TranslatePolicy ve PostCreatePolicy kovayi kullanici kimligiyle
// ayiriyor. Eskiden limiter once calistigi icin httpContext.User bostu ve herkes ayni "anonymous"
// kovasina dusuyordu (ceviri tum site icin saatte 20, tek kisi herkesin gonderi atmasini kilitliyordu).
app.UseAuthentication();    

app.UseRateLimiter();

app.UseStaticFiles();    

app.UseAuthorization();

app.MapControllers();

app.MapHub<ChatHub>("/hubs/chat");

app.MapGet("/", () => "Pause Menu API is running!").AllowAnonymous();

// API alan adi arama sonucu degil: icerik web sayfalarinin HTML'inde sunucuda cizili geliyor.
// Search Console (13-20 Kas 2026): Googlebot 8 gunde 209 bin istek atti, 117.757'si bu alan adina
// (sayfayi cizerken istemcinin API cagrilarini tekrarliyor, JSON %56). Robots ile kapatinca
// tarayicilarin API yuku biter; sayfalar sunucudan gelen veriyle cizilir (gorunumler tazeleme
// hatasinda icerigi silmez). /images/ acik: sunucudaki gorseller gorsel aramada kalsin.
app.MapGet("/robots.txt", (HttpContext context) =>
{
    context.Response.Headers.CacheControl = "public, max-age=3600";
    return Results.Text("User-agent: *\nAllow: /images/\nDisallow: /\n", "text/plain");
}).AllowAnonymous();
app.MapGet("/health", () => Results.Ok(new { status = "healthy", timestamp = DateTime.UtcNow })).AllowAnonymous();

app.Run();

static bool IsLocalDatabaseHost(string? connectionString)
{
    if (string.IsNullOrWhiteSpace(connectionString)) return false;
    try
    {
        var host = new Npgsql.NpgsqlConnectionStringBuilder(connectionString).Host ?? string.Empty;
        return host is "localhost" or "127.0.0.1" or "::1";
    }
    catch
    {
        return false;
    }
}
