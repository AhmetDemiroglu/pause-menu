namespace GGHub.Application.Interfaces
{
    public sealed record MediaObjectInfo(long Size, string ETag, string? ContentType);

    /// <summary>
    /// Nesne deposu (R2). Video akisi bu arayuzden gecer: istemci dosyayi dogrudan depoya yazar, sunucu
    /// yalniz imza verir, basligi okur, tasir ve siler. Testlerde bellekteki bir sahtesi kullanilir.
    /// </summary>
    public interface IMediaStore
    {
        bool IsConfigured { get; }

        string PublicUrl(string key);

        /// <summary>Adres bizim depodan degilse ya da beklenen onekle baslamiyorsa null.</summary>
        string? KeyFromPublicUrl(string? url, string requiredKeyPrefix);

        /// <summary>Tam olarak bu boyut ve turde tek PUT'a izin veren imzali adres.</summary>
        string CreateUploadUrl(string key, string contentType, long sizeBytes, TimeSpan lifetime);

        /// <summary>Nesne yoksa null.</summary>
        Task<MediaObjectInfo?> HeadAsync(string key, CancellationToken ct = default);

        Task<byte[]> ReadRangeAsync(string key, long offset, int length, CancellationToken ct = default);

        /// <summary>Kaynak ETag degismisse kopyalamaz ve false doner.</summary>
        Task<bool> CopyAsync(string sourceKey, string sourceETag, string targetKey, string contentType, string cacheControl, CancellationToken ct = default);

        /// <summary>Var olmayan nesne basarili sayilir. Hata firlatir.</summary>
        Task DeleteAsync(string key, CancellationToken ct = default);

        Task<long> MeasureBucketAsync(CancellationToken ct = default);
    }
}
