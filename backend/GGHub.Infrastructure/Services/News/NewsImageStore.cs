using Amazon.S3;
using Amazon.S3.Model;
using GGHub.Application.Interfaces;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Processing;

namespace GGHub.Infrastructure.Services.News
{
    /// <summary>
    /// Haber gorseli: once katalogdaki oyunun gorseli, yoksa Gemini ile uretilen temsili gorsel.
    ///
    /// R2 istemcisi TEMBEL kurulur: "R2" ayari yoksa Worker yine acilir (13 katalog isi etkilenmez),
    /// yalniz gorsel uretimi kapali kalir. Uretilen gorsel 1280 px WebP olarak yazilir ve sitede
    /// /_next/image'dan GECMEDEN dogrudan sunulur (web sunucusunun RAM'ini sharp tuketiyor).
    /// </summary>
    public sealed class NewsImageStore : IDisposable
    {
        public const string ImageModel = "gemini-3.1-flash-lite-image";
        private const int MaxWidth = 1280;
        private const int WebpQuality = 82;
        private const string KeyPrefix = "news";

        // PhotoService ile ayni: anahtar GUID icerdigi icin icerik degismez, bir yil immutable.
        private const string AssetCacheControl = "public, max-age=31536000, immutable";

        private readonly IConfiguration _config;
        private readonly ILogger<NewsImageStore> _logger;
        private readonly Lazy<AmazonS3Client?> _s3;

        public NewsImageStore(IConfiguration config, ILogger<NewsImageStore> logger)
        {
            _config = config;
            _logger = logger;
            _s3 = new Lazy<AmazonS3Client?>(CreateClient);
        }

        public bool CanUpload => _s3.Value != null && !string.IsNullOrEmpty(Bucket) && !string.IsNullOrEmpty(PublicUrl);

        private string? Bucket => _config["R2:BucketName"];
        private string? PublicUrl => _config["R2:PublicUrl"]?.TrimEnd('/');

        private AmazonS3Client? CreateClient()
        {
            var account = _config["R2:AccountId"];
            var key = _config["R2:AccessKeyId"];
            var secret = _config["R2:SecretAccessKey"];
            if (string.IsNullOrWhiteSpace(account) || string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(secret))
            {
                _logger.LogWarning("[News] R2 ayari yok: gorsel uretimi kapali (katalog gorselleri calisir).");
                return null;
            }

            return new AmazonS3Client(key, secret, new AmazonS3Config
            {
                ServiceURL = $"https://{account}.r2.cloudflarestorage.com",
                ForcePathStyle = true,
                AuthenticationRegion = "auto"
            });
        }

        public sealed record CatalogMatch(int GameId, string Name, string ImageUrl);

        /// <summary>
        /// Haberin oyununu katalogda bulur. Kaynaklarda iki addan biri gecmiyorsa aranmaz: model
        /// uydurdugu bir adla yanlis oyuna baglamasin. Sira:
        ///   1) Tam ad: resmi ad, sonra kaynaklardaki bicim (yazim farklari sayilmaz).
        ///   2) Katalogda yoksa canli katalogdan (IGDB) TAM adla getir ve ekle.
        ///   3) Kisaltma ya da yakin ad ("GTA 6" -> Grand Theft Auto VI), siki kurallarla.
        /// Ikinci adim ucuncuden ONCE: 3 Aralik 2026'da Marvel's Iron Man katalogda yoktu, ucuncu adim
        /// haberi adinda ayni kelimeler gecen 2020 cikisli Marvel's Iron Man VR'a bagladi.
        /// </summary>
        public async Task<CatalogMatch?> FindCatalogGameAsync(GGHubDbContext db, string? officialName, string? nameInSources,
            IReadOnlyList<string> titles, IReadOnlyList<string> bodies, CancellationToken ct,
            IIgdbCatalogService? liveCatalog = null)
        {
            var grounded = (!string.IsNullOrWhiteSpace(nameInSources) && NewsText.NameAppearsIn(nameInSources, titles, bodies))
                || (!string.IsNullOrWhiteSpace(officialName) && NewsText.NameAppearsIn(officialName, titles, bodies));
            if (!grounded) return null;

            return await ResolveGameAsync(db, new[] { officialName, nameInSources }, ct, liveCatalog);
        }

        /// <summary>
        /// Adin kaynakta gectigi zaten dogrulanmissa: uc adimli eslesme (bkz. FindCatalogGameAsync).
        /// Ilk ad ASIL addir (resmi ad): tam ad ve canli katalog once onunla denenir. Sonraki adlar
        /// (kaynaktaki kisa bicim) yalniz asil adla celismeyen bir oyun bulursa kabul edilir; yoksa
        /// "Marvel's Iron Man" haberi, kaynakta "Iron Man" diye gectigi icin 2008 cikisli "Iron Man"a
        /// baglanirdi.
        /// </summary>
        public async Task<CatalogMatch?> ResolveGameAsync(GGHubDbContext db, IEnumerable<string?> gameNames, CancellationToken ct,
            IIgdbCatalogService? liveCatalog = null)
        {
            var names = gameNames
                .Where(n => !string.IsNullOrWhiteSpace(n) && n!.Length <= 120)
                .Select(n => n!.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (names.Count == 0) return null;

            var primary = names[0];
            var primaryTokens = GameSearch.Parse(primary).Tokens;
            bool AgreesWithPrimary(CatalogMatch match) =>
                // Celiski aranir, uzunluk degil: asil ad "Black Ops 7", bulunan "Call of Duty: Black Ops 7" olabilir.
                primaryTokens.Count == 0
                || IsSameGame(GameSearchKeys.Build(match.Name) ?? string.Empty, primaryTokens, limitExtraWords: false);

            var exact = await FindByExactNameAsync(db, primary, ct);
            if (exact != null) return exact;

            if (liveCatalog != null)
            {
                try
                {
                    var (game, added) = await liveCatalog.IngestExactNameAsync(primary, ct);
                    if (game?.BackgroundImage is { Length: > 0 } image)
                    {
                        if (added) _logger.LogInformation("[News] Katalogda olmayan oyun haberden eklendi: {Name} (#{Id}).", game.Name, game.Id);
                        return new CatalogMatch(game.Id, game.Name, image);
                    }
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // Canli katalog erisilemezse haber oyunsuz yazilir; yanlis oyuna baglanmaz.
                    _logger.LogWarning(ex, "[News] Canli katalog sorgusu basarisiz: {Name}", primary);
                }
            }

            foreach (var name in names.Skip(1))
            {
                var match = await FindByExactNameAsync(db, name, ct);
                if (match != null && AgreesWithPrimary(match)) return match;
            }

            foreach (var name in names)
            {
                var match = await FindCloseAsync(db, name, ct);
                if (match != null && AgreesWithPrimary(match)) return match;
            }
            return null;
        }

        /// <summary>
        /// Ad tam olarak esit: once ILIKE (trigram indeksi), sonra arama kelimeleri uzerinden
        /// ("Marvel's Iron-Man" == "Marvel's Iron Man"). Ayni adli birden fazla kayitta gundemdeki
        /// ve en cok eklenen secilir.
        /// </summary>
        private static async Task<CatalogMatch?> FindByExactNameAsync(GGHubDbContext db, string gameName, CancellationToken ct)
        {
            var escaped = gameName.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
            var withImage = db.Games.AsNoTracking().Where(g => g.BackgroundImage != null && g.BackgroundImage != "");

            var exact = await withImage
                .Where(g => EF.Functions.ILike(g.Name, escaped, "\\"))
                .OrderByDescending(g => g.HypeScore)
                .ThenByDescending(g => g.RawgAdded ?? 0)
                .Select(g => new { g.Id, g.Name, g.BackgroundImage })
                .FirstOrDefaultAsync(ct);
            if (exact != null) return new CatalogMatch(exact.Id, exact.Name, exact.BackgroundImage!);

            var normalized = GameSearchKeys.NormalizeName(gameName);
            if (normalized.Length == 0) return null;
            var prefix = $"{GameSearchKeys.VersionPrefix} {normalized} |";

            var sameWords = await withImage
                .Where(g => g.SearchText != null && g.SearchText.StartsWith(prefix))
                .OrderByDescending(g => g.HypeScore)
                .ThenByDescending(g => g.RawgAdded ?? 0)
                .Select(g => new { g.Id, g.Name, g.BackgroundImage })
                .FirstOrDefaultAsync(ct);
            return sameWords is null ? null : new CatalogMatch(sameWords.Id, sameWords.Name, sameWords.BackgroundImage!);
        }

        /// <summary>
        /// Sitenin ortak oyun aramasi (GameSearch): "GTA 6" -> Grand Theft Auto VI, "Baldur's Gate 3" ->
        /// Baldur's Gate III, "The Witcher 3" -> The Witcher 3: Wild Hunt. Yanlis oyuna baglanmasin diye:
        ///   - sorgunun HER kelimesi adda ya da uretilmis anahtarlarda tam olarak bulunmali,
        ///   - adda en fazla 2 fazla kelime olabilir (kisaltma/takma adla eslesme haric),
        ///   - fazla kelime baska bir oyunu gosteriyorsa eslesme yok: devam numarasi ("Hades" -> "Hades II"
        ///     degil) ya da surum isareti ("Marvel's Iron Man" -> "Marvel's Iron Man VR" degil).
        /// Esitlikte bilinen oyun kazanir (GameSearch.Score populerligi de tartar).
        /// </summary>
        private static async Task<CatalogMatch?> FindCloseAsync(GGHubDbContext db, string gameName, CancellationToken ct)
        {
            var parsed = GameSearch.Parse(gameName);
            if (parsed.IsEmpty) return null;

            var withImage = db.Games.AsNoTracking().Where(g => g.BackgroundImage != null && g.BackgroundImage != "");
            var candidates = await GameSearch.Project(GameSearch.WhereMatches(withImage, parsed.Tokens)
                    .OrderByDescending(g => g.HypeScore)
                    .ThenByDescending(g => g.RawgAdded ?? 0))
                .Take(40)
                .ToListAsync(ct);

            var best = candidates
                .Where(c => IsSameGame(c.SearchText ?? GameSearchKeys.Build(c.Name) ?? string.Empty, parsed.Tokens))
                .Select(c => (Candidate: c, Score: GameSearch.Score(c, parsed)))
                .OrderByDescending(x => x.Score)
                .Select(x => x.Candidate)
                .FirstOrDefault();

            return best is null ? null : new CatalogMatch(best.Id, best.Name, best.BackgroundImage!);
        }

        /// <summary>Adin fazla kelimesi bunlardan biriyse ayni oyunun baska bir surumudur, haberin oyunu degil.</summary>
        private static readonly HashSet<string> VariantMarkers = new(StringComparer.Ordinal)
        {
            "vr", "remastered", "remaster", "remake", "hd", "redux", "definitive", "edition", "demo", "beta",
            "collection", "trilogy", "bundle", "online", "mobile", "dlc", "expansion", "pack", "soundtrack",
            "prologue", "goty", "deluxe", "ultimate", "complete", "anniversary", "enhanced", "directors",
            "classic", "reloaded", "reboot",
        };

        /// <summary>Arama metni (GameSearchKeys kayit bicimi) sorgudaki oyunla ayni oyun mu. Bkz. FindCloseAsync.</summary>
        public static bool IsSameGame(string searchText, IReadOnlyList<string> tokens, bool limitExtraWords = true)
        {
            var parts = searchText.Split('|');
            var nameWords = parts.Length > 1
                ? parts[1].Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal)
                : new HashSet<string>(StringComparer.Ordinal);
            var otherWords = parts.Skip(2).SelectMany(p => p.Split(' ', StringSplitOptions.RemoveEmptyEntries))
                .ToHashSet(StringComparer.Ordinal);

            if (!tokens.All(t => nameWords.Contains(t) || otherWords.Contains(t))) return false;

            var viaShortForm = tokens.Any(t => !nameWords.Contains(t));
            if (limitExtraWords && !viaShortForm && nameWords.Count > tokens.Count + 2) return false;

            foreach (var word in nameWords)
            {
                if (tokens.Contains(word)) continue;
                if (VariantMarkers.Contains(word)) return false;
                // Devam numarasi: sorguda rakam/Roma karsiligi yoksa baska oyundur.
                if (GameSearchKeys.TryNumeral(word, out var value)
                    && !tokens.Any(t => GameSearchKeys.TryNumeral(t, out var asked) && asked == value))
                {
                    return false;
                }
            }

            return true;
        }

        /// <summary>
        /// Mevcut bir haber-oyun bagi yeni kurallara gore supheli mi? Supheliyse haberde gecen adi
        /// (yeniden aramak icin) doner, degilse null. Supheli sayilma kosulu dar tutuldu:
        ///   - oyunun tam adi haberde gecmiyor (rakam ve Roma rakami ayni sayilir),
        ///   - oyunun kisaltmasi ya da takma adi da gecmiyor ("GTA 6" ile baglanan Grand Theft Auto VI kalir),
        ///   - adin en az yarisini kaplayan kesintisiz bir parcasi haberde geciyor ("marvels iron man"),
        ///   - ve o parca bugunku kuralla bu oyuna baglanmazdi (eksik kelime "VR", "II" gibi ayirt edici).
        /// Emin olunamayan her durumda null: yanlis duzeltme, duzeltilmemis hatadan kotudur.
        /// </summary>
        public static string? SuspectLinkQuery(string linkedSearchText, IEnumerable<string?> texts)
        {
            var parts = linkedSearchText.Split('|');
            if (parts.Length < 2) return null;
            var nameWords = parts[1].Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (nameWords.Length < 2) return null;
            var shortForms = parts.Skip(2).SelectMany(p => p.Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToList();

            static string Canon(string word) => GameSearchKeys.TryNumeral(word, out var value) ? value.ToString() : word;

            var lines = texts
                .Select(t => GameSearchKeys.Tokenize(t))
                .Where(words => words.Count > 0)
                .Select(words => (Raw: words.ToHashSet(StringComparer.Ordinal), Phrase: " " + string.Join(' ', words.Select(Canon)) + " "))
                .ToList();
            if (lines.Count == 0) return null;

            bool Appears(IEnumerable<string> words)
            {
                var phrase = " " + string.Join(' ', words.Select(Canon)) + " ";
                return lines.Any(l => l.Phrase.Contains(phrase, StringComparison.Ordinal));
            }

            if (Appears(nameWords)) return null;
            if (shortForms.Any(k => k.Length >= 2 && lines.Any(l => l.Raw.Contains(k)))) return null;

            for (var length = nameWords.Length - 1; length >= 1; length--)
            {
                if (length * 2 < nameWords.Length) break;
                if (length < 2 && nameWords.Length > 2) break;

                for (var start = 0; start + length <= nameWords.Length; start++)
                {
                    var run = nameWords.Skip(start).Take(length).ToList();
                    if (run.Sum(w => w.Length) < 4 || !Appears(run)) continue;
                    return IsSameGame(linkedSearchText, run) ? null : string.Join(' ', run);
                }
            }

            return null;
        }

        /// <summary>Gorsel uretir, WebP'ye cevirir, R2'ye yazar. Basarisizsa null.</summary>
        public async Task<string?> GenerateAsync(IGeminiService gemini, string imagePrompt, CancellationToken ct)
        {
            if (!CanUpload) return null;

            var prompt = $"""
                Editorial illustration for a video game news article, wide 16:9 composition.
                {imagePrompt}
                Style: modern digital painting, cinematic lighting, rich but not oversaturated colors, clean composition.
                Strictly no text, letters, numbers, logos, watermarks, user interface, real people or recognizable characters.
                """;

            var result = await gemini.GenerateImageAsync(GeminiSources.News, ImageModel, prompt, "16:9", ct);
            if (result is null || result.Bytes.Length == 0) return null;

            using var image = Image.Load(result.Bytes);
            if (image.Width > MaxWidth)
            {
                image.Mutate(x => x.Resize(new ResizeOptions { Size = new Size(MaxWidth, 0), Mode = ResizeMode.Max }));
            }

            using var ms = new MemoryStream();
            await image.SaveAsWebpAsync(ms, new WebpEncoder { Quality = WebpQuality }, ct);
            ms.Position = 0;

            var key = $"{KeyPrefix}/{DateTime.UtcNow:yyyy}/{Guid.NewGuid():N}.webp";
            var put = new PutObjectRequest
            {
                BucketName = Bucket,
                Key = key,
                InputStream = ms,
                ContentType = "image/webp",
                DisablePayloadSigning = true,
                DisableDefaultChecksumValidation = true
            };
            put.Headers.CacheControl = AssetCacheControl;
            await _s3.Value!.PutObjectAsync(put, ct);

            return $"{PublicUrl}/{key}";
        }

        /// <summary>Saklama budamasi: yalniz bizim yazdigimiz news/ anahtarlarini siler.</summary>
        public async Task DeleteAsync(string url, CancellationToken ct)
        {
            if (!CanUpload) return;
            var prefix = $"{PublicUrl}/{KeyPrefix}/";
            if (!url.StartsWith(prefix, StringComparison.Ordinal)) return;
            var key = url[(PublicUrl!.Length + 1)..];
            try
            {
                await _s3.Value!.DeleteObjectAsync(Bucket, key, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "[News] R2 gorseli silinemedi: {Key}", key);
            }
        }

        public void Dispose()
        {
            if (_s3.IsValueCreated) _s3.Value?.Dispose();
        }
    }
}
