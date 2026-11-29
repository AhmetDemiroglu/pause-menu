using System;

namespace GGHub.Core.Entities
{
    /// <summary>
    /// Gonderi videosu ayarlari ve sinirlari. Admin panelinden yonetilir, TEK satir (Id = 1).
    /// R2'nin ucretsiz 10 GB'i icin sert tavan Cloudflare tarafinda YOK (butce uyarisi yalniz bilgilendirir);
    /// tavan bu satirdir.
    /// </summary>
    public class MediaSettings
    {
        public int Id { get; set; } = 1;

        public bool VideoEnabled { get; set; }
        public int VideoMaxSeconds { get; set; } = 30;
        public long VideoMaxBytes { get; set; } = 15 * 1024 * 1024;
        public int VideoDailyPerUser { get; set; } = 3;
        public long VideoTotalBytesPerUser { get; set; } = 200L * 1024 * 1024;

        /// <summary>Bucket toplami bu degere yaklasinca yeni video kabul edilmez.</summary>
        public long StorageLimitBytes { get; set; } = 9_000_000_000;

        /// <summary>Son olculen bucket toplami (gorseller dahil) ve olcum zamani.</summary>
        public long? BucketBytes { get; set; }
        public DateTime? BucketMeasuredAt { get; set; }

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
