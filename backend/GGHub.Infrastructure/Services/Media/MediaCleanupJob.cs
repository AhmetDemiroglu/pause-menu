using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace GGHub.Infrastructure.Services.Media
{
    /// <summary>
    /// Saatte bir: yarim kalan yuklemeler ve gonderisi silinmis videolar R2'den silinir. Gunde bir: bucket
    /// toplami olculur (depolama tavani gorselleri de sayar). Dosya SILER, bu yuzden yalniz Production'da
    /// kayitlidir (Program.cs); yereldeki backend canli veritabanina bagli oldugu icin orada calismamali.
    /// </summary>
    public class MediaCleanupJob : BackgroundService
    {
        private static readonly TimeSpan Interval = TimeSpan.FromHours(1);
        private static readonly TimeSpan MeasureEvery = TimeSpan.FromHours(24);

        private readonly IServiceProvider _services;
        private readonly ILogger<MediaCleanupJob> _logger;

        public MediaCleanupJob(IServiceProvider services, ILogger<MediaCleanupJob> logger)
        {
            _services = services;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(10), stoppingToken);

                while (!stoppingToken.IsCancellationRequested)
                {
                    try
                    {
                        using var scope = _services.CreateScope();
                        var store = scope.ServiceProvider.GetRequiredService<IMediaStore>();
                        if (store.IsConfigured)
                        {
                            var videos = scope.ServiceProvider.GetRequiredService<IPostVideoService>();
                            var deleted = await videos.SweepAsync(stoppingToken);
                            if (deleted > 0) _logger.LogInformation("[Media] {Count} sahipsiz video silindi.", deleted);

                            var db = scope.ServiceProvider.GetRequiredService<GGHubDbContext>();
                            var measuredAt = await db.MediaSettings.AsNoTracking()
                                .Where(s => s.Id == 1).Select(s => s.BucketMeasuredAt).FirstOrDefaultAsync(stoppingToken);
                            if (measuredAt == null || DateTime.UtcNow - measuredAt > MeasureEvery)
                                await videos.MeasureAsync(stoppingToken);
                        }
                    }
                    catch (Exception ex) when (ex is not OperationCanceledException)
                    {
                        _logger.LogError(ex, "[Media] Temizlik basarisiz, bir saat sonra yeniden denenecek.");
                    }

                    await Task.Delay(Interval, stoppingToken);
                }
            }
            catch (OperationCanceledException)
            {
                // Kapanis.
            }
        }
    }
}
