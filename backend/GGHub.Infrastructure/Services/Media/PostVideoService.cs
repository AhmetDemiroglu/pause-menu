using GGHub.Application.Dtos;
using GGHub.Application.Exceptions;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Core.Media;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;

namespace GGHub.Infrastructure.Services.Media
{
    /// <summary>
    /// Gonderi videosu: kota, dogrudan yukleme imzasi, dogrulama, temizlik ve admin ayarlari.
    ///
    /// Akis: 1) CreateUpload kotayi ayirir ve uploads/ altina imzali PUT adresi verir, 2) istemci dosyayi
    /// dogrudan R2'ye yazar (sunucudan gecmez), 3) Complete dosyanin basligini okur, kurallari dogrular ve
    /// ETag kosuluyla videos/ altina kopyalar. Boylece imzali adrese ikinci kez yazilsa bile dogrulanan ve
    /// yayinlanan dosya degismez. 4) Gonderi olusturulurken satir gonderiye baglanir (PostService).
    /// </summary>
    public class PostVideoService : IPostVideoService
    {
        public const string ContentType = "video/mp4";
        private const string VideoCacheControl = "public, max-age=604800, immutable";
        private const int LockNamespace = 7102;
        private const int MaxEdge = 1920;
        private const string SettingsCacheKey = "media-settings";
        private const string EstimateCacheKey = "media-estimate";
        private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(60);
        private static readonly TimeSpan UploadLifetime = TimeSpan.FromMinutes(15);
        private static readonly TimeSpan PendingCountsFor = TimeSpan.FromMinutes(30);
        private static readonly TimeSpan PendingExpiry = TimeSpan.FromHours(2);
        private static readonly TimeSpan ReadyExpiry = TimeSpan.FromHours(24);

        private readonly GGHubDbContext _context;
        private readonly IMediaStore _store;
        private readonly PostMediaCleaner _cleaner;
        private readonly IMemoryCache _cache;
        private readonly ILogger<PostVideoService> _logger;

        public PostVideoService(
            GGHubDbContext context,
            IMediaStore store,
            PostMediaCleaner cleaner,
            IMemoryCache cache,
            ILogger<PostVideoService> logger)
        {
            _context = context;
            _store = store;
            _cleaner = cleaner;
            _cache = cache;
            _logger = logger;
        }

        // ------------------------------------------------------------------ istemci

        public async Task<VideoConfigDto> GetConfigAsync(int? userId, CancellationToken ct = default)
        {
            var settings = await SettingsAsync(ct);
            var dto = new VideoConfigDto
            {
                VideoEnabled = settings.VideoEnabled && _store.IsConfigured &&
                    await EstimateAsync(settings, ct) + settings.VideoMaxBytes <= settings.StorageLimitBytes,
                MaxSeconds = settings.VideoMaxSeconds,
                MaxBytes = settings.VideoMaxBytes,
                DailyLimit = settings.VideoDailyPerUser,
            };

            if (dto.VideoEnabled && userId.HasValue)
                dto.RemainingToday = Math.Max(0, settings.VideoDailyPerUser - await UsedTodayAsync(userId.Value, ct));

            return dto;
        }

        public async Task<VideoUploadTicketDto> CreateUploadAsync(int userId, VideoUploadRequestDto dto, CancellationToken ct = default)
        {
            var settings = await SettingsAsync(ct);
            if (!settings.VideoEnabled || !_store.IsConfigured)
                throw new PostVideoException(PostVideoException.Disabled, AppText.Get("video.disabled"));

            if (dto.SizeBytes <= 0 || dto.SizeBytes > settings.VideoMaxBytes) throw TooLarge(settings);
            if (dto.DurationMs <= 0 || dto.DurationMs > settings.VideoMaxSeconds * 1000 + 1000) throw TooLong(settings);

            var strategy = _context.Database.CreateExecutionStrategy();
            var video = await strategy.ExecuteAsync(async () =>
            {
                _context.ChangeTracker.Clear();
                await using var tx = await _context.Database.BeginTransactionAsync(ct);
                // Ayni kullanicinin es zamanli istekleri siraya girer: yoksa hepsi ayni bos kotayi gorur.
                await _context.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({LockNamespace}, {userId})", ct);

                // Tavan olcumu onbelleksiz: son yuklemeler de sayilir.
                _cache.Remove(EstimateCacheKey);
                if (await EstimateAsync(settings, ct) + dto.SizeBytes > settings.StorageLimitBytes)
                    throw new PostVideoException(PostVideoException.Disabled, AppText.Get("video.storageFull"));

                if (await UsedTodayAsync(userId, ct) >= settings.VideoDailyPerUser)
                    throw new PostVideoException(PostVideoException.Quota, AppText.Get("video.dailyLimit",
                        new Dictionary<string, object?> { ["count"] = settings.VideoDailyPerUser }));

                var used = await _context.PostVideos
                    .Where(v => v.UserId == userId && v.Status != PostVideoStatus.Deleted)
                    .SumAsync(v => v.SizeBytes, ct);
                if (used + dto.SizeBytes > settings.VideoTotalBytesPerUser)
                    throw new PostVideoException(PostVideoException.Quota, AppText.Get("video.userStorageFull",
                        new Dictionary<string, object?> { ["mb"] = settings.VideoTotalBytesPerUser / (1024 * 1024) }));

                var row = new PostVideo
                {
                    UserId = userId,
                    Status = PostVideoStatus.Pending,
                    StagingKey = $"uploads/{userId}-{Guid.NewGuid():N}.mp4",
                    SizeBytes = dto.SizeBytes,
                    DurationMs = dto.DurationMs,
                    CreatedAt = DateTime.UtcNow,
                };
                _context.PostVideos.Add(row);
                await _context.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                return row;
            });

            return new VideoUploadTicketDto
            {
                Id = video.Id,
                UploadUrl = _store.CreateUploadUrl(video.StagingKey, ContentType, dto.SizeBytes, UploadLifetime),
                Headers = new Dictionary<string, string> { ["Content-Type"] = ContentType },
                ExpiresAt = DateTime.UtcNow.Add(UploadLifetime),
            };
        }

        public async Task<VideoReadyDto> CompleteAsync(int userId, int videoId, VideoCompleteDto dto, CancellationToken ct = default)
        {
            var settings = await SettingsAsync(ct);
            var video = await _context.PostVideos.FirstOrDefaultAsync(v => v.Id == videoId && v.UserId == userId, ct);
            if (video == null || video.Status is PostVideoStatus.Deleted or PostVideoStatus.Attached)
                throw new KeyNotFoundException(AppText.Get("video.notFound"));

            // Ag kopmasi sonrasi tekrar deneme: ayni sonuc.
            if (video.Status == PostVideoStatus.Ready) return ToReadyDto(video);

            var head = await _store.HeadAsync(video.StagingKey, ct)
                ?? throw new PostVideoException(PostVideoException.Invalid, AppText.Get("video.uploadMissing"));

            try
            {
                if (head.Size > settings.VideoMaxBytes) throw TooLarge(settings);

                var probe = await Mp4Probe.ProbeAsync(head.Size, (offset, length) => _store.ReadRangeAsync(video.StagingKey, offset, length, ct));
                if (probe.Info is not { } info)
                    throw new PostVideoException(PostVideoException.Invalid, AppText.Get(
                        probe.Error == Mp4ProbeError.ContainsLocation ? "video.containsLocation" : "video.unsupported"));

                // Bir saniyelik pay: kare sinirina yuvarlanan kirpma 30,03 sn olabilir.
                if (info.DurationMs > settings.VideoMaxSeconds * 1000 + 1000) throw TooLong(settings);
                if (Math.Max(info.Width, info.Height) > MaxEdge || Math.Min(info.Width, info.Height) < 16)
                    throw new PostVideoException(PostVideoException.Invalid, AppText.Get("video.unsupported"));

                var objectKey = $"videos/{userId}-{Guid.NewGuid():N}.mp4";
                if (!await _store.CopyAsync(video.StagingKey, head.ETag, objectKey, ContentType, VideoCacheControl, ct))
                    throw new PostVideoException(PostVideoException.Invalid, AppText.Get("video.uploadMissing"));

                video.ObjectKey = objectKey;
                video.PosterKey = _store.KeyFromPublicUrl(dto.PosterUrl, $"posts/{userId}-");
                video.Width = info.Width;
                video.Height = info.Height;
                video.DurationMs = info.DurationMs;
                video.SizeBytes = head.Size;
                video.Status = PostVideoStatus.Ready;
                video.CompletedAt = DateTime.UtcNow;

                try
                {
                    await _context.SaveChangesAsync(ct);
                }
                catch
                {
                    // Satir yazilamadi (iptal ya da temizlikle yaris): kopya sahipsiz kalmasin.
                    await TryDeleteAsync(objectKey);
                    throw;
                }
            }
            catch (PostVideoException)
            {
                // Kurala uymayan dosya hemen silinir, kota geri gelir.
                _context.ChangeTracker.Clear();
                await _cleaner.DeleteVideoAsync(videoId, ct);
                throw;
            }
            catch (DbUpdateConcurrencyException)
            {
                throw new KeyNotFoundException(AppText.Get("video.notFound"));
            }

            await TryDeleteAsync(video.StagingKey);
            return ToReadyDto(video);
        }

        public async Task CancelAsync(int userId, int videoId, CancellationToken ct = default)
        {
            var cancellable = await _context.PostVideos.AsNoTracking().AnyAsync(v =>
                v.Id == videoId && v.UserId == userId && v.PostId == null &&
                (v.Status == PostVideoStatus.Pending || v.Status == PostVideoStatus.Ready), ct);
            if (cancellable) await _cleaner.DeleteVideoAsync(videoId, ct);
        }

        // ------------------------------------------------------------------ admin

        public async Task<MediaSettingsDto> GetSettingsAsync(CancellationToken ct = default)
        {
            var settings = await SettingsAsync(ct);
            var live = _context.PostVideos.AsNoTracking().Where(v => v.Status != PostVideoStatus.Deleted);
            var since = DateTime.UtcNow.AddHours(-24);
            _cache.Remove(EstimateCacheKey);

            return new MediaSettingsDto
            {
                VideoEnabled = settings.VideoEnabled,
                MaxSeconds = settings.VideoMaxSeconds,
                MaxMegabytes = (int)(settings.VideoMaxBytes / (1024 * 1024)),
                DailyPerUser = settings.VideoDailyPerUser,
                TotalMegabytesPerUser = (int)(settings.VideoTotalBytesPerUser / (1024 * 1024)),
                StorageLimitMegabytes = (int)(settings.StorageLimitBytes / 1_000_000),
                Usage = new MediaUsageDto
                {
                    StoreConfigured = _store.IsConfigured,
                    VideoCount = await live.CountAsync(v => v.Status == PostVideoStatus.Attached, ct),
                    VideoBytes = await live.SumAsync(v => v.SizeBytes, ct),
                    UploadsLast24Hours = await _context.PostVideos.CountAsync(v => v.AttachedAt >= since, ct),
                    BucketBytes = settings.BucketBytes,
                    BucketMeasuredAt = settings.BucketMeasuredAt,
                    EstimatedBytes = await EstimateAsync(settings, ct),
                    LimitBytes = settings.StorageLimitBytes,
                },
            };
        }

        public async Task<MediaSettingsDto> UpdateSettingsAsync(MediaSettingsDto dto, CancellationToken ct = default)
        {
            Check(dto.MaxSeconds, 5, 120, "Video süresi 5 ile 120 saniye arasında olmalı.");
            Check(dto.MaxMegabytes, 1, 50, "Video boyutu 1 ile 50 MB arasında olmalı.");
            Check(dto.DailyPerUser, 1, 50, "Günlük video sayısı 1 ile 50 arasında olmalı.");
            Check(dto.TotalMegabytesPerUser, 10, 5000, "Kişi başı toplam 10 ile 5000 MB arasında olmalı.");
            Check(dto.StorageLimitMegabytes, 500, 100_000, "Depolama tavanı 500 ile 100000 MB arasında olmalı.");

            await EnsureRowAsync(ct);
            var row = await _context.MediaSettings.FirstAsync(s => s.Id == 1, ct);
            row.VideoEnabled = dto.VideoEnabled;
            row.VideoMaxSeconds = dto.MaxSeconds;
            row.VideoMaxBytes = dto.MaxMegabytes * 1024L * 1024L;
            row.VideoDailyPerUser = dto.DailyPerUser;
            row.VideoTotalBytesPerUser = dto.TotalMegabytesPerUser * 1024L * 1024L;
            row.StorageLimitBytes = dto.StorageLimitMegabytes * 1_000_000L;
            row.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync(ct);
            _context.Entry(row).State = EntityState.Detached;

            _cache.Remove(SettingsCacheKey);
            return await GetSettingsAsync(ct);

            static void Check(int value, int min, int max, string message)
            {
                if (value < min || value > max) throw new ArgumentException(message);
            }
        }

        public async Task<MediaSettingsDto> MeasureAsync(CancellationToken ct = default)
        {
            if (_store.IsConfigured)
            {
                var startedAt = DateTime.UtcNow;
                var total = await _store.MeasureBucketAsync(ct);
                await EnsureRowAsync(ct);
                await _context.MediaSettings.Where(s => s.Id == 1).ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.BucketBytes, total)
                    .SetProperty(x => x.BucketMeasuredAt, startedAt), ct);
                _cache.Remove(SettingsCacheKey);
            }

            return await GetSettingsAsync(ct);
        }

        // ------------------------------------------------------------------ temizlik

        public async Task<int> SweepAsync(CancellationToken ct = default)
        {
            var now = DateTime.UtcNow;
            var pendingCutoff = now - PendingExpiry;
            var readyCutoff = now - ReadyExpiry;

            var ids = await _context.PostVideos.AsNoTracking()
                .Where(v => v.PostId == null && (
                    v.Status == PostVideoStatus.Attached ||
                    (v.Status == PostVideoStatus.Pending && v.CreatedAt < pendingCutoff) ||
                    (v.Status == PostVideoStatus.Ready && v.CreatedAt < readyCutoff)))
                .OrderBy(v => v.Id)
                .Select(v => v.Id)
                .Take(500)
                .ToListAsync(ct);

            var deleted = 0;
            foreach (var id in ids)
            {
                if (await _cleaner.DeleteVideoAsync(id, ct)) deleted++;
            }
            return deleted;
        }

        // ------------------------------------------------------------------ yardimcilar

        /// <summary>
        /// Son 24 saatte paylasilan (silinmis olsa da) ve su an yolda olan videolar. Iptal edilen yukleme
        /// kotadan dusmez; paylasip silmek ise hakki geri vermez.
        /// </summary>
        private Task<int> UsedTodayAsync(int userId, CancellationToken ct)
        {
            var now = DateTime.UtcNow;
            var day = now.AddHours(-24);
            var pending = now - PendingCountsFor;
            return _context.PostVideos.CountAsync(v => v.UserId == userId && (
                v.AttachedAt >= day ||
                (v.Status == PostVideoStatus.Pending && v.CreatedAt >= pending) ||
                (v.Status == PostVideoStatus.Ready && v.CreatedAt >= day)), ct);
        }

        /// <summary>Bucket'in tahmini toplami: son olcum + olcumden sonra gelen videolar.</summary>
        private async Task<long> EstimateAsync(MediaSettings settings, CancellationToken ct)
        {
            if (_cache.TryGetValue(EstimateCacheKey, out long cached)) return cached;

            var live = _context.PostVideos.AsNoTracking().Where(v => v.Status != PostVideoStatus.Deleted);
            long total;
            if (settings.BucketBytes is { } measured && settings.BucketMeasuredAt is { } measuredAt)
                total = measured + await live.Where(v => v.CreatedAt > measuredAt).SumAsync(v => v.SizeBytes, ct);
            else
                total = await live.SumAsync(v => v.SizeBytes, ct);

            _cache.Set(EstimateCacheKey, total, CacheTtl);
            return total;
        }

        private async Task<MediaSettings> SettingsAsync(CancellationToken ct)
        {
            if (_cache.TryGetValue(SettingsCacheKey, out MediaSettings? cached) && cached is not null) return cached;

            var row = await _context.MediaSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Id == 1, ct);
            if (row == null)
            {
                await EnsureRowAsync(ct);
                row = await _context.MediaSettings.AsNoTracking().FirstAsync(s => s.Id == 1, ct);
            }

            _cache.Set(SettingsCacheKey, row, CacheTtl);
            return row;
        }

        /// <summary>Varsayilan satir. ON CONFLICT: es zamanli ilk okumalar ikinci eklemeyi sessizce dusurur.</summary>
        private Task EnsureRowAsync(CancellationToken ct)
        {
            var d = new MediaSettings();
            return _context.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "MediaSettings" ("Id", "VideoEnabled", "VideoMaxSeconds", "VideoMaxBytes", "VideoDailyPerUser", "VideoTotalBytesPerUser", "StorageLimitBytes", "UpdatedAt")
                VALUES (1, {d.VideoEnabled}, {d.VideoMaxSeconds}, {d.VideoMaxBytes}, {d.VideoDailyPerUser}, {d.VideoTotalBytesPerUser}, {d.StorageLimitBytes}, {DateTime.UtcNow})
                ON CONFLICT ("Id") DO NOTHING
                """, ct);
        }

        private VideoReadyDto ToReadyDto(PostVideo v) => new()
        {
            Id = v.Id,
            Url = _store.PublicUrl(v.ObjectKey!),
            PosterUrl = v.PosterKey == null ? null : _store.PublicUrl(v.PosterKey),
            Width = v.Width,
            Height = v.Height,
            DurationMs = v.DurationMs,
        };

        private async Task TryDeleteAsync(string key)
        {
            try
            {
                await _store.DeleteAsync(key);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "[Media] Gecici nesne silinemedi: {Key}", key);
            }
        }

        private static PostVideoException TooLarge(MediaSettings s) => new(PostVideoException.Invalid,
            AppText.Get("video.tooLarge", new Dictionary<string, object?> { ["mb"] = s.VideoMaxBytes / (1024 * 1024) }));

        private static PostVideoException TooLong(MediaSettings s) => new(PostVideoException.Invalid,
            AppText.Get("video.tooLong", new Dictionary<string, object?> { ["seconds"] = s.VideoMaxSeconds }));
    }
}
