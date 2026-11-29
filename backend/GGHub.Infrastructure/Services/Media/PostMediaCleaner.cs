using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace GGHub.Infrastructure.Services.Media
{
    /// <summary>Silinecek gonderilerin dosyalari. Satirlar gitmeden ONCE toplanir.</summary>
    public sealed record PostMediaBatch(List<string> ImageKeys, List<int> VideoIds)
    {
        public static readonly PostMediaBatch Empty = new(new List<string>(), new List<int>());
    }

    /// <summary>
    /// Gonderi silinince R2'deki dosyalari siler. Eskiden hicbir yol silmiyordu: gonderi gider, gorsel
    /// bucket'ta kalirdi. Alt satirlar (yanitlar, repost'lar) DB cascade'i ile gittigi icin uygulama
    /// kodundan gecmez; dosya listesi silmeden once burada toplanir, kayit kesinlestikten SONRA silinir.
    /// Silinemeyen dosya kullanici islemini bozmaz; videolar icin temizlik isi sonra yeniden dener.
    /// </summary>
    public class PostMediaCleaner
    {
        private readonly GGHubDbContext _context;
        private readonly IMediaStore _store;
        private readonly ILogger<PostMediaCleaner> _logger;

        public PostMediaCleaner(GGHubDbContext context, IMediaStore store, ILogger<PostMediaCleaner> logger)
        {
            _context = context;
            _store = store;
            _logger = logger;
        }

        public Task<PostMediaBatch> CollectForPostAsync(int postId, CancellationToken ct = default) =>
            CollectAsync(_context.Posts.AsNoTracking().Where(p =>
                p.Id == postId ||
                p.ParentPostId == postId ||
                p.RepostOfPostId == postId ||
                (p.ParentPost != null && p.ParentPost.RepostOfPostId == postId)), ct);

        public async Task<PostMediaBatch> CollectForUserAsync(int userId, CancellationToken ct = default)
        {
            var batch = await CollectAsync(_context.Posts.AsNoTracking().Where(p =>
                p.UserId == userId ||
                (p.ParentPost != null && p.ParentPost.UserId == userId) ||
                (p.RepostOfPost != null && p.RepostOfPost.UserId == userId) ||
                (p.ParentPost != null && p.ParentPost.RepostOfPost != null && p.ParentPost.RepostOfPost.UserId == userId)), ct);

            // Gonderiye baglanmamis yuklemeleri de gitsin.
            var own = await _context.PostVideos.AsNoTracking()
                .Where(v => v.UserId == userId && v.Status != PostVideoStatus.Deleted)
                .Select(v => v.Id)
                .ToListAsync(ct);

            return batch with { VideoIds = batch.VideoIds.Union(own).ToList() };
        }

        private async Task<PostMediaBatch> CollectAsync(IQueryable<Post> posts, CancellationToken ct)
        {
            var images = await posts
                .SelectMany(p => p.Images.Select(i => new { i.Url, p.UserId }))
                .ToListAsync(ct);

            // Adresi istemci gonderir: yalniz YAZARIN kendi yukledigi dosyalar silinir.
            var keys = images
                .Select(i => _store.KeyFromPublicUrl(i.Url, $"posts/{i.UserId}-"))
                .Where(k => k != null)
                .Select(k => k!)
                .Distinct()
                .ToList();

            var videoIds = await posts
                .Where(p => p.Video != null)
                .Select(p => p.Video!.Id)
                .ToListAsync(ct);

            return new PostMediaBatch(keys, videoIds);
        }

        /// <summary>Gonderiler silindikten ve kayit kesinlestikten sonra cagrilir. Istisna firlatmaz.</summary>
        public async Task DeleteAsync(PostMediaBatch batch, CancellationToken ct = default)
        {
            try
            {
                foreach (var key in await ExcludeReferencedAsync(batch.ImageKeys, ct))
                    await TryDeleteAsync(key, ct);

                foreach (var id in batch.VideoIds)
                    await DeleteVideoAsync(id, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "[Media] Silinen gonderinin dosyalari temizlenemedi.");
            }
        }

        /// <summary>
        /// Gonderisiz videoyu siler. Once satir "silindi" diye sahiplenilir: ayni anda bir gonderiye
        /// baglanan video silinmez, iki temizlik ayni dosyayla ugrasmaz. Dosya silinemezse sahiplenme
        /// geri alinir ve temizlik isi yeniden dener.
        /// </summary>
        public async Task<bool> DeleteVideoAsync(int videoId, CancellationToken ct = default)
        {
            var video = await _context.PostVideos.AsNoTracking().FirstOrDefaultAsync(v => v.Id == videoId, ct);
            if (video == null || video.PostId != null || video.Status == PostVideoStatus.Deleted) return false;

            var claimed = await _context.PostVideos
                .Where(v => v.Id == videoId && v.Status == video.Status && v.PostId == null)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(v => v.Status, PostVideoStatus.Deleted)
                    .SetProperty(v => v.DeletedAt, DateTime.UtcNow), ct);
            if (claimed == 0) return false;

            try
            {
                if (video.ObjectKey != null) await _store.DeleteAsync(video.ObjectKey, ct);
                await _store.DeleteAsync(video.StagingKey, ct);
                if (video.PosterKey != null)
                {
                    foreach (var key in await ExcludeReferencedAsync(new List<string> { video.PosterKey }, ct))
                        await _store.DeleteAsync(key, ct);
                }
                return true;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "[Media] Video dosyasi silinemedi, yeniden denenecek (video {VideoId}).", videoId);
                await _context.PostVideos
                    .Where(v => v.Id == videoId)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(v => v.Status, video.Status)
                        .SetProperty(v => v.DeletedAt, (DateTime?)null), CancellationToken.None);
                return false;
            }
        }

        /// <summary>Baska bir gonderinin ya da videonun hala gosterdigi dosyalar listeden cikar.</summary>
        private async Task<List<string>> ExcludeReferencedAsync(List<string> keys, CancellationToken ct)
        {
            if (keys.Count == 0) return keys;

            var urls = keys.Select(_store.PublicUrl).ToList();
            var usedUrls = await _context.PostImages.AsNoTracking()
                .Where(i => urls.Contains(i.Url)).Select(i => i.Url).ToListAsync(ct);
            var usedPosters = await _context.PostVideos.AsNoTracking()
                .Where(v => v.PosterKey != null && keys.Contains(v.PosterKey) && v.Status != PostVideoStatus.Deleted)
                .Select(v => v.PosterKey!).ToListAsync(ct);

            return keys.Where(k => !usedUrls.Contains(_store.PublicUrl(k)) && !usedPosters.Contains(k)).ToList();
        }

        private async Task TryDeleteAsync(string key, CancellationToken ct)
        {
            try
            {
                await _store.DeleteAsync(key, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "[Media] Gorsel silinemedi: {Key}", key);
            }
        }
    }
}
