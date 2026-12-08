using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Gemini harcama defteri.
    ///
    /// Defter GUNLUK ve (kaynak, model) bazinda satir tutuyor: PeriodKey = "yyyy-MM-dd". Aylik harcama
    /// o ayin gunlerinin toplami. Anahtari satir kimliginin parcasi yapmak "sifirla" mantigini tamamen
    /// kaldiriyor: yeni gun = yeni satir, reset job'i ve yaris kosulu yok, gecmis gunler audit olarak kaliyor.
    ///
    /// Tavanlar kaynak basina ve TL cinsinden (AiSettings, admin paneli). Google USD ile fiyatliyor;
    /// cevrim AiSettings.UsdToTryRate ile. Ucretsiz modeller (Gemma) 0 USD yazilir ve tavana takilmaz,
    /// ama token'lari ve cagri sayilari yine sayilir (admin sayaci icin).
    /// </summary>
    public class GeminiBudgetService : IGeminiBudgetService
    {
        private readonly GGHubDbContext _context;
        private readonly GeminiSettings _settings;
        private readonly IAiSettingsProvider _aiSettings;
        private readonly ILogger<GeminiBudgetService> _logger;

        public GeminiBudgetService(
            GGHubDbContext context,
            IOptions<GeminiSettings> settings,
            IAiSettingsProvider aiSettings,
            ILogger<GeminiBudgetService> logger)
        {
            _context = context;
            _settings = settings.Value;
            _aiSettings = aiSettings;
            _logger = logger;
        }

        /// <summary>Bugunun anahtari, UTC. Google'in kotasi da UTC gunune gore sifirlanir.</summary>
        public static string TodayKey() => DateTime.UtcNow.ToString("yyyy-MM-dd");

        private static string CurrentMonthPrefix() => DateTime.UtcNow.ToString("yyyy-MM");

        public bool IsFreeModel(string model) => PriceOf(model).IsFree;

        /// <summary>
        /// Fiyati bilinmeyen model EN PAHALI bilinen fiyattan sayilir: yanlis yazilmis bir model
        /// adi tavani sessizce devre disi birakmasin.
        /// </summary>
        private GeminiModelPrice PriceOf(string model)
        {
            if (_settings.Models.TryGetValue(model, out var price))
            {
                return price;
            }

            var fallback = _settings.Models.Values
                .OrderByDescending(p => p.InputUsdPerMillion + p.OutputUsdPerMillion)
                .FirstOrDefault() ?? new GeminiModelPrice { InputUsdPerMillion = 1m, OutputUsdPerMillion = 5m };

            _logger.LogWarning("[Gemini] '{Model}' icin fiyat tanimli degil; en pahali bilinen fiyattan sayiliyor.", model);
            return fallback;
        }

        /// <summary>
        /// Bir cagrinin USD maliyeti. <paramref name="outputTokens"/> dusunmeyi icerir; dusunme payi
        /// modelin dusunme fiyati varsa ondan, yoksa cikti fiyatindan sayilir.
        /// </summary>
        public static decimal CostOf(GeminiModelPrice price, int inputTokens, int outputTokens, int thinkingTokens)
        {
            var thinking = Math.Clamp(thinkingTokens, 0, Math.Max(0, outputTokens));
            var thinkingPrice = price.ThinkingUsdPerMillion ?? price.OutputUsdPerMillion;
            return (Math.Max(0, inputTokens) / 1_000_000m) * price.InputUsdPerMillion
                 + ((Math.Max(0, outputTokens) - thinking) / 1_000_000m) * price.OutputUsdPerMillion
                 + (thinking / 1_000_000m) * thinkingPrice;
        }

        public async Task EnsureBudgetAvailableAsync(string source, string model, CancellationToken cancellationToken = default)
        {
            // Read the shared switch without the settings cache: API and Worker must see stops immediately.
            var settings = await _context.AiSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Id == 1, cancellationToken)
                ?? await _aiSettings.GetAsync(cancellationToken);
            var month = CurrentMonthPrefix();
            var today = TodayKey();
            var totals = await _context.GeminiUsages.AsNoTracking()
                .Where(u => u.PeriodKey.StartsWith(month))
                .Select(u => new { u.PeriodKey, u.SpentUsd }).ToListAsync(cancellationToken);
            var spent = totals.Sum(u => u.SpentUsd);
            var spentToday = totals.Where(u => u.PeriodKey == today).Sum(u => u.SpentUsd);
            TotalBudgetPolicy.EnsureAvailable(settings, spent, spentToday, month, today);

            // Every news image path, including one-off repairs, shares the daily cap and 80% brake.
            if (source == GeminiSources.News && model.EndsWith("-image", StringComparison.OrdinalIgnoreCase))
            {
                var calls = await _context.GeminiUsages.AsNoTracking()
                    .Where(u => u.Source == source && u.PeriodKey == today && u.Model.EndsWith("-image"))
                    .SumAsync(u => u.CallCount, cancellationToken);
                var news = await GetStatusAsync(source, cancellationToken);
                if (calls >= settings.NewsDailyGeneratedImageCap || news.SpentUsd >= news.LimitUsd * 0.8m)
                    throw new GeminiBudgetExceededException(source, today, news.SpentUsd, news.LimitUsd);
            }
            if (IsFreeModel(model)) return;

            var status = await GetStatusAsync(source, cancellationToken);
            if (status.IsExhausted)
            {
                throw new GeminiBudgetExceededException(source, status.PeriodKey, status.SpentUsd, status.LimitUsd);
            }

            // Bot kaynaginda gunluk fren: gunluk pay hesaplaniyor ama hic uygulanmiyordu. Birkac hesapla
            // botlara DM yagdiran biri ucretsiz modelin dakika tavanini doldurup ucretli yedege dusurur
            // ve ayin butcesini tek gunde bitirirdi (botlar ay sonuna kadar herkes icin susardi).
            // Gunluk payin 2 kati serbest; ceviri job'u toplu calistigi icin bu frene tabi degil.
            if (source == GeminiSources.AiAgent && status.SpentTodayUsd >= status.DailyShareUsd * 2)
            {
                throw new GeminiBudgetExceededException(source, status.PeriodKey, status.SpentUsd, status.LimitUsd);
            }
        }

        public async Task RecordUsageAsync(string source, string model, int inputTokens, int outputTokens, int thinkingTokens, CancellationToken cancellationToken = default)
        {
            if (inputTokens <= 0 && outputTokens <= 0)
            {
                return;
            }

            var cost = CostOf(PriceOf(model), inputTokens, outputTokens, thinkingTokens);

            var dayKey = TodayKey();
            var now = DateTime.UtcNow;

            // Tek ifadede atomik upsert. EF ile oku-degistir-yaz yapsaydik bot, ceviri job'u ve
            // /translate ucu ayni anda calisirken harcamalar birbirinin uzerine yazilir ve tavan sizardi.
            await _context.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "GeminiUsages" ("PeriodKey", "Source", "Model", "SpentUsd", "InputTokens", "OutputTokens", "CallCount", "LastUpdatedAt")
                VALUES ({dayKey}, {source}, {model}, {cost}, {(long)inputTokens}, {(long)outputTokens}, 1, {now})
                ON CONFLICT ("PeriodKey", "Source", "Model") DO UPDATE SET
                    "SpentUsd"     = "GeminiUsages"."SpentUsd"     + {cost},
                    "InputTokens"  = "GeminiUsages"."InputTokens"  + {(long)inputTokens},
                    "OutputTokens" = "GeminiUsages"."OutputTokens" + {(long)outputTokens},
                    "CallCount"    = "GeminiUsages"."CallCount"    + 1,
                    "LastUpdatedAt" = {now}
                """, cancellationToken);
        }

        /// <summary>
        /// 429 gibi, token yakmayan ama kotadan DUSEN cagrilari sayar. Google reddedilen istegi de
        /// kotaya yaziyor; saymazsak "daha cok hakkim var" sanip 429 uretmeye devam ederiz.
        /// </summary>
        public async Task RecordRejectedCallAsync(string source, string model, CancellationToken cancellationToken = default)
        {
            var dayKey = TodayKey();
            var now = DateTime.UtcNow;

            await _context.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "GeminiUsages" ("PeriodKey", "Source", "Model", "SpentUsd", "InputTokens", "OutputTokens", "CallCount", "LastUpdatedAt")
                VALUES ({dayKey}, {source}, {model}, 0, 0, 0, 1, {now})
                ON CONFLICT ("PeriodKey", "Source", "Model") DO UPDATE SET
                    "CallCount"     = "GeminiUsages"."CallCount" + 1,
                    "LastUpdatedAt" = {now}
                """, cancellationToken);
        }

        public async Task<GeminiBudgetStatus> GetStatusAsync(string source, CancellationToken cancellationToken = default)
        {
            var settings = await _aiSettings.GetAsync(cancellationToken);
            var monthPrefix = CurrentMonthPrefix();
            var dayKey = TodayKey();

            var monthRows = await _context.GeminiUsages
                .AsNoTracking()
                .Where(u => u.Source == source && u.PeriodKey.StartsWith(monthPrefix))
                .ToListAsync(cancellationToken);

            var rate = settings.UsdToTryRate > 0 ? settings.UsdToTryRate : 1m;
            var limitTry = source switch
            {
                GeminiSources.AiAgent => settings.AgentMonthlyBudgetTry,
                GeminiSources.News => settings.NewsMonthlyBudgetTry,
                _ => settings.TranslationMonthlyBudgetTry
            };
            var limitUsd = limitTry / rate;

            var spent = monthRows.Sum(u => u.SpentUsd);
            var todayRows = monthRows.Where(u => u.PeriodKey == dayKey).ToList();
            var spentToday = todayRows.Sum(u => u.SpentUsd);

            // Gunluk pay: bugunun basindaki kalan butce, ayin kalan gunlerine (bugun dahil) esit bolunur.
            var now = DateTime.UtcNow;
            var daysLeft = DateTime.DaysInMonth(now.Year, now.Month) - now.Day + 1;
            var remainingAtDayStart = Math.Max(0m, limitUsd - (spent - spentToday));
            var dailyShare = daysLeft > 0 ? remainingAtDayStart / daysLeft : remainingAtDayStart;

            return new GeminiBudgetStatus
            {
                Source = source,
                PeriodKey = monthPrefix,
                LimitUsd = limitUsd,
                UsdToTryRate = rate,
                SpentUsd = spent,
                InputTokens = monthRows.Sum(u => u.InputTokens),
                OutputTokens = monthRows.Sum(u => u.OutputTokens),
                CallCount = monthRows.Sum(u => u.CallCount),
                CallsToday = todayRows.Sum(u => u.CallCount),
                SpentTodayUsd = spentToday,
                DailyShareUsd = dailyShare
            };
        }
    }
}
