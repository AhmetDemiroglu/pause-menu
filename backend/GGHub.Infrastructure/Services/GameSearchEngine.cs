using GGHub.Core.Entities;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Oyun aramasinin TEK yurutucusu. Ust cubuk, @etiket onerileri, kesfet aramasi ve
    /// "listeye ekle" aramasi (GetGamesAsync) buradan gecer; ayni sorgu her yerde ayni oyunlari
    /// ayni sirayla dondurur.
    ///
    /// Neden var (3 Aralik 2026): kesfet aramasi adin ICINDE ham harf dizisi ariyordu. "marvels"
    /// yazan "Marvel's ..." oyunlarini bulamiyor, telefon klavyesinin egik kesme isaretiyle
    /// ("Marvel’s") yazan yalniz adi oyle kayitli tek oyunu goruyordu. Ust cubuk ise ayni
    /// sorguda hepsini buluyordu. Kademeler ust cubuktaydi; buraya tasindi.
    ///
    /// Kademeler (bir onceki yeterli sonuc vermezse sonraki calisir):
    ///   1) Kelime basi: sorgunun HER kelimesi adda, kisaltmada ya da rakam karsiliginda bir
    ///      kelimenin basi. Sira ve aradaki kelimeler onemsiz: "marvels man" -> Marvel's Iron Man.
    ///   2) Adin icinde harf dizisi: "craft" -> Minecraft.
    ///   3) Bir kelime tutmasa da olur: "marvls spider man", "marvels ironman".
    ///   4) Yazim hatasi (pg_trgm): "witcer" -> Witcher.
    /// Ust kademe her zaman alttakinin onundedir; kademe icinde GameSearch.Score siralar.
    /// </summary>
    public static class GameSearchEngine
    {
        /// <summary>Siralanan aday havuzu. Tum uclar ayni havuzu kullanir ki ilk sonuclar ayni olsun.</summary>
        public const int PoolSize = 200;

        private const int RelaxedPerCombination = 20;

        // Gevsek kademe en fazla bu kadar kelimelik sorguda calisir (kelime basina bir sorgu atar).
        private const int RelaxedMaxTokens = 5;

        public sealed class Result
        {
            public List<GameSearch.Candidate> Items { get; init; } = new();

            /// <summary>Kelime basi kademesinin buldugu oyun sayisi (canli katalog karari bununla verilir).</summary>
            public int StrictCount { get; init; }

            /// <summary>Adi tam olarak sorguya esit bir oyun var mi.</summary>
            public bool HasExactName { get; init; }
        }

        public enum LiveCatalogNeed
        {
            None,
            /// <summary>Katalogda neredeyse hic sonuc yok: Steam + IGDB'de ara.</summary>
            Broad,
            /// <summary>Serinin baska oyunlari var ama tam bu adla oyun yok: yalniz IGDB'de tam adi ara.</summary>
            ExactNameOnly,
        }

        /// <summary>
        /// Eksik oyun icin disari cikilsin mi. Eski kural yalniz "3'ten az sonuc" idi; "marvels iron man"
        /// gibi serinin baska oyunu (Iron Man VR) bulunan aramalarda hic tetiklenmiyor, yeni duyurulan
        /// oyun kataloga giremiyordu. Ikinci kol bunu kapatir; cok sonuclu genel aramalarda calismaz.
        /// </summary>
        public static LiveCatalogNeed NeedsLiveCatalog(GameSearch.ParsedQuery parsed, Result result)
        {
            if (parsed.IsEmpty) return LiveCatalogNeed.None;
            if (result.StrictCount < 3) return LiveCatalogNeed.Broad;
            if (!result.HasExactName && parsed.Tokens.Count >= 2 && result.StrictCount <= 8)
                return LiveCatalogNeed.ExactNameOnly;
            return LiveCatalogNeed.None;
        }

        /// <param name="scope">Aramanin kosacagi oyun kumesi (gorsel sarti, tur/platform/tarih suzgecleri).</param>
        public static async Task<Result> RankAsync(GGHubDbContext db, IQueryable<Game> scope,
            GameSearch.ParsedQuery parsed, int limit = PoolSize, CancellationToken ct = default)
        {
            if (parsed.IsEmpty) return new Result();

            var exactPrefix = GameSearch.ExactNamePrefix(parsed);
            var candidates = await GameSearch.Project(
                    GameSearch.WhereMatches(scope, parsed.Tokens)
                        .OrderByDescending(g => g.SearchText != null && g.SearchText.StartsWith(exactPrefix))
                        .ThenByDescending(g => g.HypeScore)
                        .ThenByDescending(g => g.RawgAdded ?? 0)
                        .ThenBy(g => g.Id))
                .Take(PoolSize)
                .ToListAsync(ct);

            var strictCount = candidates.Count;
            var hasExactName = candidates.Any(c =>
                c.SearchText != null && c.SearchText.StartsWith(exactPrefix, StringComparison.Ordinal));

            if (candidates.Count < 3)
            {
                var usable = parsed.Tokens.Where(t => t.Length >= 2).ToList();
                if (usable.Count > 0)
                {
                    var seen = candidates.Select(c => c.Id).ToList();
                    var substringQuery = scope.Where(g => !seen.Contains(g.Id));
                    foreach (var token in usable)
                    {
                        var pattern = $"%{token}%";
                        substringQuery = substringQuery.Where(g => EF.Functions.ILike(g.Name, pattern));
                    }

                    candidates.AddRange(await GameSearch.Project(substringQuery
                            .OrderByDescending(g => g.HypeScore)
                            .ThenByDescending(g => g.RawgAdded ?? 0)
                            .ThenBy(g => g.Id))
                        .Take(20)
                        .ToListAsync(ct));
                }
            }

            var ranked = Sort(candidates, parsed);

            // Iki kelimelik sorguda yalniz hic sonuc yoksa: "elden ring" Elden Ring'i bulduysa altina
            // adinda "ring" gecen her oyunu dizmek gurultu olur. Uc+ kelimede "biri haric hepsi"
            // yeterince dar; az sonuc varken calisir.
            var relaxedWhen = parsed.Tokens.Count == 2 ? 1 : 3;
            if (ranked.Count < relaxedWhen && parsed.Tokens.Count is >= 2 and <= RelaxedMaxTokens)
            {
                var relaxed = await RelaxedCandidatesAsync(scope, parsed, ranked.Select(r => r.Id).ToList(), ct);
                // Kademe icinde once kac kelimenin tuttugu ("marvels ironman": Iron Man, Blade'in onunde).
                ranked.AddRange(Sort(relaxed, parsed)
                    .OrderByDescending(c => GameSearch.Coverage(c, parsed)));
            }

            // Adi tam tutan oyun bulunduysa benzer yazilisli oyunlarla doldurulmaz
            // ("elden ring" altina "Ring Fit Adventure" gelmesin).
            if (ranked.Count < 3 && !hasExactName && parsed.NormalizedQuery.Length >= 4)
            {
                ranked.AddRange(await FuzzyCandidatesAsync(db, scope, parsed, ranked.Select(r => r.Id).ToList(), ct));
            }

            return new Result
            {
                Items = ranked.Take(Math.Clamp(limit, 1, PoolSize)).ToList(),
                StrictCount = strictCount,
                HasExactName = hasExactName,
            };
        }

        private static List<GameSearch.Candidate> Sort(List<GameSearch.Candidate> candidates, GameSearch.ParsedQuery parsed) =>
            candidates
                .Select(c => (Candidate: c, Score: GameSearch.Score(c, parsed)))
                .OrderByDescending(x => x.Score)
                .ThenBy(x => x.Candidate.Name.Length)
                .ThenBy(x => x.Candidate.Id)
                .Select(x => x.Candidate)
                .ToList();

        /// <summary>
        /// Bir kelime tutmasa da eslesir (N kelimeden N-1'i). Her kelime sirayla disarida birakilir ve
        /// kalanlar kelime basi kademesiyle AYNI sorguyla aranir (trigram indeksini kullanan, canlida
        /// zaten kosan bicim; tek sorguda "kac kelime tuttu" saymak tum tabloyu taratiyordu).
        /// Kalan kelimelerden en az biri 3+ harf olmali: "a 3" gibi bir sorgu tek harfle katalogu getirmesin.
        /// </summary>
        private static async Task<List<GameSearch.Candidate>> RelaxedCandidatesAsync(IQueryable<Game> scope,
            GameSearch.ParsedQuery parsed, List<int> exclude, CancellationToken ct)
        {
            var found = new Dictionary<int, GameSearch.Candidate>();
            for (var skip = 0; skip < parsed.Tokens.Count; skip++)
            {
                var kept = parsed.Tokens.Where((_, index) => index != skip).ToList();
                if (!kept.Any(t => t.Length >= 3)) continue;

                var rows = await GameSearch.Project(GameSearch.WhereMatches(scope.Where(g => !exclude.Contains(g.Id)), kept)
                        .OrderByDescending(g => g.HypeScore)
                        .ThenByDescending(g => g.RawgAdded ?? 0)
                        .ThenBy(g => g.Id))
                    .Take(RelaxedPerCombination)
                    .ToListAsync(ct);
                foreach (var row in rows) found.TryAdd(row.Id, row);
            }
            return found.Values.ToList();
        }

        /// <summary>
        /// Yazim hatasi toleransi. pg_trgm eklentisi yoksa (ya da sorgu patlarsa) bos doner;
        /// arama asla bu yuzden dusmez.
        /// </summary>
        private static async Task<List<GameSearch.Candidate>> FuzzyCandidatesAsync(GGHubDbContext db, IQueryable<Game> scope,
            GameSearch.ParsedQuery parsed, List<int> exclude, CancellationToken ct)
        {
            try
            {
                var q = parsed.NormalizedQuery;
                // "<%" trigram indeksini kullanir (olculdu: 150 bin satirda <1 ms; indekssiz
                // word_similarity() >= x tam tarama 300 ms). Varsayilan esik 0.6 "witcer 3" ->
                // "witcher 3"u (0.58) kaciriyordu; esik yalniz bu islem icin (set_config local) 0.45.
                // Execution strategy: baglam retry ile kuruluysa dogrudan BeginTransaction atar.
                var strategy = db.Database.CreateExecutionStrategy();
                var ids = await strategy.ExecuteAsync(async () =>
                {
                    await using var tx = await db.Database.BeginTransactionAsync(ct);
                    await db.Database.ExecuteSqlRawAsync(
                        "SELECT set_config('pg_trgm.word_similarity_threshold', '0.45', true)", ct);
                    var found = await db.Database
                        .SqlQuery<int>($@"SELECT ""Id"" AS ""Value"" FROM ""Games""
                            WHERE ""SearchText"" IS NOT NULL AND {q} <% ""SearchText""
                            ORDER BY word_similarity({q}, ""SearchText"") DESC, ""HypeScore"" DESC
                            LIMIT 24")
                        .ToListAsync(ct);
                    await tx.CommitAsync(ct);
                    return found;
                });

                ids = ids.Where(id => !exclude.Contains(id)).ToList();
                if (ids.Count == 0) return new List<GameSearch.Candidate>();

                var rows = await GameSearch.Project(scope.Where(g => ids.Contains(g.Id))).ToListAsync(ct);
                // Esigi gecenler zaten benzer; aralarinda bilinen oyun one ("witcer 3" -> asil oyun,
                // "Remastered" / "REDkit" degil).
                return rows.OrderByDescending(GameSearch.Popularity).ThenBy(r => r.Id).Take(12).ToList();
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception)
            {
                return new List<GameSearch.Candidate>();
            }
        }
    }
}
