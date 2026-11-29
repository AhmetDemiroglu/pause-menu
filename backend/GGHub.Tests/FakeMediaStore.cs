using System.Collections.Concurrent;
using GGHub.Application.Interfaces;

namespace GGHub.Tests;

/// <summary>Bellekteki nesne deposu. Her yazim ETag'i degistirir (R2 gibi).</summary>
public sealed class FakeMediaStore : IMediaStore
{
    public const string Public = "https://assets.example.test";

    public ConcurrentDictionary<string, (byte[] Data, string ETag)> Objects { get; } = new();
    public List<string> Deleted { get; } = new();
    public bool FailDeletes { get; set; }
    /// <summary>Kopyalamadan hemen once calisir: "dogrulamadan sonra dosya degisti" yarisi icin.</summary>
    public Action? BeforeCopy { get; set; }

    public void Put(string key, byte[] data) => Objects[key] = (data, $"\"{Guid.NewGuid():N}\"");

    public bool IsConfigured { get; set; } = true;
    public string PublicUrl(string key) => $"{Public}/{key}";

    public string? KeyFromPublicUrl(string? url, string requiredKeyPrefix) =>
        url != null && url.StartsWith($"{Public}/{requiredKeyPrefix}", StringComparison.Ordinal) && !url.Contains("..")
            ? url[(Public.Length + 1)..]
            : null;

    public string CreateUploadUrl(string key, string contentType, long sizeBytes, TimeSpan lifetime) => $"https://upload.example.test/{key}?len={sizeBytes}";

    public Task<MediaObjectInfo?> HeadAsync(string key, CancellationToken ct = default) =>
        Task.FromResult(Objects.TryGetValue(key, out var o) ? new MediaObjectInfo(o.Data.Length, o.ETag, "video/mp4") : null);

    public Task<byte[]> ReadRangeAsync(string key, long offset, int length, CancellationToken ct = default) =>
        Task.FromResult(Objects[key].Data.AsSpan((int)offset, Math.Min(length, Objects[key].Data.Length - (int)offset)).ToArray());

    public Task<bool> CopyAsync(string sourceKey, string sourceETag, string targetKey, string contentType, string cacheControl, CancellationToken ct = default)
    {
        BeforeCopy?.Invoke();
        if (!Objects.TryGetValue(sourceKey, out var o) || o.ETag != sourceETag) return Task.FromResult(false);
        Put(targetKey, o.Data);
        return Task.FromResult(true);
    }

    public Task DeleteAsync(string key, CancellationToken ct = default)
    {
        if (FailDeletes) throw new IOException("depo kapali");
        Objects.TryRemove(key, out _);
        lock (Deleted) Deleted.Add(key);
        return Task.CompletedTask;
    }

    public Task<long> MeasureBucketAsync(CancellationToken ct = default) =>
        Task.FromResult(Objects.Values.Sum(o => (long)o.Data.Length));
}
