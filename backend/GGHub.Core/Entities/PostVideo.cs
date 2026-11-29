using System;
using GGHub.Core.Enums;

namespace GGHub.Core.Entities
{
    /// <summary>
    /// Video yuklemelerinin DEFTERI. Yukleme gonderiden once baslar (dosya dogrudan R2'ye gider), gonderi
    /// silinince ise satir kalir ve PostId bosalir: dosyanin silinmesi, kota ve toplam depolama hesabi
    /// cascade'e guvenmeden buradan yurur. Gonderi basina en fazla bir video.
    ///
    /// Adres degil NESNE ANAHTARI saklanir; alan adi degisirse satirlar guncellenmek zorunda kalmaz.
    /// </summary>
    public class PostVideo
    {
        public int Id { get; set; }

        public int UserId { get; set; }

        public int? PostId { get; set; }
        public Post? Post { get; set; }

        public PostVideoStatus Status { get; set; }

        /// <summary>Istemcinin yazdigi gecici nesne (uploads/...). Yayinlanan dosya degildir.</summary>
        public string StagingKey { get; set; } = string.Empty;

        /// <summary>Dogrulamadan sonraki kalici nesne (videos/...).</summary>
        public string? ObjectKey { get; set; }

        /// <summary>Kapak gorseli (posts/{userId}-...webp).</summary>
        public string? PosterKey { get; set; }

        /// <summary>Dondurme uygulanmis gosterim olcusu.</summary>
        public int Width { get; set; }
        public int Height { get; set; }
        public int DurationMs { get; set; }

        /// <summary>Pending'de istemcinin bildirdigi (kota rezervi), sonrasinda olculen boyut.</summary>
        public long SizeBytes { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime? CompletedAt { get; set; }
        public DateTime? AttachedAt { get; set; }
        public DateTime? DeletedAt { get; set; }
    }
}
