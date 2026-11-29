using GGHub.Application.Dtos;
using GGHub.Application.Exceptions;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Services.Media;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace GGHub.Tests;

/// <summary>Gonderi videosu: kota, dogrulama, gonderiye baglama, silme. Sahte olan yalniz nesne deposu.</summary>
[Collection("gamification")]
public sealed class PostVideoTests(GamificationFixture fx) : IAsyncLifetime
{
    private readonly FakeMediaStore _store = new();
    private ServiceProvider _provider = null!;
    private User _user = null!;
    private User _other = null!;

    public async Task InitializeAsync()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddMemoryCache();
        services.AddDbContext<GGHubDbContext>(o =>
            o.UseNpgsql(fx.ConnectionString, n => n.EnableRetryOnFailure(3, TimeSpan.FromSeconds(2), null)));
        services.AddSingleton<IMediaStore>(_store);
        services.AddScoped<PostMediaCleaner>();
        services.AddScoped<IPostVideoService, PostVideoService>();
        services.AddSingleton<INotificationService, FakeNotifications>();
        services.AddScoped<IUserDtoEnricher, UserDtoEnricher>();
        services.AddScoped<IMentionService, MentionService>();
        services.AddScoped<IAiInteractionPolicy, AiInteractionPolicy>();
        services.AddScoped<IAiSettingsProvider, AiSettingsProvider>();
        services.AddScoped<IAiAgentDirectory, AiAgentDirectory>();
        services.AddScoped<IAiAgentEvents, AiAgentEvents>();
        services.AddScoped<GamificationService>();
        services.AddScoped<IGamificationService>(sp => sp.GetRequiredService<GamificationService>());
        services.AddScoped<PostService>();
        services.AddScoped<IPostService>(sp => sp.GetRequiredService<PostService>());
        services.AddScoped<IAccountPurgeService, AccountPurgeService>();
        _provider = services.BuildServiceProvider();

        _user = await fx.CreateUserAsync();
        _other = await fx.CreateUserAsync();
        await SettingsAsync(s => { });
    }

    public async Task DisposeAsync()
    {
        // Ortak veritabani: sonraki testin toplam boyut hesabi temiz baslasin.
        await using (var db = fx.CreateContext())
        {
            await db.PostVideos.ExecuteDeleteAsync();
            await db.MediaSettings.ExecuteDeleteAsync();
        }
        await _provider.DisposeAsync();
    }

    private async Task SettingsAsync(Action<MediaSettings> configure)
    {
        await using var db = fx.CreateContext();
        await db.MediaSettings.ExecuteDeleteAsync();
        var row = new MediaSettings { VideoEnabled = true };
        configure(row);
        db.MediaSettings.Add(row);
        await db.SaveChangesAsync();
        ((MemoryCache)_provider.GetRequiredService<IMemoryCache>()).Clear();
    }

    private async Task<T> Run<TService, T>(Func<TService, Task<T>> work) where TService : notnull
    {
        using var scope = _provider.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<TService>());
    }

    private async Task Run<TService>(Func<TService, Task> work) where TService : notnull
    {
        using var scope = _provider.CreateScope();
        await work(scope.ServiceProvider.GetRequiredService<TService>());
    }

    private Task<VideoUploadTicketDto> Ticket(int userId, long size = 1000, int durationMs = 10_000) =>
        Run<IPostVideoService, VideoUploadTicketDto>(s => s.CreateUploadAsync(userId, new VideoUploadRequestDto { SizeBytes = size, DurationMs = durationMs }));

    private async Task<PostVideo> Row(int id)
    {
        await using var db = fx.CreateContext();
        return await db.PostVideos.AsNoTracking().SingleAsync(v => v.Id == id);
    }

    private async Task<VideoReadyDto> Ready(int userId, byte[]? file = null, string? poster = null)
    {
        file ??= Mp4TestFile.Create();
        var ticket = await Ticket(userId, file.Length);
        _store.Put((await Row(ticket.Id)).StagingKey, file);
        return await Complete(userId, ticket.Id, poster);
    }

    private Task<VideoReadyDto> Complete(int userId, int id, string? poster = null) =>
        Run<IPostVideoService, VideoReadyDto>(s => s.CompleteAsync(userId, id, new VideoCompleteDto { PosterUrl = poster }));

    private Task<PostDto> Post(int userId, int? videoId, string? content = null, List<string>? images = null, int? parent = null) =>
        Run<IPostService, PostDto>(s => s.CreateAsync(userId, new PostForCreationDto { Content = content, VideoId = videoId, ImageUrls = images ?? new(), ParentPostId = parent }));

    private string Poster(int userId)
    {
        var key = $"posts/{userId}-{Guid.NewGuid()}.webp";
        _store.Put(key, new byte[10]);
        return _store.PublicUrl(key);
    }

    private string KeyOf(string url) => url[(FakeMediaStore.Public.Length + 1)..];

    // ------------------------------------------------------------------ yukleme

    [Fact]
    public async Task Upload_is_verified_moved_and_attached_to_a_captioned_post()
    {
        var poster = Poster(_user.Id);
        var ready = await Ready(_user.Id, Mp4TestFile.Create(durationMs: 8_500, width: 720, height: 1280), poster);

        Assert.Equal((8_500, 720, 1280), (ready.DurationMs, ready.Width, ready.Height));
        Assert.Equal(poster, ready.PosterUrl);
        Assert.StartsWith($"{FakeMediaStore.Public}/videos/{_user.Id}-", ready.Url);
        var row = await Row(ready.Id);
        Assert.False(_store.Objects.ContainsKey(row.StagingKey));
        Assert.True(_store.Objects.ContainsKey(row.ObjectKey!));

        var post = await Post(_user.Id, ready.Id, "altina yazilan metin");
        Assert.Equal(ready.Url, post.Video!.Url);
        Assert.Equal("altina yazilan metin", post.Content);
        // Video tanimayan surumler kapagi gorur.
        Assert.Equal(poster, Assert.Single(post.Images).Url);
        Assert.Equal(PostVideoStatus.Attached, (await Row(ready.Id)).Status);
    }

    [Fact]
    public async Task Video_only_post_is_allowed_but_not_with_images()
    {
        var ready = await Ready(_user.Id);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Post(_user.Id, ready.Id, images: new() { Poster(_user.Id) }));
        var post = await Post(_user.Id, ready.Id);
        Assert.Null(post.Content);
        Assert.NotNull(post.Video);
        Assert.Empty(post.Images);
    }

    [Fact]
    public async Task Same_video_cannot_be_used_twice_or_by_someone_else()
    {
        var ready = await Ready(_user.Id);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Post(_other.Id, ready.Id));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Complete(_other.Id, ready.Id));

        var results = await Task.WhenAll(Enumerable.Range(0, 5).Select(async _ =>
        {
            try { return (await Post(_user.Id, ready.Id)).Id; }
            catch (InvalidOperationException) { return 0; }
        }));
        Assert.Single(results, id => id > 0);
    }

    [Fact]
    public async Task Second_writer_of_the_same_video_row_loses()
    {
        var ready = await Ready(_user.Id);
        await using var first = fx.CreateContext();
        await using var second = fx.CreateContext();
        var a = await first.PostVideos.SingleAsync(v => v.Id == ready.Id);
        var b = await second.PostVideos.SingleAsync(v => v.Id == ready.Id);
        a.Status = PostVideoStatus.Attached;
        await first.SaveChangesAsync();
        b.Status = PostVideoStatus.Attached;
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync());
    }

    [Fact]
    public async Task File_swapped_after_verification_is_not_published()
    {
        var file = Mp4TestFile.Create();
        var ticket = await Ticket(_user.Id, file.Length);
        var key = (await Row(ticket.Id)).StagingKey;
        _store.Put(key, file);
        _store.BeforeCopy = () => _store.Put(key, new byte[file.Length]);

        var ex = await Assert.ThrowsAsync<PostVideoException>(() => Complete(_user.Id, ticket.Id));
        Assert.Equal(PostVideoException.Invalid, ex.Code);
        Assert.Equal(PostVideoStatus.Deleted, (await Row(ticket.Id)).Status);
        Assert.DoesNotContain(_store.Objects.Keys, k => k.StartsWith("videos/"));
    }

    [Fact]
    public async Task Rules_are_measured_on_the_file_not_on_the_claim()
    {
        // 31,5 sn: bildirilen 10 sn.
        await Assert.ThrowsAsync<PostVideoException>(() => Ready(_user.Id, Mp4TestFile.Create(durationMs: 31_500)));
        await Assert.ThrowsAsync<PostVideoException>(() => Ready(_user.Id, Mp4TestFile.Create(video: "hvc1")));
        await Assert.ThrowsAsync<PostVideoException>(() => Ready(_user.Id, Mp4TestFile.Create(width: 3840, height: 2160)));
        await Assert.ThrowsAsync<PostVideoException>(() => Ready(_user.Id, new byte[4000]));
        // Reddedilen dosyalar silinir ve gunluk haktan dusmez.
        Assert.Empty(_store.Objects);
        Assert.NotNull(await Ready(_user.Id, Mp4TestFile.Create(durationMs: 30_500)));
    }

    [Fact]
    public async Task Oversized_upload_is_rejected_even_if_declared_small()
    {
        await SettingsAsync(s => s.VideoMaxBytes = 100_000);
        await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_user.Id, 100_001));
        var ticket = await Ticket(_user.Id, 50_000);
        _store.Put((await Row(ticket.Id)).StagingKey, Mp4TestFile.Create(mdatSize: 200_000));
        await Assert.ThrowsAsync<PostVideoException>(() => Complete(_user.Id, ticket.Id));
    }

    [Fact]
    public async Task Completing_twice_and_without_a_file()
    {
        var ticket = await Ticket(_user.Id);
        await Assert.ThrowsAsync<PostVideoException>(() => Complete(_user.Id, ticket.Id));
        // Dosya henuz gelmemis olabilir: rezerv durur, tekrar denenebilir.
        Assert.Equal(PostVideoStatus.Pending, (await Row(ticket.Id)).Status);
        _store.Put((await Row(ticket.Id)).StagingKey, Mp4TestFile.Create());
        var first = await Complete(_user.Id, ticket.Id);
        var again = await Complete(_user.Id, ticket.Id);
        Assert.Equal(first.Url, again.Url);
    }

    [Fact]
    public async Task Poster_must_be_the_users_own_upload()
    {
        Assert.Null((await Ready(_user.Id, poster: Poster(_other.Id))).PosterUrl);
        Assert.Null((await Ready(_user.Id, poster: "https://evil.example.test/a.webp")).PosterUrl);
    }

    // ------------------------------------------------------------------ kota

    [Fact]
    public async Task Daily_limit_counts_published_and_in_flight_but_not_cancelled()
    {
        var first = await Ready(_user.Id);
        var post = await Post(_user.Id, first.Id);
        var second = await Ticket(_user.Id);
        await Ticket(_user.Id);
        var ex = await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_user.Id));
        Assert.Equal(PostVideoException.Quota, ex.Code);

        await Run<IPostVideoService>(s => s.CancelAsync(_user.Id, second.Id));
        var replacement = await Ticket(_user.Id);
        await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_user.Id));

        // Paylasip silmek gunluk hakki geri vermez.
        await Run<IPostService>(s => s.DeleteAsync(post.Id, _user.Id, false));
        await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_user.Id));
        Assert.NotEqual(0, replacement.Id);
        // Baska kullanici etkilenmez.
        await Ticket(_other.Id);
    }

    [Fact]
    public async Task Parallel_requests_cannot_exceed_the_daily_limit()
    {
        var results = await Task.WhenAll(Enumerable.Range(0, 12).Select(async _ =>
        {
            try { await Ticket(_user.Id); return true; }
            catch (PostVideoException) { return false; }
        }));
        Assert.Equal(3, results.Count(ok => ok));
    }

    [Fact]
    public async Task User_total_storage_limit_and_switch_and_bucket_ceiling()
    {
        await SettingsAsync(s => s.VideoTotalBytesPerUser = 300_000);
        await Ready(_user.Id);
        var ex = await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_user.Id, 200_000));
        Assert.Equal(PostVideoException.Quota, ex.Code);

        await SettingsAsync(s => { s.StorageLimitBytes = 1_000_000; s.BucketBytes = 900_000; s.BucketMeasuredAt = DateTime.UtcNow; });
        ex = await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_other.Id, 200_000));
        Assert.Equal(PostVideoException.Disabled, ex.Code);
        Assert.False((await Run<IPostVideoService, VideoConfigDto>(s => s.GetConfigAsync(_other.Id))).VideoEnabled);

        await SettingsAsync(s => s.VideoEnabled = false);
        ex = await Assert.ThrowsAsync<PostVideoException>(() => Ticket(_other.Id));
        Assert.Equal(PostVideoException.Disabled, ex.Code);
    }

    [Fact]
    public async Task Config_reports_remaining_uploads()
    {
        await Ticket(_user.Id);
        var config = await Run<IPostVideoService, VideoConfigDto>(s => s.GetConfigAsync(_user.Id));
        Assert.True(config.VideoEnabled);
        Assert.Equal((30, 3, 2), (config.MaxSeconds, config.DailyLimit, config.RemainingToday));
        Assert.Null((await Run<IPostVideoService, VideoConfigDto>(s => s.GetConfigAsync(null))).RemainingToday);
    }

    [Fact]
    public async Task Missing_settings_row_means_video_is_off()
    {
        await using (var db = fx.CreateContext()) await db.MediaSettings.ExecuteDeleteAsync();
        ((MemoryCache)_provider.GetRequiredService<IMemoryCache>()).Clear();
        Assert.False((await Run<IPostVideoService, VideoConfigDto>(s => s.GetConfigAsync(null))).VideoEnabled);
    }

    [Fact]
    public async Task Admin_can_change_limits_and_measure()
    {
        var current = await Run<IPostVideoService, MediaSettingsDto>(s => s.GetSettingsAsync());
        current.MaxSeconds = 20;
        current.VideoEnabled = false;
        var updated = await Run<IPostVideoService, MediaSettingsDto>(s => s.UpdateSettingsAsync(current));
        Assert.Equal((20, false), (updated.MaxSeconds, updated.VideoEnabled));
        Assert.False((await Run<IPostVideoService, VideoConfigDto>(s => s.GetConfigAsync(null))).VideoEnabled);
        current.MaxSeconds = 4000;
        await Assert.ThrowsAsync<ArgumentException>(() => Run<IPostVideoService, MediaSettingsDto>(s => s.UpdateSettingsAsync(current)));

        _store.Put("profiles/x.webp", new byte[1234]);
        Assert.Equal(1234, (await Run<IPostVideoService, MediaSettingsDto>(s => s.MeasureAsync())).Usage.BucketBytes);
    }

    // ------------------------------------------------------------------ silme

    [Fact]
    public async Task Deleting_the_post_deletes_video_poster_and_reply_images_only()
    {
        var poster = Poster(_user.Id);
        var ready = await Ready(_user.Id, poster: poster);
        var post = await Post(_user.Id, ready.Id);
        var replyImage = Poster(_other.Id);
        var foreignImage = Poster(_user.Id);
        // Yanitta kendi gorseli ve (adresi elle yazilmis) baskasinin gorseli.
        await Post(_other.Id, null, images: new() { replyImage, foreignImage }, parent: post.Id);
        var keep = await Post(_other.Id, null, images: new() { Poster(_other.Id) });

        await Run<IPostService>(s => s.DeleteAsync(post.Id, _user.Id, false));

        Assert.Equal(PostVideoStatus.Deleted, (await Row(ready.Id)).Status);
        Assert.Contains(KeyOf(ready.Url), _store.Deleted);
        Assert.Contains(KeyOf(poster), _store.Deleted);
        Assert.Contains(KeyOf(replyImage), _store.Deleted);
        Assert.DoesNotContain(KeyOf(foreignImage), _store.Deleted);
        Assert.True(_store.Objects.ContainsKey(KeyOf(keep.Images[0].Url)));
    }

    [Fact]
    public async Task Image_still_used_by_another_post_is_kept()
    {
        var image = Poster(_user.Id);
        var first = await Post(_user.Id, null, images: new() { image });
        await Post(_user.Id, null, images: new() { image });
        await Run<IPostService>(s => s.DeleteAsync(first.Id, _user.Id, false));
        Assert.True(_store.Objects.ContainsKey(KeyOf(image)));
    }

    [Fact]
    public async Task Account_purge_removes_every_file_of_the_user()
    {
        var image = Poster(_user.Id);
        await Post(_user.Id, null, images: new() { image });
        var published = await Ready(_user.Id, poster: Poster(_user.Id));
        await Post(_user.Id, published.Id);
        var waiting = await Ready(_user.Id);

        await Run<IAccountPurgeService>(s => s.PurgeUserContentAsync(_user.Id));

        Assert.Empty(_store.Objects);
        Assert.Equal(PostVideoStatus.Deleted, (await Row(waiting.Id)).Status);
        Assert.Equal(PostVideoStatus.Deleted, (await Row(published.Id)).Status);
    }

    [Fact]
    public async Task Failed_file_delete_is_retried_by_the_sweep()
    {
        var ready = await Ready(_user.Id);
        var post = await Post(_user.Id, ready.Id);
        _store.FailDeletes = true;
        await Run<IPostService>(s => s.DeleteAsync(post.Id, _user.Id, false));
        Assert.Equal(PostVideoStatus.Attached, (await Row(ready.Id)).Status);

        _store.FailDeletes = false;
        Assert.Equal(1, await Run<IPostVideoService, int>(s => s.SweepAsync()));
        Assert.Equal(PostVideoStatus.Deleted, (await Row(ready.Id)).Status);
        Assert.False(_store.Objects.ContainsKey(KeyOf(ready.Url)));
    }

    [Fact]
    public async Task Sweep_removes_abandoned_uploads_and_keeps_live_ones()
    {
        var live = await Ready(_user.Id);
        await Post(_user.Id, live.Id);
        var stalePending = await Ticket(_user.Id);
        var staleReady = await Ready(_other.Id);
        var freshReady = await Ready(_other.Id);
        await using (var db = fx.CreateContext())
        {
            await db.PostVideos.Where(v => v.Id == stalePending.Id || v.Id == staleReady.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(v => v.CreatedAt, DateTime.UtcNow.AddDays(-2)));
        }

        Assert.Equal(2, await Run<IPostVideoService, int>(s => s.SweepAsync()));
        Assert.Equal(PostVideoStatus.Attached, (await Row(live.Id)).Status);
        Assert.Equal(PostVideoStatus.Ready, (await Row(freshReady.Id)).Status);
        Assert.Equal(PostVideoStatus.Deleted, (await Row(staleReady.Id)).Status);
    }

    [Fact]
    public async Task Repost_card_carries_the_video()
    {
        var ready = await Ready(_user.Id);
        var post = await Post(_user.Id, ready.Id);
        await Run<IPostService>(s => s.SetRepostAsync(post.Id, _other.Id, true));
        var feed = (await Run<IPostService, IEnumerable<PostDto>>(s => s.GetUserPostsAsync(_other.Username, _other.Id, 10, null))).ToList();
        Assert.Equal(ready.Url, Assert.Single(feed).RepostOf!.Video!.Url);
    }
}
