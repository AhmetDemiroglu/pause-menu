using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Dtos;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// IGDB v4 istemcisi + katalog senkronu. Twitch client-credentials ile token alir
    /// (token ~60 gun gecerli, bellekte cache'lenir), release_dates ucundan pencere icindeki
    /// cikislari ceker ve DB'ye upsert eder.
    ///
    /// ID kurali: IGDB satirlarinda RawgId = -(1_000_000_000 + IgdbId). Steam'in -SteamAppId
    /// araligiyla cakismaz; istemciler rawgId'yi opak sayi olarak tasidigi icin wishlist,
    /// favori ve liste akislari degismeden calisir.
    /// </summary>
    public class IgdbCatalogService : IIgdbCatalogService
    {
        /// <summary>IGDB satirlarinin sentetik RawgId tabani (bkz. Game.IgdbId).</summary>
        public const int IgdbRawgIdOffset = 1_000_000_000;

        /// <summary>
        /// Ad eslesmesi bu tarihte "=" (harf duyarli) yerine "~" oldu. Oncesinde eslesmeyen
        /// satirlar (WARDOGS / Wardogs gibi) bu tarihten eski IgdbCheckedAt ile kuyruga geri girer.
        /// </summary>
        private static readonly DateTime CaseInsensitiveMatchSince = new(2026, 11, 15, 12, 0, 0, DateTimeKind.Utc);

        private const string TokenCacheKey = "igdb-access-token";

        /// <summary>Gelecek tarihli cikislar bu araliktan eski dogrulandiysa yeniden sorulur.</summary>
        private static DateTime _verifyBefore => DateTime.UtcNow.AddDays(-7);

        private readonly HttpClient _httpClient;
        private readonly IgdbSettings _settings;
        private readonly GGHubDbContext _context;
        private readonly IMemoryCache _cache;
        private readonly ILogger<IgdbCatalogService> _logger;

        public IgdbCatalogService(
            IHttpClientFactory httpClientFactory,
            IOptions<IgdbSettings> settings,
            GGHubDbContext context,
            IMemoryCache cache,
            ILogger<IgdbCatalogService> logger)
        {
            _httpClient = httpClientFactory.CreateClient("Igdb");
            _settings = settings.Value;
            _context = context;
            _cache = cache;
            _logger = logger;
        }

        public bool IsConfigured =>
            _settings.Enabled
            && !string.IsNullOrWhiteSpace(_settings.ClientId)
            && !string.IsNullOrWhiteSpace(_settings.ClientSecret);

        public async Task<(int Added, int Updated)> SyncReleaseWindowAsync(CancellationToken ct = default)
        {
            if (!IsConfigured)
            {
                _logger.LogInformation("[IGDB] Kimlik bilgileri yok, senkron atlandi.");
                return (0, 0);
            }

            var token = await GetAccessTokenAsync(ct);
            if (token == null) return (0, 0);

            var nowUnix = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var from = DateTimeOffset.UtcNow.AddMonths(-_settings.MonthsBehind).ToUnixTimeSeconds();
            var to = DateTimeOffset.UtcNow.AddMonths(_settings.MonthsAhead).ToUnixTimeSeconds();

            var added = 0;
            var updated = 0;

            // IKI GECIS: once BUGUNDEN ILERISI (tarih artan), sonra YAKIN GECMIS (tarih azalan).
            // Tek gecisli "tum pencere, tarih artan" tasarimda tarama en eski aydan basliyordu ve
            // kosu basi limit dolunca bugune hic ulasamiyordu; olculdu: Temmuz 2026 haftalarca
            // bos kaldi. Ikiye bolununce hem gundemin gelecegi hem yakin gecmis hizla doluyor.
            var passes = new[]
            {
                (Where: $"date >= {nowUnix} & date <= {to}", Sort: "date asc"),
                (Where: $"date >= {from} & date < {nowUnix}", Sort: "date desc"),
            };

            foreach (var pass in passes)
            for (var page = 0; page < _settings.MaxPagesPerRun; page++)
            {
                ct.ThrowIfCancellationRequested();

                // Apicalypse sorgusu. category=0 => tam tarih (gun bazli); gundem sayfasi
                // ancak tam tarihli cikislari gosterebiliyor. Hypes esigi cop kayitlari eler.
                // date_format = 0 => gun bazli TAM tarih (gundem ancak bunlari gosterebiliyor).
                // hypes esigi BILEREK yok: IGDB'de buyuk yapimlarda bile bu alan cogu zaman bos
                // (Marvel's Wolverine ornegi) ve esik konunca tam da beklenen oyunlar eleniyordu.
                // Kalite kapisi olarak kapak sarti yeterli; siralama/vitrin zaten populerlige gore.
                var query = new StringBuilder()
                    .Append("fields date, date_format, human, game.id, game.name, game.slug, game.summary, game.hypes, game.first_release_date, ")
                    .Append("game.total_rating, game.total_rating_count, game.aggregated_rating, game.cover.image_id, game.genres.name, game.genres.slug, ")
                    .Append("game.platforms.name, game.platforms.abbreviation, game.platforms.slug, game.screenshots.image_id, ")
                    .Append("game.involved_companies.company.name, game.involved_companies.developer, game.involved_companies.publisher, ")
                    .Append("game.websites.url, game.websites.category, ")
                    .Append("game.version_parent.id, game.version_parent.name, game.version_parent.slug, ")
                    .Append("game.parent_game.id, game.parent_game.name, game.parent_game.slug; ")
                    .Append($"where {pass.Where} & date_format = 0 & game.cover != null; ")
                    .Append($"sort {pass.Sort}; ")
                    .Append($"limit {_settings.PageSize}; offset {page * _settings.PageSize};")
                    .ToString();

                List<IgdbReleaseDateDto>? rows;
                try
                {
                    using var request = new HttpRequestMessage(HttpMethod.Post, $"{_settings.BaseUrl}release_dates");
                    request.Headers.Add("Client-ID", _settings.ClientId);
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    request.Content = new StringContent(query, Encoding.UTF8, "text/plain");

                    var response = await _httpClient.SendAsync(request, ct);
                    if (!response.IsSuccessStatusCode)
                    {
                        var body = await response.Content.ReadAsStringAsync(ct);
                        _logger.LogWarning("[IGDB] Sorgu basarisiz ({Status}): {Body}", response.StatusCode, body);
                        break;
                    }

                    rows = await response.Content.ReadFromJsonAsync<List<IgdbReleaseDateDto>>(cancellationToken: ct);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "[IGDB] Istek hatasi (sayfa {Page})", page);
                    break;
                }

                if (rows == null || rows.Count == 0) break;

                // Sayfa basina TEK toplu okuma: eskiden her kayit icin ayri ILIKE sorgusu
                // atiliyordu (500 kayit x uzak Postgres = dakikalar). IgdbId'ler tek sorguda
                // cekilip bellekte eslestiriliyor.
                var pageIgdbIds = rows
                    .Select(r => (r.Game?.VersionParent ?? r.Game?.ParentGame)?.Id ?? r.Game?.Id ?? 0)
                    .Where(id => id > 0)
                    .Distinct()
                    .ToList();
                var knownIgdbIds = (await _context.Games
                    .AsNoTracking()
                    .Where(g => g.IgdbId != null && pageIgdbIds.Contains(g.IgdbId.Value))
                    .Select(g => new { g.IgdbId, g.Released })
                    .ToListAsync(ct))
                    .ToDictionary(x => x.IgdbId!.Value, x => x.Released);

                // Isim eslesmeleri de TEK sorguda: eskiden her yeni oyun icin ayri ILIKE
                // atiliyordu ve 500 kayitlik sayfa uzak Postgres'te dakikalar suruyordu
                // (olculdu: takvim senkronu saatlerce bitmedi). Sayfadaki tum isimler bir kerede
                // cekilip bellekte normalize edilerek eslestiriliyor.
                var pageNames = rows
                    .Select(r => ((r.Game?.VersionParent ?? r.Game?.ParentGame)?.Name ?? r.Game?.Name))
                    .Where(n => !string.IsNullOrWhiteSpace(n))
                    .Select(n => n!.ToLower())
                    .Distinct()
                    .ToList();
                var nameMatches = (await _context.Games
                    .Where(g => pageNames.Contains(g.Name.ToLower()))
                    .ToListAsync(ct))
                    .GroupBy(g => NormalizeName(g.Name))
                    .ToDictionary(g => g.Key, g => g.ToList());

                // Slug cakisma kontrolu icin de tek toplu okuma (bkz. UpsertAsync/takenSlugs).
                var pageSlugCandidates = rows
                    .Select(r => (r.Game?.VersionParent ?? r.Game?.ParentGame)?.Slug ?? r.Game?.Slug)
                    .Where(s => !string.IsNullOrWhiteSpace(s))
                    .Select(s => s!)
                    .Distinct()
                    .ToList();
                var pageSlugs = (await _context.Games
                    .AsNoTracking()
                    .Where(g => pageSlugCandidates.Contains(g.Slug))
                    .Select(g => g.Slug)
                    .ToListAsync(ct))
                    .ToHashSet();

                // Sayfa icinde eklenen IGDB id'leri (ayni oyunun platform satirlari icin).
                var pageAdded = new HashSet<int>();

                foreach (var row in rows)
                {
                    if (row.Game == null || row.Date == null || string.IsNullOrWhiteSpace(row.Game.Name)) continue;

                    // Ana oyuna baglanamayan surum kaydi ("EA Sports FC 27: Ultimate Edition")
                    // katalogda ana oyunun kopyasi olarak gorunuyordu; ingest edilmez.
                    var hasParent = row.Game.VersionParent != null || row.Game.ParentGame != null;
                    if (!hasParent && GameTitleMatcher.IsEditionVariant(row.Game.Name)) continue;

                    // TARIH KAYNAGI: satirin degil, OYUNUN ilk cikis tarihi. release_dates satiri
                    // o platform/surumun tarihidir; onu yazmak Elden Ring'i 2026'ya, Palworld'u
                    // 2026'ya tasidi ve Palworld ayrica IKINCI kayit olarak acildi (yil eslesmedi).
                    var released = row.Game.FirstReleaseDate != null
                        ? DateTimeOffset.FromUnixTimeSeconds(row.Game.FirstReleaseDate.Value).UtcDateTime.ToString("yyyy-MM-dd")
                        : DateTimeOffset.FromUnixTimeSeconds(row.Date.Value).UtcDateTime.ToString("yyyy-MM-dd");

                    // Surum kaydi ("... Digital Deluxe Edition") ise katalogda ANA oyunu tazele:
                    // buyuk yapimlarda tarih bazen yalnizca surum kaydinda bulunuyor.
                    var game = row.Game;
                    var parent = game.VersionParent ?? game.ParentGame;
                    if (parent != null && !string.IsNullOrWhiteSpace(parent.Name))
                    {
                        game = new IgdbGameDto
                        {
                            Id = parent.Id,
                            Name = parent.Name,
                            Slug = parent.Slug,
                            // Ana oyun kaydinda olmayan zengin alanlar surumden devralinir.
                            Summary = game.Summary,
                            FirstReleaseDate = parent.FirstReleaseDate ?? game.FirstReleaseDate,
                            Hypes = game.Hypes,
                            TotalRating = game.TotalRating,
                            TotalRatingCount = game.TotalRatingCount,
                            AggregatedRating = game.AggregatedRating,
                            Cover = game.Cover,
                            Genres = game.Genres,
                            Platforms = game.Platforms,
                            InvolvedCompanies = game.InvolvedCompanies,
                            Websites = game.Websites,
                        };
                    }

                    // Zaten bagli ve tarihi ayni olan kayit icin hicbir sorgu atma (en sik durum).
                    if (knownIgdbIds.TryGetValue(game.Id, out var knownReleased) && knownReleased == released)
                        continue;

                    var outcome = await UpsertAsync(game, released, ct, nameMatches, deferSave: true, takenSlugs: pageSlugs, pageAddedIgdbIds: pageAdded);
                    if (outcome == UpsertOutcome.Added) added++;
                    else if (outcome == UpsertOutcome.Updated) updated++;
                }

                // Sayfa sonunda TEK yazma: biriken yeni kayitlar ve guncellemeler birlikte gider.
                try
                {
                    await _context.SaveChangesAsync(ct);
                }
                catch (DbUpdateException ex)
                {
                    // TEK satirin catismasi TUM sayfayi dusuruyordu: 500 kayit birden kayboluyor
                    // ve senkron o pencereyi bir daha hic toplamiyordu (olculdu: "Sayfa yazilamadi
                    // ... IX_Games_IgdbId"). Catisma gercek bir yaris: IgdbEnrichJob ayni anda
                    // baska bir satira ayni IgdbId'yi baglayabiliyor. Toplu yazma basarisiz olursa
                    // satir satir yazmaya dusuluyor; yalnizca gercekten catisan satir atlanir.
                    var pending = _context.ChangeTracker.Entries<Game>()
                        .Where(e => e.State is EntityState.Added or EntityState.Modified)
                        .Select(e => (Entity: e.Entity, WasNew: e.State == EntityState.Added))
                        .ToList();
                    _context.ChangeTracker.Clear();

                    var recovered = 0;
                    foreach (var (entity, wasNew) in pending)
                    {
                        try
                        {
                            if (wasNew) _context.Games.Add(entity);
                            else _context.Games.Update(entity);
                            await _context.SaveChangesAsync(ct);
                            recovered++;
                        }
                        catch (DbUpdateException)
                        {
                            // Bu satir gercekten catisiyor (ayni IgdbId baska kayitta); atla.
                        }
                        finally
                        {
                            _context.ChangeTracker.Clear();
                        }
                    }

                    _logger.LogWarning(
                        "[IGDB] Sayfa {Page} toplu yazilamadi ({Error}); satir satir yazildi: {Recovered}/{Total}.",
                        page, ex.InnerException?.Message ?? ex.Message, recovered, pending.Count);
                }
                finally
                {
                    _context.ChangeTracker.Clear();
                }

                // Ilerleme logu: eskiden yalnizca kosu BITINCE log basiliyordu ve senkron
                // saatlerce sessiz kaldigi icin "takildi mi ilerliyor mu" anlasilamiyordu.
                if (page % 5 == 0 || rows.Count < _settings.PageSize)
                {
                    var firstDate = rows.First().Human ?? "?";
                    var lastDate = rows.Last().Human ?? "?";
                    _logger.LogInformation("[IGDB] {Sort} sayfa {Page}: {Count} kayit ({First} -> {Last}), toplam +{Added}/~{Updated}",
                        pass.Sort, page, rows.Count, firstDate, lastDate, added, updated);
                }

                if (rows.Count < _settings.PageSize) break;
                await Task.Delay(_settings.DelayBetweenRequestsMs, ct);
            }

            _logger.LogInformation("[IGDB] Senkron bitti: {Added} yeni, {Updated} guncellendi.", added, updated);
            return (added, updated);
        }

        /// <summary>Anlik arama + ingest yolunda kullanilan ortak alan listesi.</summary>
        private const string GameFields =
            "fields id, name, slug, summary, first_release_date, total_rating, total_rating_count, hypes, " +
            "cover.image_id, screenshots.image_id, genres.name, genres.slug, platforms.name, platforms.abbreviation, platforms.slug, " +
            "involved_companies.company.name, involved_companies.company.slug, involved_companies.developer, " +
            "involved_companies.publisher, websites.url, websites.category, " +
            "release_dates.date, release_dates.date_format;";

        /// <summary>
        /// Oyunun yazilacak cikis tarihi. IGDB yalniz yili (ya da ceyregi) duyurulan oyunda
        /// first_release_date olarak donemin SON gununu verir: "2027" icin 31 Aralik 2027. O tarih
        /// yazilirsa takvim oyunu yilbasi gecesi cikacakmis gibi gosterir. Kural: gelecekteki tarih
        /// yalniz gun bazli (date_format = 0) bir cikis satiri varsa yazilir; yoksa oyun "tarihi belli
        /// degil, cikmadi" olarak kaydedilir (Placeholder = true). Donen metin her iki durumda da
        /// ad + yil eslesmesinde kullanilir.
        /// </summary>
        private static (string? Released, bool Placeholder) ResolveRelease(IgdbGameDto dto)
        {
            if (dto.FirstReleaseDate == null) return (null, false);

            static string Text(long unix) => DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime.ToString("yyyy-MM-dd");

            var first = Text(dto.FirstReleaseDate.Value);
            var isFuture = dto.FirstReleaseDate.Value > DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            if (!isFuture || dto.ReleaseDates == null || dto.ReleaseDates.Count == 0) return (first, false);

            // Yalniz GELECEKTEKI gun bazli satirlar: IGDB ilk cikis tarihine alfa/beta/erken erisim
            // satirlarini katmiyor; gecmisteki oyle bir satir oyunu "cikmis" gosterirdi (olculdu: 1.652
            // beklenen oyunun 9'u).
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var exactDays = dto.ReleaseDates.Where(r => r.DateFormat == 0 && r.Date > now).Select(r => r.Date!.Value).ToList();
            return exactDays.Count > 0 ? (Text(exactDays.Min()), false) : (first, true);
        }

        public async Task<int> SearchAndIngestAsync(string term, int maxIngest, CancellationToken ct = default)
        {
            if (!IsConfigured || string.IsNullOrWhiteSpace(term) || maxIngest <= 0) return 0;

            var missCacheKey = $"igdb-search-miss:{term.ToLowerInvariant()}";
            if (_cache.TryGetValue(missCacheKey, out _)) return 0;

            var matches = await QueryGamesAsync($"{GameFields} search \"{term.Replace("\"", string.Empty)}\"; limit 10;", ct);
            if (matches == null || matches.Count == 0)
            {
                _cache.Set(missCacheKey, true, TimeSpan.FromMinutes(15));
                return 0;
            }

            var ingested = 0;
            foreach (var match in matches)
            {
                if (ingested >= maxIngest) break;
                if (string.IsNullOrWhiteSpace(match.Name) || match.Cover?.ImageId == null) continue;

                // Surum kayitlari ("... Ultimate Edition") katalogda ana oyunun kopyasi olur.
                // Toplu senkronda zaten eleniyordu; ANLIK arama yolunda elenmedigi icin
                // kullanici "fc 27" arayinca kopyalar geri geliyordu.
                if (GameTitleMatcher.IsEditionVariant(match.Name)) continue;

                var existing = await _context.Games.AsNoTracking().FirstOrDefaultAsync(g => g.IgdbId == match.Id, ct);
                if (existing != null) continue;

                var (released, placeholder) = ResolveRelease(match);
                var outcome = await UpsertAsync(match, released, ct, datePlaceholder: placeholder);
                if (outcome == UpsertOutcome.Added) ingested++;
            }

            if (ingested == 0) _cache.Set(missCacheKey, true, TimeSpan.FromMinutes(15));
            return ingested;
        }

        public async Task<int> SyncPopularAsync(int limitPerType, CancellationToken ct = default)
        {
            if (!IsConfigured) return 0;

            var signals = await GetPopularitySignalsAsync(limitPerType, ct);
            if (signals.Count == 0) return 0;

            var ids = signals.Keys.ToList();
            var known = await _context.Games.AsNoTracking()
                .Where(g => g.IgdbId != null && ids.Contains(g.IgdbId.Value))
                .Select(g => g.IgdbId!.Value)
                .ToListAsync(ct);

            var missing = ids.Except(known).ToList();
            if (missing.Count == 0) return 0;

            var added = 0;
            foreach (var chunk in missing.Chunk(40))
            {
                ct.ThrowIfCancellationRequested();

                var idList = string.Join(",", chunk);
                var games = await QueryGamesAsync($"{GameFields} where id = ({idList}); limit 40;", ct);
                if (games == null) continue;

                foreach (var dto in games)
                {
                    if (string.IsNullOrWhiteSpace(dto.Name) || dto.Cover?.ImageId == null) continue;
                    if (GameTitleMatcher.IsEditionVariant(dto.Name)) continue;

                    var (released, placeholder) = ResolveRelease(dto);

                    try
                    {
                        if (await UpsertAsync(dto, released, ct, datePlaceholder: placeholder) == UpsertOutcome.Added) added++;
                    }
                    catch (DbUpdateException ex)
                    {
                        _logger.LogWarning("[IGDB-Populer] '{Name}' yazilamadi: {Error}", dto.Name, ex.InnerException?.Message ?? ex.Message);
                        _context.ChangeTracker.Clear();
                    }
                }
            }

            if (added > 0)
            {
                // Yeni kayda populerlik skoru HEMEN yazilmali: TrendScoreJob 3 saatte bir kosuyor
                // ve o ana kadar oyun hicbir populerlik sinyali tasimadigi icin gundem/kesfet
                // filtrelerine takiliyor (olculdu: Wolverine katalogda vardi ama gundemde yoktu).
                var fresh = await _context.Games
                    .Where(g => g.IgdbId != null && missing.Contains(g.IgdbId.Value) && g.TrendScore <= 0)
                    .ToListAsync(ct);

                foreach (var game in fresh)
                {
                    if (signals.TryGetValue(game.IgdbId!.Value, out var score) && score > 0)
                    {
                        game.TrendScore = score;
                        game.TrendScoreUpdatedAt = DateTime.UtcNow;
                    }
                }

                if (fresh.Count > 0) await _context.SaveChangesAsync(ct);
                _context.ChangeTracker.Clear();

                _logger.LogInformation("[IGDB-Populer] Katalogda olmayan {Added} populer oyun eklendi.", added);
            }

            return added;
        }

        /// <summary>
        /// Henuz cikmamis ve beklenen oyunlar: tarihi hic olmayan ya da yalniz yil/ceyrek olarak
        /// duyurulmus yapimlar. Takvim senkronu (SyncReleaseWindowAsync) yalniz GUN bazli tam tarihi
        /// olan cikislari gorur; "2027" diye duyurulan oyun o taramaya hic girmez. Olculdu (3 Aralik
        /// 2026): Marvel's Iron Man IGDB'de kapagi ve bekleyeni olan bir kayitti, cikis tarihi yalniz
        /// "2027" oldugu icin katalogda yoktu; haber botu haberini 2020 cikisli Iron Man VR'a bagladi.
        /// Eslik eden kapi: bekleyen kullanici (hypes) esigi ve kapak; erotik tema (42) alinmaz.
        /// </summary>
        public async Task<int> SyncAnticipatedAsync(CancellationToken ct = default)
        {
            if (!IsConfigured || _settings.AnticipatedMaxGames <= 0) return 0;

            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var pageSize = Math.Clamp(_settings.PageSize, 1, 500);
            var minHypes = Math.Max(1, _settings.MinHypes);
            var added = 0;
            var linked = 0;

            for (var offset = 0; offset < _settings.AnticipatedMaxGames; offset += pageSize)
            {
                ct.ThrowIfCancellationRequested();

                var games = await QueryGamesAsync(
                    $"{GameFields} where (first_release_date = null | first_release_date > {now}) & hypes >= {minHypes} " +
                    $"& cover != null & version_parent = null & themes != (42); sort hypes desc; limit {pageSize}; offset {offset};", ct);
                if (games == null || games.Count == 0) break;

                var ids = games.Select(g => g.Id).ToList();
                var known = (await _context.Games.AsNoTracking()
                    .Where(g => g.IgdbId != null && ids.Contains(g.IgdbId.Value))
                    .Select(g => g.IgdbId!.Value)
                    .ToListAsync(ct)).ToHashSet();

                foreach (var dto in games)
                {
                    if (known.Contains(dto.Id)) continue;
                    if (string.IsNullOrWhiteSpace(dto.Name) || dto.Cover?.ImageId == null) continue;
                    if (GameTitleMatcher.IsEditionVariant(dto.Name)) continue;

                    try
                    {
                        var (released, placeholder) = ResolveRelease(dto);
                        var outcome = await UpsertAsync(dto, released, ct, datePlaceholder: placeholder, newGameIfOldRelease: true);
                        if (outcome == UpsertOutcome.Added) added++;
                        else if (outcome == UpsertOutcome.Updated) linked++;
                    }
                    catch (DbUpdateException ex)
                    {
                        _logger.LogWarning("[IGDB-Beklenen] '{Name}' yazilamadi: {Error}", dto.Name, ex.InnerException?.Message ?? ex.Message);
                    }
                    finally
                    {
                        _context.ChangeTracker.Clear();
                    }
                }

                if (games.Count < pageSize) break;
                await Task.Delay(_settings.DelayBetweenRequestsMs, ct);
            }

            if (added > 0 || linked > 0)
            {
                _logger.LogInformation("[IGDB-Beklenen] {Added} beklenen oyun eklendi, {Linked} mevcut satir IGDB'ye baglandi.", added, linked);
            }
            return added;
        }

        /// <summary>
        /// Adi TAM olarak verilen ada esit olan oyunu IGDB'den getirir (yoksa null). Esitlik arama
        /// kelimeleri uzerinden: kesme isareti, tire, buyuk/kucuk harf fark etmez ("marvels iron man"
        /// == "Marvel's Iron-Man"), ama fazla kelime kabul edilmez ("... VR" baska oyundur).
        /// Ayni adla birden fazla kayit varsa beklenen (hypes), sonra en cok oylanan secilir.
        /// </summary>
        public async Task<(Game? Game, bool Added)> IngestExactNameAsync(string name, CancellationToken ct = default)
        {
            if (!IsConfigured) return (null, false);

            var wanted = GameSearchKeys.NormalizeName(name);
            if (wanted.Length < 3 || wanted.Length > 120) return (null, false);

            var missCacheKey = $"igdb-exact-miss:{wanted}";
            if (_cache.TryGetValue(missCacheKey, out _)) return (null, false);

            // Arama terimi normalize edilmis ad: IGDB "Marvels Iron-Man" icin bos, "marvels iron man"
            // icin dogru kaydi donduruyor (olculdu). Yalniz [a-z0-9 ] icerdigi icin kacis gerekmez.
            var matches = await QueryGamesAsync($"{GameFields} search \"{wanted}\"; limit 15;", ct);
            var match = (matches ?? new List<IgdbGameDto>())
                .Where(m => !string.IsNullOrWhiteSpace(m.Name)
                    && m.Cover?.ImageId != null
                    && !GameTitleMatcher.IsEditionVariant(m.Name)
                    && GameSearchKeys.NormalizeName(m.Name) == wanted)
                .OrderByDescending(m => m.Hypes ?? 0)
                .ThenByDescending(m => m.TotalRatingCount ?? 0)
                .ThenByDescending(m => m.FirstReleaseDate ?? 0)
                .FirstOrDefault();

            if (match == null)
            {
                _cache.Set(missCacheKey, true, TimeSpan.FromMinutes(30));
                return (null, false);
            }

            var (released, placeholder) = ResolveRelease(match);
            var outcome = await UpsertAsync(match, released, ct, datePlaceholder: placeholder, newGameIfOldRelease: true);
            var game = await _context.Games.AsNoTracking().FirstOrDefaultAsync(g => g.IgdbId == match.Id, ct);
            return (game, outcome == UpsertOutcome.Added);
        }

        public async Task<Game?> IngestBySlugOrNameAsync(string slugOrName, CancellationToken ct = default)
        {
            if (!IsConfigured || string.IsNullOrWhiteSpace(slugOrName)) return null;

            var safe = slugOrName.Replace("\"", string.Empty);
            // Once slug ile birebir dene (web/mobil linkleri slug tasiyor), sonra serbest arama.
            var matches = await QueryGamesAsync($"{GameFields} where slug = \"{safe}\"; limit 1;", ct);
            if (matches == null || matches.Count == 0)
            {
                var asName = safe.Replace('-', ' ');
                matches = await QueryGamesAsync($"{GameFields} search \"{asName}\"; limit 5;", ct);
            }

            var match = matches?.FirstOrDefault(m => !string.IsNullOrWhiteSpace(m.Name));
            if (match == null) return null;

            var (released, placeholder) = ResolveRelease(match);
            await UpsertAsync(match, released, ct, datePlaceholder: placeholder);
            return await _context.Games.FirstOrDefaultAsync(g => g.IgdbId == match.Id, ct);
        }

        public async Task EnrichGameAsync(Game game, CancellationToken ct = default)
        {
            // Zaten kontrol edilmis veya kaynagi IGDB olan satirda is yok.
            if (!IsConfigured || game.IgdbCheckedAt != null || game.IgdbId != null) return;

            Game? tracked = null;
            try
            {
                var safeName = game.Name.Replace("\"", string.Empty);
                var matches = await QueryGamesAsync(
                    $"fields id, name, total_rating, total_rating_count, first_release_date, platforms.name, platforms.abbreviation, platforms.slug; where name ~ \"{safeName}\"; limit 5;", ct);

                var match = PickBestMatch(matches, game.Name, game.Released);

                tracked = await _context.Games.FirstOrDefaultAsync(g => g.Id == game.Id, ct);
                if (tracked == null) return;

                tracked.IgdbCheckedAt = DateTime.UtcNow;

                if (match != null && !await _context.Games.AnyAsync(g => g.IgdbId == match.Id && g.Id != tracked.Id, ct))
                {
                    tracked.IgdbId = match.Id;
                    if (match.TotalRating > 0 && !GameRelease.IsUnreleased(tracked, DateTime.UtcNow))
                    {
                        tracked.IgdbRating = Math.Round(match.TotalRating.Value, 1);
                        tracked.IgdbRatingCount = match.TotalRatingCount;
                    }
                }

                await _context.SaveChangesAsync(ct);

                // Cagiran taraf AsNoTracking kopyayla calisiyor olabilir; alanlari ona da yaz.
                game.IgdbId = tracked.IgdbId;
                game.IgdbRating = tracked.IgdbRating;
                game.IgdbRatingCount = tracked.IgdbRatingCount;
                game.IgdbCheckedAt = tracked.IgdbCheckedAt;
            }
            catch (Exception ex)
            {
                // Detay sayfasi IGDB yuzunden ASLA dusmemeli.
                _logger.LogWarning(ex, "[IGDB] Anlik zenginlestirme basarisiz ({Name})", game.Name);
            }
            finally
            {
                // Takipli kopya context'ten cikarilir. Cagiran (RawgGameService) ayni satirin
                // AsNoTracking kopyasini sonra _context.Games.Update ile ekliyor; takipli ikiz
                // kalirsa EF "another instance with the same key value is already being tracked"
                // firlatiyordu (30 Eyl 2026, /api/games/drip-drip 500). Basarisiz kayitta da
                // cikarilir ki cagiranin sonraki SaveChanges'i yarim degisikligi tekrar yazmasin.
                if (tracked != null && !ReferenceEquals(tracked, game))
                {
                    _context.Entry(tracked).State = EntityState.Detached;
                }
            }
        }

        /// <summary>
        /// Kullanilan populerlik kaynaklari ve agirliklari. Tip kimlikleri IGDB'nin
        /// popularity_types ucundan alindi:
        ///   2  = Want to Play  (IGDB, PLATFORM BAGIMSIZ - beklenti; GTA VI gibi konsol
        ///        ozel yapimlar ancak burada temsil ediliyor)
        ///   3  = Playing       (IGDB, su an oynanan)
        ///   1  = Visits        (IGDB, sayfa ilgisi)
        ///   34 = 24hr Hours Watched (Twitch, gunluk konusulurluk)
        /// Steam kaynakli tipler (5, 9, 10) BILEREK yok: Steam sinyalini zaten dogrudan
        /// magaza listelerinden aliyoruz ve burada da kullanmak PC'yi iki kez agirliklandirip
        /// konsol yapimlarini geriye itiyordu.
        /// </summary>
        private static readonly (int Type, double Weight)[] PopularityTypes =
        {
            (2, 1.0),
            (3, 0.8),
            (1, 0.5),
            (34, 0.6),
        };

        public async Task<Dictionary<int, double>> GetPopularitySignalsAsync(int limitPerType, CancellationToken ct = default)
        {
            var result = new Dictionary<int, double>();
            if (!IsConfigured) return result;

            var token = await GetAccessTokenAsync(ct);
            if (token == null) return result;

            foreach (var (type, weight) in PopularityTypes)
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    var query = $"fields game_id, value, popularity_type; where popularity_type = {type}; " +
                                $"sort value desc; limit {Math.Min(limitPerType, 500)};";

                    using var request = new HttpRequestMessage(HttpMethod.Post, $"{_settings.BaseUrl}popularity_primitives");
                    request.Headers.Add("Client-ID", _settings.ClientId);
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    request.Content = new StringContent(query, Encoding.UTF8, "text/plain");

                    var response = await _httpClient.SendAsync(request, ct);
                    if (!response.IsSuccessStatusCode) continue;

                    var rows = await response.Content.ReadFromJsonAsync<List<IgdbPopularityDto>>(cancellationToken: ct);
                    if (rows == null || rows.Count == 0) continue;

                    // Degerler 0..1 arasinda ve kaynaklar arasi olcek farkli; her kaynagi kendi
                    // en yuksek degerine gore 0..100'e normalize edip agirlikla topluyoruz.
                    var max = rows.Max(r => r.Value);
                    if (max <= 0) continue;

                    foreach (var row in rows)
                    {
                        var normalized = row.Value / max * 100.0 * weight;
                        result[row.GameId] = result.GetValueOrDefault(row.GameId) + normalized;
                    }

                    await Task.Delay(_settings.DelayBetweenRequestsMs, ct);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "[IGDB] Populerlik sinyali alinamadi (tip {Type})", type);
                }
            }

            return result;
        }

        public async Task<int> SyncTagsAsync(int batchSize, CancellationToken ct = default)
        {
            if (!IsConfigured) return 0;

            var now = DateTime.UtcNow;
            var cutoff = now.AddDays(-_settings.TagRefreshDays);

            // IX_Games_TagSyncQueue (partial, IgdbId IS NOT NULL) bu sorguyu karsiliyor.
            // Populer once: kota/kesinti olursa en cok gezilen oyunlar etiketlenmis olur.
            var queue = await _context.Games
                .AsNoTracking()
                .Where(g => g.IgdbId != null && (g.TagsSyncedAt == null || g.TagsSyncedAt < cutoff))
                .OrderByDescending(g => g.RawgAdded ?? 0)
                .Take(batchSize)
                .Select(g => new { g.Id, IgdbId = g.IgdbId!.Value })
                .ToListAsync(ct);

            if (queue.Count == 0) return 0;

            var processed = 0;
            foreach (var chunk in queue.Chunk(_settings.PageSize))
            {
                ct.ThrowIfCancellationRequested();

                var idList = string.Join(",", chunk.Select(x => x.IgdbId));
                var dtos = await QueryGamesAsync(
                    "fields id, themes.name, themes.slug, keywords.name, keywords.slug, game_modes.name, game_modes.slug, " +
                    $"player_perspectives.name, player_perspectives.slug, similar_games; where id = ({idList}); limit {chunk.Length};", ct);

                if (dtos == null)
                {
                    // 429 veya ag hatasi: kuyrugu yakmadan cik, sonraki kosuda ayni yerden devam eder.
                    _logger.LogWarning("[IGDB-Tags] Toplu sorgu basarisiz; kosu kesildi ({Processed} islendi).", processed);
                    break;
                }

                var byIgdbId = dtos.ToDictionary(d => d.Id);
                var gameIds = chunk.Select(x => x.Id).ToList();
                var rows = await _context.Games.Where(g => gameIds.Contains(g.Id)).ToListAsync(ct);
                var tagsByGame = (await _context.GameTags.Where(t => gameIds.Contains(t.GameId)).ToListAsync(ct))
                    .GroupBy(t => t.GameId)
                    .ToDictionary(g => g.Key, g => g.ToList());

                foreach (var row in rows)
                {
                    // Cevap gelmese de isaretle: IGDB'de silinmis kayit kuyrugu sonsuza dek tikamasin.
                    row.TagsSyncedAt = now;
                    if (!byIgdbId.TryGetValue(row.IgdbId!.Value, out var dto)) continue;

                    GameTagWriter.Replace(_context, row.Id, GameTagWriter.SourceIgdb, GameTagWriter.FromIgdb(dto),
                        tagsByGame.GetValueOrDefault(row.Id) ?? new List<GameTag>());
                    row.IgdbSimilarJson = System.Text.Json.JsonSerializer.Serialize((dto.SimilarGames ?? new List<int>()).Take(20));
                }

                await _context.SaveChangesAsync(ct);
                // 500 oyun x onlarca etiket: izleyiciyi bosaltmazsak sonraki parti yavaslar ve bellek sisar.
                _context.ChangeTracker.Clear();
                processed += rows.Count;

                await Task.Delay(_settings.DelayBetweenRequestsMs, ct);
            }

            _logger.LogInformation("[IGDB-Tags] {Count} oyunun etiketleri ve benzer listesi yazildi.", processed);
            return processed;
        }

        public async Task<int> RepairShiftedReleaseDatesAsync(int batchSize, CancellationToken ct = default)
        {
            if (!IsConfigured) return 0;

            var todayIso = DateTime.UtcNow.ToString("yyyy-MM-dd");

            // IGDB senkronunun DOKUNDUGU tum pencere dogrulanir: yalnizca gelecek tarihlileri
            // kontrol etmek yetmedi, cunku release_dates'in GECMIS gecisi de eski oyunlara
            // yanlis tarih yazmisti (Path of Exile 2013 -> Tem 2026, CoD: Black Ops 2010 -> Tem 2026:
            // bunlar o oyunlarin yeni platform surumlerinin tarihleriydi).
            // Pencere = son 18 ay + gelecek. Disindaki eski katalog RAWG'dan tek kaynakli geldi,
            // orada bozulma yok.
            var windowStart = DateTime.UtcNow.AddMonths(-18).ToString("yyyy-MM-dd");
            var suspects = await _context.Games
                .Where(g => g.IgdbId != null
                    && g.Released != null
                    && string.Compare(g.Released, windowStart) >= 0
                    && (g.ReleaseDateVerifiedAt == null || g.ReleaseDateVerifiedAt < _verifyBefore))
                .OrderByDescending(g => g.RawgAdded ?? 0)
                .Take(batchSize)
                .ToListAsync(ct);

            if (suspects.Count == 0) return 0;

            var idList = string.Join(",", suspects.Select(s => s.IgdbId!.Value));
            var truth = await QueryGamesAsync($"fields id, first_release_date; where id = ({idList}); limit {suspects.Count};", ct);
            if (truth == null || truth.Count == 0) return 0;

            var firstReleaseById = truth
                .Where(t => t.FirstReleaseDate != null)
                .ToDictionary(t => t.Id, t => DateTimeOffset.FromUnixTimeSeconds(t.FirstReleaseDate!.Value).UtcDateTime.ToString("yyyy-MM-dd"));

            var fixedCount = 0;
            var now = DateTime.UtcNow;
            foreach (var game in suspects)
            {
                // Dogrulandi olarak isaretle: kuyruk boylece kuruyor, aksi halde ayni kayitlar
                // her kosuda yeniden sorgulanip yeni oyunlara sira gelmiyor.
                game.ReleaseDateVerifiedAt = now;

                if (!firstReleaseById.TryGetValue(game.IgdbId!.Value, out var correct)) continue;
                if (correct == game.Released) continue;

                _logger.LogInformation("[IGDB] Tarih onarildi: {Name} {Wrong} -> {Correct}", game.Name, game.Released, correct);
                game.Released = correct;
                fixedCount++;
            }

            await _context.SaveChangesAsync(ct);
            return fixedCount;
        }

        /// <summary>IGDB games ucuna Apicalypse sorgusu atar. Hata halinde null.</summary>
        private async Task<List<IgdbGameDto>?> QueryGamesAsync(string query, CancellationToken ct)
        {
            var token = await GetAccessTokenAsync(ct);
            if (token == null) return null;

            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_settings.BaseUrl}games");
                request.Headers.Add("Client-ID", _settings.ClientId);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                request.Content = new StringContent(query, Encoding.UTF8, "text/plain");

                var response = await _httpClient.SendAsync(request, ct);
                if (!response.IsSuccessStatusCode) return null;

                return await response.Content.ReadFromJsonAsync<List<IgdbGameDto>>(cancellationToken: ct);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "[IGDB] Anlik sorgu hatasi");
                return null;
            }
        }

        public async Task<int> EnrichExistingGamesAsync(int batchSize, CancellationToken ct = default)
        {
            if (!IsConfigured) return 0;

            var token = await GetAccessTokenAsync(ct);
            if (token == null) return 0;

            // Kuyruk: IGDB eslesmesi olmayan, populerlige gore en degerli oyunlar once.
            // IgdbId dolduktan sonra satir kuyruktan cikar, boylece is bittikce kuyruk kurur.
            // Steam/IGDB kaynakli satirlar da kuyrukta (eskiden "RawgId > 0" vardi: Steam'den gelen
            // WARDOGS, AION 2 gibi oyunlar IGDB puanini HIC almiyordu).
            // Tazeleme: eslesmis oyun 30 gunde bir; son 120 gunde cikmis oyun 7 gunde bir (puan
            // cikistan sonraki haftalarda olusuyor); eslesmeyen ama son 2 yilda cikan/cikacak oyun
            // 30 gunde bir yeniden aranir (IGDB kaydi sonradan acilabiliyor).
            var now = DateTime.UtcNow;
            var recheckBefore = now.AddDays(-30);
            var recentRecheckBefore = now.AddDays(-7);
            var recentFrom = now.AddDays(-120).ToString("yyyy-MM-dd");
            var unmatchedFrom = now.AddYears(-2).ToString("yyyy-MM-dd");
            var batch = await _context.Games
                .Where(g => g.IgdbCheckedAt == null
                    || (g.IgdbId != null && g.IgdbCheckedAt < recheckBefore)
                    || (g.IgdbId != null && g.IgdbCheckedAt < recentRecheckBefore
                        && g.Released != null && string.Compare(g.Released, recentFrom) >= 0)
                    || (g.IgdbId == null && g.IgdbCheckedAt < recheckBefore
                        && (g.Released == null || string.Compare(g.Released, unmatchedFrom) >= 0))
                    // "~" duzeltmesinden once "eslesme yok" isaretlenenler bir kez yeniden aranir.
                    || (g.IgdbId == null && g.IgdbCheckedAt < CaseInsensitiveMatchSince))
                .OrderBy(g => g.IgdbCheckedAt == null ? 0 : 1)
                .ThenByDescending(g => g.RawgAdded ?? 0)
                .Take(batchSize)
                .Select(g => new { g.Id, g.Name, g.Released, g.IgdbId })
                .ToListAsync(ct);

            if (batch.Count == 0) return 0;

            var processed = 0;

            foreach (var item in batch)
            {
                ct.ThrowIfCancellationRequested();

                try
                {
                    // Apicalypse'te tirnak kacisi: ad icindeki " karakteri sorguyu bozar.
                    var safeName = item.Name.Replace("\"", string.Empty);
                    // Eslesmis satir kimlikle tazelenir (adla aramak baska kayda kayabilir).
                    // "~" = buyuk/kucuk harf duyarsiz tam esitlik. "=" ile Steam'in BUYUK HARF
                    // adlari ("WARDOGS") IGDB'nin "Wardogs"una hic eslesmiyordu.
                    var where = item.IgdbId != null
                        ? $"where id = {item.IgdbId.Value}; limit 1;"
                        : $"where name ~ \"{safeName}\"; limit 5;";
                    var query = "fields id, name, total_rating, total_rating_count, first_release_date, " +
                                "platforms.name, platforms.abbreviation, platforms.slug; " + where;

                    using var request = new HttpRequestMessage(HttpMethod.Post, $"{_settings.BaseUrl}games");
                    request.Headers.Add("Client-ID", _settings.ClientId);
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    request.Content = new StringContent(query, Encoding.UTF8, "text/plain");

                    var response = await _httpClient.SendAsync(request, ct);
                    if (!response.IsSuccessStatusCode)
                    {
                        // 429 gibi durumlarda kuyrugu yakmadan cik; sonraki kosuda devam eder.
                        _logger.LogWarning("[IGDB] Zenginlestirme durdu ({Status}).", response.StatusCode);
                        break;
                    }

                    var matches = await response.Content.ReadFromJsonAsync<List<IgdbGameDto>>(cancellationToken: ct);
                    var match = PickBestMatch(matches, item.Name, item.Released);

                    var game = await _context.Games.FirstOrDefaultAsync(g => g.Id == item.Id, ct);
                    if (game == null) continue;

                    // Eslesme bulunsun bulunmasin isaretle: kuyruk ancak boyle kuruyor.
                    game.IgdbCheckedAt = DateTime.UtcNow;

                    if (match != null)
                    {
                        // Ayni IGDB kaydi baska bir satira baglanmis olabilir (unique index).
                        var taken = await _context.Games.AnyAsync(g => g.IgdbId == match.Id && g.Id != game.Id, ct);
                        if (!taken)
                        {
                            game.IgdbId = match.Id;
                            // Cikmamis oyunun puani gosterilmez (GameRelease.IsUnreleased).
                            if (match.TotalRating > 0 && !GameRelease.IsUnreleased(game, DateTime.UtcNow))
                            {
                                game.IgdbRating = Math.Round(match.TotalRating.Value, 1);
                                game.IgdbRatingCount = match.TotalRatingCount;
                            }
                            // Platformlari tamamla (birlestirerek): RAWG kaydinda eksik kalan
                            // konsol platformlari boylece geri geliyor.
                            if (match.Platforms?.Count > 0)
                                game.PlatformsJson = MergePlatformJson(game.PlatformsJson, SerializePlatforms(match.Platforms));
                        }
                    }

                    await _context.SaveChangesAsync(ct);
                    processed++;
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "[IGDB] Zenginlestirme hatasi ({Name})", item.Name);
                }

                await Task.Delay(_settings.DelayBetweenRequestsMs, ct);
            }

            _logger.LogInformation("[IGDB] Zenginlestirme: {Processed} oyun islendi.", processed);
            return processed;
        }

        /// <summary>Isim ayni olan birden fazla IGDB kaydindan yila en yakin olani secer.</summary>
        private static IgdbGameDto? PickBestMatch(List<IgdbGameDto>? matches, string name, string? released)
        {
            if (matches == null || matches.Count == 0) return null;
            if (matches.Count == 1) return matches[0];

            var year = released != null && released.Length >= 4 && int.TryParse(released[..4], out var y) ? y : (int?)null;
            if (year == null) return matches.OrderByDescending(m => m.TotalRatingCount ?? 0).First();

            return matches
                .OrderBy(m =>
                {
                    if (m.FirstReleaseDate == null) return int.MaxValue;
                    var mYear = DateTimeOffset.FromUnixTimeSeconds(m.FirstReleaseDate.Value).Year;
                    return Math.Abs(mYear - year.Value);
                })
                .ThenByDescending(m => m.TotalRatingCount ?? 0)
                .First();
        }

        private async Task<string?> GetAccessTokenAsync(CancellationToken ct)
        {
            if (_cache.TryGetValue(TokenCacheKey, out string? cached) && !string.IsNullOrEmpty(cached))
                return cached;

            try
            {
                var url = $"{_settings.TokenUrl}?client_id={Uri.EscapeDataString(_settings.ClientId)}" +
                          $"&client_secret={Uri.EscapeDataString(_settings.ClientSecret)}&grant_type=client_credentials";
                var response = await _httpClient.PostAsync(url, null, ct);
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("[IGDB] Token alinamadi ({Status}). ClientId/Secret dogru mu?", response.StatusCode);
                    return null;
                }

                var dto = await response.Content.ReadFromJsonAsync<IgdbTokenResponseDto>(cancellationToken: ct);
                if (string.IsNullOrEmpty(dto?.AccessToken)) return null;

                // Sona ermeden bir gun once yenile.
                var lifetime = TimeSpan.FromSeconds(Math.Max(dto.ExpiresIn - 86400, 3600));
                _cache.Set(TokenCacheKey, dto.AccessToken, lifetime);
                return dto.AccessToken;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "[IGDB] Token istegi hatasi");
                return null;
            }
        }

        private enum UpsertOutcome { Skipped, Added, Updated }

        private async Task<UpsertOutcome> UpsertAsync(
            IgdbGameDto dto, string? released, CancellationToken ct,
            Dictionary<string, List<Game>>? preloadedNameMatches = null, bool deferSave = false,
            HashSet<string>? takenSlugs = null, HashSet<int>? pageAddedIgdbIds = null, bool datePlaceholder = false,
            bool newGameIfOldRelease = false)
        {
            // datePlaceholder: "released" yalniz yil/ceyrek duyurusunun donem sonu (bkz. ResolveRelease).
            // Eslesmede yil olarak kullanilir ama HICBIR satira yazilmaz; oyun "cikmadi" isaretlenir.
            var writeReleased = datePlaceholder ? null : released;
            var upcomingSignal = datePlaceholder ? true : GameRelease.IgdbSignal(dto.FirstReleaseDate, dto.Hypes);

            var syntheticRawgId = -(IgdbRawgIdOffset + dto.Id);

            // IGDB ayni oyun icin HER PLATFORMA ayri release_date satiri donduruyor (PS5, PC,
            // Xbox...). Toplu yazmada bu satirlarin ikincisi ayni IgdbId ile ikinci kez
            // eklenmeye calisiyor ve unique index ihlali TUM sayfayi dusuruyordu.
            if (pageAddedIgdbIds != null && pageAddedIgdbIds.Contains(dto.Id))
                return UpsertOutcome.Skipped;

            var existing = await _context.Games.FirstOrDefaultAsync(g => g.IgdbId == dto.Id, ct);

            // IGDB kaydi yoksa: ayni oyun baska kaynaktan (RAWG/Steam) gelmis olabilir.
            // Isim + yil eslesmesiyle mevcut satiri bul, yeni satir acmak yerine ONU tazele.
            // Toplu senkronda sozluk onceden dolduruldugu icin ekstra sorgu atilmaz.
            existing ??= preloadedNameMatches != null
                ? MatchFromPreloaded(preloadedNameMatches, dto.Name!, released)
                : await FindByNameAndYearAsync(dto.Name!, released, ct);

            // Cikmamis oyun, ayni adla bir yildan uzun suredir cikmis olan kayitla AYNI oyun olamaz
            // (yeniden yapim / yeni bolum: "Fable" 2004 ve gelecek "Fable"). Ad eslesmesi yila en yakini
            // sectigi icin tek aday eski oyunsa onu donduruyor; beklenen oyun taramasi o satiri
            // guncelleyip yeni oyunu hic eklemezdi. Yalniz bu taramada ve tam adla getirmede acik.
            if (newGameIfOldRelease && existing != null && existing.IgdbId != dto.Id)
            {
                var dtoUnreleased = dto.FirstReleaseDate == null || dto.FirstReleaseDate > DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                var yearAgo = DateTime.UtcNow.AddYears(-1).ToString("yyyy-MM-dd");
                if (dtoUnreleased && existing.Released != null && string.CompareOrdinal(existing.Released, yearAgo) < 0)
                {
                    existing = null;
                }
            }

            if (existing != null)
            {
                var dirty = false;
                if (existing.IgdbId == null) { existing.IgdbId = dto.Id; dirty = true; }

                // TARIH KURALI (agir bir veri kaybindan sonra yazildi):
                // IGDB release_dates ucu bir oyunun HER PLATFORM/SURUM cikisi icin ayri satir
                // dondurur. Onceki surum "farkliysa yaz" diyordu ve Elden Ring'in Switch 2
                // surumunun tarihi (28 Agu 2026) ana kayda yazilip 2022 cikisli oyun "gelecekte
                // cikacak" gorunuyordu (ayni sekilde S.T.A.L.K.E.R. 2 vb.).
                // Dogru kural: CIKMIS bir oyunun tarihine ASLA dokunma; yalnizca tarihi hic
                // olmayan veya henuz cikmamis kayitlarda guncelle (erteleme senaryosu).
                // RAWG satirlarinda (RawgId > 0) tarihin sahibi RawgUpcomingSyncJob'dur; IGDB
                // yalniz bos tarihi doldurur. Ikisi de yazarsa ertelenen oyunda (God of War
                // Laufey: RAWG 2027-05-20) her kosu bir oncekinin tarihini ezer.
                var todayIso = DateTime.UtcNow.ToString("yyyy-MM-dd");
                var existingAlreadyOut = existing.Released != null
                    && string.CompareOrdinal(existing.Released, todayIso) <= 0;

                if (existing.Released == null && writeReleased != null)
                {
                    existing.Released = writeReleased;
                    dirty = true;
                }
                else if (!existingAlreadyOut && writeReleased != null
                    && existing.RawgId <= 0
                    && string.CompareOrdinal(writeReleased, todayIso) > 0
                    && existing.Released != writeReleased)
                {
                    // Henuz cikmamis oyun + yeni tarih de gelecekte => gercek erteleme/one cekme.
                    existing.Released = writeReleased;
                    dirty = true;
                }

                // "Cikmadi" isareti: tarihsiz ama bekleneni olan oyunda inceleme kilidi. Cikmis oyuna
                // (ayni adli eski kayit) yil duyurusu yuzunden isaret konmaz.
                if (!(datePlaceholder && existingAlreadyOut)
                    && GameRelease.ApplyUpcomingSignal(existing, upcomingSignal, DateTime.UtcNow))
                    dirty = true;

                if (string.IsNullOrEmpty(existing.BackgroundImage) && dto.Cover?.ImageId != null)
                {
                    existing.BackgroundImage = BackgroundUrl(dto);
                    dirty = true;
                }
                if (string.IsNullOrEmpty(existing.GenresJson) && dto.Genres?.Count > 0)
                {
                    existing.GenresJson = SerializeGenres(dto.Genres);
                    dirty = true;
                }
                // Platformlar BIRLESTIRILIR, uzerine YAZILMAZ. Uzerine yazan ilk surum agir bir
                // veri kaybina yol acti: bir oyunun IGDB kaydinda yalnizca yeni bir surumun
                // platformu bulunabiliyor ve mevcut tam liste siliniyordu (olculdu: Elden Ring
                // "switch-2" tek platformuna dustu).
                if (dto.Platforms?.Count > 0)
                {
                    var merged = MergePlatformJson(existing.PlatformsJson, SerializePlatforms(dto.Platforms));
                    if (existing.PlatformsJson != merged)
                    {
                        existing.PlatformsJson = merged;
                        dirty = true;
                    }
                }
                if (string.IsNullOrEmpty(existing.Description) && !string.IsNullOrWhiteSpace(dto.Summary))
                {
                    existing.Description = dto.Summary;
                    dirty = true;
                }

                // IGDB puani her zaman tazelenir: puanlar zamanla degisir ve bu alan
                // yalnizca IGDB'ye ait (baska kaynagin verisini ezmez). Cikmamis oyunda yazilmaz.
                if (dto.TotalRating > 0 && Math.Abs((existing.IgdbRating ?? 0) - dto.TotalRating.Value) > 0.01
                    && !GameRelease.IsUnreleased(existing, DateTime.UtcNow))
                {
                    existing.IgdbRating = Math.Round(dto.TotalRating.Value, 1);
                    existing.IgdbRatingCount = dto.TotalRatingCount;
                    dirty = true;
                }

                // Populerlik sinyali yoksa IGDB'ninkini yaz (gundem vitrini bunu kullaniyor).
                var igdbPopularity = dto.Hypes ?? (dto.TotalRatingCount is > 0 ? dto.TotalRatingCount * 3 : null);
                if (igdbPopularity is > 0 && (existing.RawgAdded ?? 0) < igdbPopularity)
                {
                    existing.RawgAdded = igdbPopularity;
                    dirty = true;
                }

                if (!dirty) return UpsertOutcome.Skipped;

                // Toplu senkronda yazma sayfa sonuna ertelenir (bkz. deferSave).
                if (deferSave) return UpsertOutcome.Updated;

                try
                {
                    await _context.SaveChangesAsync(ct);
                    return UpsertOutcome.Updated;
                }
                catch (DbUpdateException ex)
                {
                    _logger.LogWarning(ex, "[IGDB] Guncelleme catismasi: {Name}", dto.Name);
                    _context.Entry(existing).State = EntityState.Detached;
                    return UpsertOutcome.Skipped;
                }
            }

            var slug = !string.IsNullOrWhiteSpace(dto.Slug) ? dto.Slug! : SlugifyName(dto.Name!);

            // Slug cakismasi: toplu senkronda sayfa basinda cekilen kume kullanilir. Her yeni
            // kayit icin ayri AnyAsync atmak sayfa basina 500 sorgu demekti ve senkronun hic
            // bitmemesinin ana sebeplerinden biriydi.
            var slugTaken = takenSlugs != null
                ? takenSlugs.Contains(slug)
                : await _context.Games.AnyAsync(g => g.Slug == slug, ct);
            if (slugTaken) slug = $"{slug}-igdb-{dto.Id}";
            takenSlugs?.Add(slug);

            var developers = (dto.InvolvedCompanies ?? new List<IgdbInvolvedCompanyDto>())
                .Where(c => c.Developer && c.Company?.Name != null)
                .Select(c => new { Name = c.Company!.Name!, Slug = c.Company.Slug ?? SlugifyName(c.Company.Name!), ImageBackground = (string?)null })
                .ToList();
            var publishers = (dto.InvolvedCompanies ?? new List<IgdbInvolvedCompanyDto>())
                .Where(c => c.Publisher && c.Company?.Name != null)
                .Select(c => new { Name = c.Company!.Name!, Slug = c.Company.Slug ?? SlugifyName(c.Company.Name!) })
                .ToList();

            var officialSite = dto.Websites?.FirstOrDefault(w => w.Category == 1)?.Url;

            var newGame = new Game
            {
                RawgId = syntheticRawgId,
                IgdbId = dto.Id,
                Slug = slug,
                Name = dto.Name!,
                Released = writeReleased,
                BackgroundImage = BackgroundUrl(dto),
                CoverImage = dto.Cover?.ImageId != null ? CoverUrl(dto.Cover.ImageId, "t_cover_big") : null,
                Description = dto.Summary,
                WebsiteUrl = officialSite,
                // Kaynaklar karistirilmaz: arayuz "Metacritic" ve "RAWG" diye etiketliyor.
                // Eskiden IGDB elestirmen ortalamasi Metacritic'e, IGDB puani/20 RAWG puanina
                // yaziliyordu; RAWG'da hic olmayan oyunda "RAWG puani" gorunuyordu. Metacritic'i
                // MetacriticSyncJob gercek kaynaktan doldurur (MetacriticUrl bos = kuyrukta).
                Metacritic = null,
                Rating = null,
                IgdbRating = dto.TotalRating > 0 && !datePlaceholder && !GameRelease.IsUnreleased(released, null, DateTime.UtcNow)
                    ? Math.Round(dto.TotalRating.Value, 1) : null,
                IgdbRatingCount = dto.TotalRatingCount,
                // Populerlik sinyali: hypes (bekleyen kullanici) yoksa oy sayisindan turetilir;
                // ikisi de yoksa gundem vitrini bu oyunu one cikaramaz (dogru davranis).
                RawgAdded = dto.Hypes ?? (dto.TotalRatingCount is > 0 ? dto.TotalRatingCount * 3 : null),
                GenresJson = dto.Genres?.Count > 0 ? SerializeGenres(dto.Genres) : null,
                PlatformsJson = dto.Platforms?.Count > 0 ? SerializePlatforms(dto.Platforms) : null,
                DevelopersJson = developers.Count > 0 ? System.Text.Json.JsonSerializer.Serialize(developers) : null,
                PublishersJson = publishers.Count > 0 ? System.Text.Json.JsonSerializer.Serialize(publishers) : null,
                ImportSource = "igdb",
                ImportedAt = DateTime.UtcNow,
                LastSyncedAt = DateTime.UtcNow,
                // RAWG detay backfill kuyrugu zaten RawgId > 0 filtreli; IGDB verisi tam geldigi
                // icin ayrica isaretliyoruz.
                DetailSyncedAt = DateTime.UtcNow,
            };
            GameRelease.ApplyUpcomingSignal(newGame, upcomingSignal, DateTime.UtcNow);

            // Toplu senkronda kayit HEMEN yazilmaz: her oyun icin ayri SaveChanges uzak
            // Postgres'te kosuyu saatlere cikariyordu (olculdu: takvim senkronu hic bitmedi).
            // Sayfa sonunda tek seferde yazilir.
            if (deferSave)
            {
                await _context.Games.AddAsync(newGame, ct);
                pageAddedIgdbIds?.Add(dto.Id);
                return UpsertOutcome.Added;
            }

            try
            {
                await _context.Games.AddAsync(newGame, ct);
                await _context.SaveChangesAsync(ct);
                return UpsertOutcome.Added;
            }
            catch (DbUpdateException)
            {
                _context.Entry(newGame).State = EntityState.Detached;
                return UpsertOutcome.Skipped;
            }
        }

        /// <summary>Onceden yuklenmis isim sozlugunden yil toleransli eslesme secer.</summary>
        private static Game? MatchFromPreloaded(Dictionary<string, List<Game>> byNormalizedName, string name, string? released)
        {
            if (!byNormalizedName.TryGetValue(NormalizeName(name), out var candidates)) return null;

            var year = released != null && released.Length >= 4 && int.TryParse(released[..4], out var y) ? y : (int?)null;
            return PickClosestByYear(candidates, year);
        }

        /// <summary>
        /// Ayni isimli adaylar arasindan yila EN YAKIN olani secer.
        ///
        /// Onceki kural "yillar farkliysa eslesme yok" idi ve her farkli tarih yeni bir katalog
        /// satiri aciyordu. Kaynaklarin tarihleri sistematik olarak kayiyor (RAWG erken erisimi,
        /// IGDB ilk cikisi, Steam 1.0'i yaziyor), yani bu kural kopya URETIYORDU: dedupe
        /// birlestiriyor, bir sonraki senkron ayni kopyayi geri aciyordu. Yila en yakini secmek
        /// remake ayrimini da korur (Resident Evil 2: 1998 kaydi 1998'e, 2019 kaydi 2019'a gider).
        /// </summary>
        private static Game? PickClosestByYear(List<Game> candidates, int? year)
        {
            if (candidates.Count == 0) return null;

            int? YearOf(string? released) => released != null && released.Length >= 4
                && int.TryParse(released[..4], out var cy) ? cy : null;

            return candidates
                .OrderBy(c => year != null && YearOf(c.Released) != null
                    ? Math.Abs(YearOf(c.Released)!.Value - year.Value)
                    : 100)
                .ThenByDescending(c => c.RawgId > 0 ? 1 : 0)
                .ThenByDescending(c => c.RawgAdded ?? 0)
                .First();
        }

        private async Task<Game?> FindByNameAndYearAsync(string name, string? released, CancellationToken ct)
        {
            var candidates = await _context.Games
                .Where(g => EF.Functions.ILike(g.Name, GameTitleMatcher.BuildLikePattern(name)))
                .Take(10)
                .ToListAsync(ct);

            if (candidates.Count == 0) return null;

            var normalized = NormalizeName(name);
            var year = released != null && released.Length >= 4 && int.TryParse(released[..4], out var y) ? y : (int?)null;

            // Tarihi olmayan kayit (ornek: RAWG'dan tarihsiz gelmis "Marvel's Wolverine") IGDB'nin
            // tarihiyle tamamlanmali; yil esitligi ARANMAZ, bkz. PickClosestByYear.
            var matches = candidates.Where(c => NormalizeName(c.Name) == normalized).ToList();
            return PickClosestByYear(matches, year);
        }

        /// <summary>
        /// Kart/hero arka plani icin GENIS gorsel. IGDB'nin kapagi dikeydir (264x374); onu
        /// "t_screenshot_big" ile istemek 16:9 alanlarda kirpik ve bos gorunmesine yol aciyordu.
        /// Oyunun ekran goruntusu varsa o kullanilir, yoksa kapaga dusulur.
        /// </summary>
        private static string? BackgroundUrl(IgdbGameDto dto)
        {
            var shot = dto.Screenshots?.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s.ImageId))?.ImageId;
            if (shot != null) return CoverUrl(shot, "t_screenshot_big");
            return dto.Cover?.ImageId != null ? CoverUrl(dto.Cover.ImageId, "t_cover_big") : null;
        }

        private static string CoverUrl(string imageId, string size) =>
            $"https://images.igdb.com/igdb/image/upload/{size}/{imageId}.jpg";

        private static string SerializeGenres(List<IgdbNamedDto> genres) =>
            System.Text.Json.JsonSerializer.Serialize(
                genres.Where(g => g.Name != null)
                    .Select(g => new { Name = g.Name!, Slug = g.Slug ?? SlugifyName(g.Name!) })
                    .ToList());

        /// <summary>
        /// IGDB platform slug'i -> katalog slug'i. IGDB "win", "ps5", "series-x" derken bizim
        /// ikonlar ve filtreler "pc", "playstation5", "xbox-series-x" bekliyor; esleme olmadan
        /// oyun kartlarinda platformlarin cogu gorunmuyordu (olculdu: yalnizca Xbox cikiyordu).
        /// </summary>
        private static readonly Dictionary<string, (string Name, string Slug)> PlatformMap = new(StringComparer.OrdinalIgnoreCase)
        {
            ["win"] = ("PC", "pc"),
            ["pc"] = ("PC", "pc"),
            ["linux"] = ("Linux", "linux"),
            ["mac"] = ("macOS", "macos"),
            ["ps5"] = ("PlayStation 5", "playstation5"),
            ["ps4"] = ("PlayStation 4", "playstation4"),
            ["ps4--1"] = ("PlayStation 4", "playstation4"),
            ["ps3"] = ("PlayStation 3", "playstation3"),
            ["psvita"] = ("PS Vita", "ps-vita"),
            ["series-x"] = ("Xbox Series X", "xbox-series-x"),
            ["series-x-s"] = ("Xbox Series X", "xbox-series-x"),
            ["xboxone"] = ("Xbox One", "xbox-one"),
            ["xbox360"] = ("Xbox 360", "xbox360"),
            ["switch"] = ("Nintendo Switch", "nintendo-switch"),
            // IGDB iki yazimi da kullaniyor; tireli varyant haritalanmadigi icin katalogda
            // ham "switch-2" slug'i kaliyordu ve platform ikonu hic gorunmuyordu.
            ["switch2"] = ("Nintendo Switch 2", "nintendo-switch"),
            ["switch-2"] = ("Nintendo Switch 2", "nintendo-switch"),
            ["ios"] = ("iOS", "ios"),
            ["android"] = ("Android", "android"),
        };

        /// <summary>
        /// Iki platform JSON listesini Slug'a gore tekillestirerek birlestirir. Kaynaklarin
        /// hicbiri tek basina tam listeye sahip degil (Steam yalnizca PC, IGDB kaydi bazen tek
        /// surumun platformu); birlestirmek tek dogru davranis.
        /// </summary>
        private static string MergePlatformJson(string? existingJson, string incomingJson)
        {
            if (string.IsNullOrEmpty(existingJson)) return incomingJson;

            try
            {
                var current = System.Text.Json.JsonSerializer.Deserialize<List<PlatformEntry>>(existingJson) ?? new();
                var incoming = System.Text.Json.JsonSerializer.Deserialize<List<PlatformEntry>>(incomingJson) ?? new();

                var merged = current.Concat(incoming)
                    .Where(p => !string.IsNullOrWhiteSpace(p.Slug))
                    .GroupBy(p => p.Slug!, StringComparer.OrdinalIgnoreCase)
                    .Select(g => g.First())
                    .ToList();

                return merged.Count == 0 ? existingJson : System.Text.Json.JsonSerializer.Serialize(merged);
            }
            catch
            {
                return existingJson;
            }
        }

        private sealed class PlatformEntry
        {
            public string? Name { get; set; }
            public string? Slug { get; set; }
        }

        private static string SerializePlatforms(List<IgdbPlatformDto> platforms) =>
            System.Text.Json.JsonSerializer.Serialize(
                platforms.Where(p => p.Name != null)
                    .Select(p => PlatformMap.TryGetValue(p.Slug ?? string.Empty, out var mapped)
                        ? new { Name = mapped.Name, Slug = mapped.Slug }
                        : new { Name = p.Abbreviation ?? p.Name!, Slug = p.Slug ?? SlugifyName(p.Name!) })
                    .GroupBy(p => p.Slug)
                    .Select(g => g.First())
                    .ToList());

        /// <summary>Ortak baslik katlamasi (parantez/TM/surum eki temizler). Bkz. GameTitleMatcher.</summary>
        private static string NormalizeName(string name) => GameTitleMatcher.Normalize(name);

        private static string SlugifyName(string value)
        {
            var sb = new StringBuilder(value.Length);
            var lastWasDash = true;
            foreach (var ch in value.ToLowerInvariant())
            {
                if (char.IsLetterOrDigit(ch) && ch < 128)
                {
                    sb.Append(ch);
                    lastWasDash = false;
                }
                else if (!lastWasDash)
                {
                    sb.Append('-');
                    lastWasDash = true;
                }
            }
            var slug = sb.ToString().Trim('-');
            return string.IsNullOrEmpty(slug) ? "game" : slug;
        }
    }
}
