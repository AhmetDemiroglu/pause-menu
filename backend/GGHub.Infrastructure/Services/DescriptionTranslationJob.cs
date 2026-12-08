using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Aciklamalari Turkce'ye cevirir (Gemini).
    ///
    /// GameDetailBackfillJob'dan BILEREK ayri: farkli kaynak, farkli hiz limiti, farkli tavan.
    /// RAWG'nin hizini Gemini'nin butcesine baglamak yanlis eslesme olurdu; ayrica Gemini aylik
    /// tavani dolunca RAWG backfill'inin UCRETSIZ olarak devam etmesi gerekiyor.
    ///
    /// Kuyruk bedava turetiliyor, ayri bir marker kolonu gerekmiyor: aciklamasi olup cevirisi
    /// olmayan oyunlar. RawgAdded DESC: butce biterse en populer oyunlar cevrilmis olur.
    /// </summary>
    public class DescriptionTranslationJob : BackgroundService
    {
        /// <summary>
        /// Ceviri uretilemeyen kayitlar. Kuyruk "DescriptionTr bos olanlar" diye turetildigi icin
        /// basarisiz kayit kuyrukta KALIYOR ve RawgAdded DESC siralamasi onu her batch'in basina
        /// koyuyordu: ayni oyunlar tur tur tekrar denenip hem cagri yakiyor hem batch'i dolduruyordu
        /// (olculdu: her turda "Control Ultimate Edition" + "Get Even"). Sayilari arttikca batch
        /// tumuyle bunlarla dolar ve ceviri fiilen durur. Bellekte tutuluyor: bot yeniden basladiginda
        /// temizlenir, yani gecici bir Gemini arizasi kalici kara listeye donusmez.
        /// </summary>
        private readonly HashSet<int> _untranslatable = new();
        private const int MaxUntranslatableTracked = 2000;

        /// <summary>
        /// Cevirisi uretilemeyen oyun bu sure dolmadan yeniden denenmez (Game.DescriptionTrFailedAt).
        /// Bellekteki liste yetmiyordu: kuyruk bosalinca temizleniyor, bot yeniden baslayinca siliniyordu;
        /// ayni ~11 oyun 10 dakikada bir denenip her seferinde cikti sinirina kadar token yakiyordu
        /// (olculdu, 8 Ara 2026: gunluk 80 bin cikti token'inin ~61 bini). Sure kalici degil: gecici bir
        /// Gemini arizasi oyunu sonsuza dek kara listeye almaz.
        /// </summary>
        public static readonly TimeSpan RetryFailedAfter = TimeSpan.FromDays(7);

        public static bool IsFailureFresh(DateTime? failedAt, DateTime utcNow)
            => failedAt is DateTime at && utcNow - at < RetryFailedAfter;

        private readonly IServiceProvider _serviceProvider;
        private readonly ILogger<DescriptionTranslationJob> _logger;
        private readonly DescriptionTranslationSettings _settings;

        public DescriptionTranslationJob(
            IServiceProvider serviceProvider,
            ILogger<DescriptionTranslationJob> logger,
            IOptions<DescriptionTranslationSettings> settings)
        {
            _serviceProvider = serviceProvider;
            _logger = logger;
            _settings = settings.Value;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            if (!_settings.Enabled)
            {
                _logger.LogInformation("[Translation] Job kapali.");
                return;
            }

            _logger.LogInformation("[Translation] Basladi. BatchSize={Batch}, Delay={Delay}ms",
                _settings.BatchSize, _settings.DelayBetweenRequestsMs);

            while (!stoppingToken.IsCancellationRequested)
            {
                var sleep = TimeSpan.FromMinutes(_settings.RunIntervalMinutes);

                try
                {
                    if (!await RunOnceAsync(stoppingToken))
                    {
                        // NOT: asagidaki "UTC gun basina kadar uyu" davranisi yalnizca GUNLUK kota
                        // icin dogruydu. Bakiye bittiginde de ayni sekilde uyunuyordu ve bot, kredi
                        // yuklendikten sonra bile bir sonraki gun basina kadar hicbir sey yapmiyordu
                        // (olculdu: 3-6 Eylul 2026, dort gun boyunca gunde tek istek). Artik en fazla
                        // bir saat uyunuyor: gunluk kota senaryosunda bu saatte bir bosa istek demek
                        // (onemsiz), bakiye senaryosunda ise kredi yuklenince bot bir saat icinde
                        // kendi kendine toparliyor.
                        const int maxSleepHours = 1;

                        var untilMidnight = NextUtcMidnight() - DateTime.UtcNow + TimeSpan.FromMinutes(2);
                        sleep = untilMidnight < TimeSpan.FromHours(maxSleepHours)
                            ? untilMidnight
                            : TimeSpan.FromHours(maxSleepHours);
                        _logger.LogInformation("[Translation] {Hours:F1} saat sonra tekrar denenecek.",
                            sleep.TotalHours);
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "[Translation] Beklenmeyen hata.");
                }

                try
                {
                    await Task.Delay(sleep, stoppingToken);
                }
                catch (OperationCanceledException)
                {
                    break;
                }
            }
        }

        private static DateTime NextUtcMidnight() => DateTime.UtcNow.Date.AddDays(1);

        /// <returns><c>false</c> ise butce veya gunluk kota dolmus demektir; yarina birak.</returns>
        private async Task<bool> RunOnceAsync(CancellationToken stoppingToken)
        {
            var translated = 0;
            var consecutiveErrors = 0;

            while (!stoppingToken.IsCancellationRequested)
            {
                using var scope = _serviceProvider.CreateScope();
                var context = scope.ServiceProvider.GetRequiredService<GGHubDbContext>();
                var gemini = scope.ServiceProvider.GetRequiredService<IGeminiService>();
                var budget = scope.ServiceProvider.GetRequiredService<IGeminiBudgetService>();

                var status = await budget.GetStatusAsync(GeminiSources.Translation, stoppingToken);

                if (status.IsExhausted)
                {
                    _logger.LogWarning(
                        "[Translation] {Period} ceviri butcesi doldu: {Spent:F2}/{Limit:F0} TL, {Calls} cagri. Ay basinda kendiliginden acilacak.",
                        status.PeriodKey, status.SpentTry, status.LimitTry, status.CallCount);
                    return false;
                }

                // Gunluk pay (28 Eyl 2026): aylik ceviri tavani ayin kalan gunlerine bolunur ve job
                // bugunun payini doldurunca durur. Amac cevirinin ayin ilk haftasinda butceyi bitirip
                // sitedeki "Turkceye cevir" butonunu ay sonuna kadar kapatmamasi; buton kalan payi
                // kullanmaya devam eder.
                if (status.IsDailyShareReached)
                {
                    _logger.LogInformation(
                        "[Translation] Gunluk pay doldu ({Today:F2}/{Share:F2} TL). Yarin devam edilecek.",
                        status.SpentTodayUsd * status.UsdToTryRate, status.DailyShareUsd * status.UsdToTryRate);
                    return false;
                }

                // "?? 0" SART: Postgres'te ORDER BY x DESC NULL'lari BASA koyuyor (NULLS FIRST).
                // Bu olmadan butce, RawgAdded'i NULL olan degersiz oyunlarda yanardi.
                var skipIds = _untranslatable.ToList();
                var retryBefore = DateTime.UtcNow - RetryFailedAfter;
                var batch = await context.Games
                    .Where(g => g.Description != null
                                && g.Description != ""
                                && (g.DescriptionTr == null || g.DescriptionTr == g.Description)
                                && (g.DescriptionTrFailedAt == null || g.DescriptionTrFailedAt < retryBefore)
                                && !skipIds.Contains(g.Id))
                    .OrderByDescending(g => g.RawgAdded ?? 0)
                    .Take(_settings.BatchSize)
                    .Select(g => new { g.Id, g.Name })
                    .ToListAsync(stoppingToken);

                if (batch.Count == 0)
                {
                    _logger.LogInformation(
                        "[Translation] Kuyruk bos ({Skipped} cevrilemeyen atlandi). Bu ay: {Spent:F2}/{Limit:F0} TL, {Calls} cagri.",
                        _untranslatable.Count, status.SpentTry, status.LimitTry, status.CallCount);

                    // Kuyruk bittiginde atlananlar tekrar denensin: bir sonraki tur saatler sonra
                    // kosacagi icin bu, tikanma degil normal yeniden deneme.
                    _untranslatable.Clear();
                    return true;
                }

                foreach (var item in batch)
                {
                    if (stoppingToken.IsCancellationRequested)
                    {
                        return true;
                    }

                    var game = await context.Games.FirstOrDefaultAsync(g => g.Id == item.Id, stoppingToken);
                    if (game?.Description is not { Length: > 0 } description)
                    {
                        continue;
                    }

                    string? result;
                    try
                    {
                        result = await gemini.TranslateHtmlDescriptionAsync(description, stoppingToken);
                    }
                    catch (GeminiBudgetExceededException ex)
                    {
                        _logger.LogWarning("[Translation] Butce cagri sirasinda doldu: {Msg}", ex.Message);
                        return false;
                    }
                    catch (GeminiQuotaExceededException ex)
                    {
                        // Google reddetti (429). Yeniden denemek kotayi daha da yakar: reddedilen
                        // istek de gunluk sayaca giriyor. Gunu kapat.
                        _logger.LogWarning("[Translation] Gemini kotasi doldu: {Msg}", ex.Message);
                        return false;
                    }
                    catch (Exception ex)
                    {
                        consecutiveErrors++;
                        _logger.LogWarning(ex, "[Translation] Hata '{Name}'", item.Name);
                        if (_untranslatable.Count < MaxUntranslatableTracked)
                        {
                            _untranslatable.Add(item.Id);
                        }

                        if (consecutiveErrors >= _settings.MaxConsecutiveErrors)
                        {
                            _logger.LogWarning("[Translation] {Count} ardisik hata, tur sonlandiriliyor.", consecutiveErrors);
                            return true;
                        }

                        await Task.Delay(_settings.DelayBetweenRequestsMs, stoppingToken);
                        continue;
                    }

                    // null = ceviri uretilemedi. Ingilizce metni "Turkce ceviri" diye YAZMA;
                    // DescriptionTr == Description olan kayit zaten kuyrukta kalir ve tekrar denenir.
                    if (string.IsNullOrWhiteSpace(result) ||
                        string.Equals(result, description, StringComparison.OrdinalIgnoreCase))
                    {
                        _logger.LogInformation(
                            "[Translation] Ceviri uretilemedi, {Days} gun sonra yeniden denenecek: '{Name}'",
                            RetryFailedAfter.TotalDays, item.Name);
                        if (_untranslatable.Count < MaxUntranslatableTracked)
                        {
                            _untranslatable.Add(item.Id);
                        }

                        // Kalici isaret: bellekteki liste kuyruk bosalinca ve yeniden baslatmada siliniyor.
                        game.DescriptionTrFailedAt = DateTime.UtcNow;
                        context.Entry(game).Property(x => x.DescriptionTrFailedAt).IsModified = true;
                        await context.SaveChangesAsync(stoppingToken);
                        consecutiveErrors++;

                        if (consecutiveErrors >= _settings.MaxConsecutiveErrors)
                        {
                            return true;
                        }

                        await Task.Delay(_settings.DelayBetweenRequestsMs, stoppingToken);
                        continue;
                    }

                    consecutiveErrors = 0;
                    game.DescriptionTr = result;
                    game.DescriptionTrFailedAt = null;
                    context.Entry(game).Property(x => x.DescriptionTr).IsModified = true;
                    context.Entry(game).Property(x => x.DescriptionTrFailedAt).IsModified = true;
                    await context.SaveChangesAsync(stoppingToken);
                    translated++;

                    await Task.Delay(_settings.DelayBetweenRequestsMs, stoppingToken);
                }

                _logger.LogInformation("[Translation] {Count} oyun cevrildi bu turda.", translated);
            }

            return true;
        }
    }
}
