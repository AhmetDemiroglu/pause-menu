namespace GGHub.Application.Dtos
{
    public class PostVideoDto
    {
        public string Url { get; set; } = string.Empty;
        public string? PosterUrl { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public int DurationMs { get; set; }
    }

    /// <summary>Istemcinin video dugmesini cizmeden once sordugu ayar.</summary>
    public class VideoConfigDto
    {
        public bool VideoEnabled { get; set; }
        public int MaxSeconds { get; set; }
        public long MaxBytes { get; set; }
        public int DailyLimit { get; set; }
        /// <summary>Girissiz istekte null.</summary>
        public int? RemainingToday { get; set; }
    }

    public class VideoUploadRequestDto
    {
        public long SizeBytes { get; set; }
        public int DurationMs { get; set; }
    }

    public class VideoUploadTicketDto
    {
        public int Id { get; set; }
        public string UploadUrl { get; set; } = string.Empty;
        /// <summary>PUT ile AYNEN gonderilmesi gereken basliklar (imzaya girer).</summary>
        public Dictionary<string, string> Headers { get; set; } = new();
        public DateTime ExpiresAt { get; set; }
    }

    public class VideoCompleteDto
    {
        /// <summary>Onceden /api/photos/post ile yuklenmis kapak adresi.</summary>
        public string? PosterUrl { get; set; }
    }

    public class VideoReadyDto : PostVideoDto
    {
        public int Id { get; set; }
    }

    public class MediaSettingsDto
    {
        public bool VideoEnabled { get; set; }
        public int MaxSeconds { get; set; }
        public int MaxMegabytes { get; set; }
        public int DailyPerUser { get; set; }
        public int TotalMegabytesPerUser { get; set; }
        public int StorageLimitMegabytes { get; set; }
        public MediaUsageDto Usage { get; set; } = new();
    }

    public class MediaUsageDto
    {
        public bool StoreConfigured { get; set; }
        public int VideoCount { get; set; }
        public long VideoBytes { get; set; }
        public int UploadsLast24Hours { get; set; }
        /// <summary>Son olcum (gorseller dahil); hic olculmediyse null.</summary>
        public long? BucketBytes { get; set; }
        public DateTime? BucketMeasuredAt { get; set; }
        /// <summary>Tavanla karsilastirilan deger: olcum + olcumden sonra gelen videolar.</summary>
        public long EstimatedBytes { get; set; }
        public long LimitBytes { get; set; }
    }
}
