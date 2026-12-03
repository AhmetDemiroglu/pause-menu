using System;
using System.Collections.Generic;

namespace GGHub.Application.Dtos
{
    // ------------------------------------------------------------------ izleyici

    /// <summary>
    /// Ana sayfa hikaye sirasi. Daireleri SUNUCU kurar: istemci gruplama kurali bilmez, faz 2'de
    /// kullanici daireleri ayni sozlesmeyle gelir (yeni mobil surum gerekmez).
    /// </summary>
    public class StoryFeedDto
    {
        /// <summary>Istemci saati kayiksa geri sayim da kayar; fark bununla duzeltilir.</summary>
        public DateTime ServerTime { get; set; }

        public List<StoryRingDto> Rings { get; set; } = new();

        /// <summary>Giris yapmis izleyicinin bu yayinda izledigi hikayeler. Anonimde bos.</summary>
        public List<int> SeenIds { get; set; } = new();
    }

    public class StoryRingDto
    {
        /// <summary>"official" | "game-{id}" | ileride "user-{id}".</summary>
        public string Id { get; set; } = string.Empty;

        /// <summary>"official" | "game" | ileride "user". Bilinmeyen tur genel daire olarak cizilir.</summary>
        public string Kind { get; set; } = "official";

        public string? Title { get; set; }

        /// <summary>Bos ise istemci marka logosunu cizer.</summary>
        public string? ImageUrl { get; set; }

        /// <summary>Dairenin en yakin geri sayim hedefi (rozet icin). Yalniz gorunen sayaclardan. Yoksa null.</summary>
        public DateTime? TargetUtc { get; set; }

        /// <summary>
        /// Kesin tarih yokken bilinen cikis yili (rozette "2027"). TargetUtc doluysa null.
        /// Eski istemciler bu alani tanimaz, rozetsiz cizer.
        /// </summary>
        public int? ReleaseYear { get; set; }

        public List<StoryItemDto> Items { get; set; } = new();
    }

    public class StoryItemDto
    {
        public int Id { get; set; }

        /// <summary>"countdown" | "free". Istemci tanimadigi turu atlar.</summary>
        public string Kind { get; set; } = "free";

        /// <summary>"image" | ileride "video". Istemci tanimadigi turu atlar.</summary>
        public string MediaType { get; set; } = "image";

        public string MediaUrl { get; set; } = string.Empty;
        public int DurationSeconds { get; set; }
        public DateTime PublishedAt { get; set; }

        /// <summary>Canli sayac. YALNIZ kesin hedef varken dolu: eski istemciler hedefi dogrudan cozer.</summary>
        public StoryCountdownDto? Countdown { get; set; }

        /// <summary>
        /// Kesin tarih yokken sayacin yeri: istemci "tarih bekleniyor" plakasini cizer. Countdown ile
        /// ikisi birden dolu olmaz. Eski istemciler (mobil 2.5.0) bu alani tanimaz, sayacsiz cizer;
        /// hedefsiz bir Countdown gonderilseydi "CIKTI" yazarlardi.
        /// </summary>
        public StoryPendingCountdownDto? CountdownPending { get; set; }

        public StoryLinkDto? Link { get; set; }
    }

    /// <summary>Sayacin sahnedeki yeri ve gorunumu. Canli sayac ve "tarih bekleniyor" plakasi ayni yere cizilir.</summary>
    public class StoryCountdownLayoutDto
    {
        /// <summary>Merkez noktasi, 9:16 sahneye gore 0..1.</summary>
        public double X { get; set; }
        public double Y { get; set; }
        public double Scale { get; set; }
        public double Rotation { get; set; }

        /// <summary>"glass" | "neon" | "minimal". Istemci tanimadiginda "glass" cizer.</summary>
        public string Style { get; set; } = "glass";
        public string Accent { get; set; } = "pink";
        public bool ShowLabel { get; set; }
        public string? GameName { get; set; }
    }

    public class StoryCountdownDto : StoryCountdownLayoutDto
    {
        public DateTime TargetUtc { get; set; }
    }

    public class StoryPendingCountdownDto : StoryCountdownLayoutDto
    {
        /// <summary>Yalniz yil biliniyorsa o yil. Hic bilgi yoksa null.</summary>
        public int? Year { get; set; }
    }

    public class StoryLinkDto
    {
        /// <summary>"game" | "internal" | "external". game ve internal uygulama ici yoldur.</summary>
        public string Kind { get; set; } = "external";
        public string Url { get; set; } = string.Empty;

        /// <summary>Bos ise istemci varsayilan metni yazar.</summary>
        public string? Label { get; set; }
    }

    public class StoryViewsRequest
    {
        public List<int> Ids { get; set; } = new();
    }

    // ------------------------------------------------------------------ admin

    public class StoryGameDto
    {
        public int Id { get; set; }
        public string Slug { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? Released { get; set; }
        public string? BackgroundImage { get; set; }
        public string? CoverImage { get; set; }
    }

    public class StoryAdminDto
    {
        public int Id { get; set; }
        public string Kind { get; set; } = "free";

        /// <summary>"draft" | "scheduled" | "live" | "archived".</summary>
        public string State { get; set; } = "draft";

        /// <summary>Arsiv nedeni: "expired" | "released" | "unpublished" | "noDate".</summary>
        public string? ArchiveReason { get; set; }

        public string? MediaUrl { get; set; }
        public string? BackgroundUrl { get; set; }
        public string? RingImageUrl { get; set; }

        /// <summary>Yalniz tekil okumada dolu.</summary>
        public string? LayersJson { get; set; }

        public StoryGameDto? Game { get; set; }

        /// <summary>"yyyy-MM-dd".</summary>
        public string? ManualReleaseDate { get; set; }

        /// <summary>"HH:mm", Turkiye saati.</summary>
        public string? ReleaseTime { get; set; }

        /// <summary>true: kesin tarih katalogdan geliyor ve kendiliginden guncellenir.</summary>
        public bool UsesSystemDate { get; set; }

        /// <summary>Kesin hedef. Tarih beklenirken null.</summary>
        public DateTime? TargetUtc { get; set; }

        /// <summary>Geri sayimda kesin tarih yok: sayac "tarih bekleniyor" der, hikaye durur.</summary>
        public bool DatePending { get; set; }

        /// <summary>Sistem tarihi kesin degilse yili (yalniz yil duyurusu ya da admin isareti).</summary>
        public int? TentativeYear { get; set; }

        public bool CountdownHidden { get; set; }

        /// <summary>Admin'in "kesin degil" dedigi sistem tarihi. Katalog degistirince gecersiz kalir.</summary>
        public string? UnconfirmedRelease { get; set; }
        public int KeepAfterReleaseHours { get; set; }

        public double CountdownX { get; set; }
        public double CountdownY { get; set; }
        public double CountdownScale { get; set; }
        public double CountdownRotation { get; set; }
        public string CountdownStyle { get; set; } = "glass";
        public string CountdownAccent { get; set; } = "pink";
        public bool CountdownShowLabel { get; set; }

        public string? LinkUrl { get; set; }
        public string? LinkLabel { get; set; }
        public bool LinkToGame { get; set; }

        public int DurationSeconds { get; set; }
        public string? Language { get; set; }
        public DateTime? PublishedAt { get; set; }
        public DateTime? ExpiresAt { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime UpdatedAt { get; set; }

        /// <summary>Tekil uye sayisi. Adminler sayilmaz.</summary>
        public int ViewCount { get; set; }
    }

    public class StoryAdminListDto
    {
        public List<StoryAdminDto> Items { get; set; } = new();
        public int TotalCount { get; set; }
        public int LiveCount { get; set; }
        public int ScheduledCount { get; set; }
        public int DraftCount { get; set; }
        public int ArchivedCount { get; set; }
    }

    public class StorySaveDto
    {
        /// <summary>"countdown" | "free". Olusturulduktan sonra degismez.</summary>
        public string Kind { get; set; } = "free";

        public int? GameId { get; set; }
        public string? ManualReleaseDate { get; set; }
        public string? ReleaseTime { get; set; }
        public int KeepAfterReleaseHours { get; set; }

        public string? MediaUrl { get; set; }
        public string? BackgroundUrl { get; set; }
        public string? RingImageUrl { get; set; }
        public string? LayersJson { get; set; }

        public double CountdownX { get; set; } = 0.5;
        public double CountdownY { get; set; } = 0.62;
        public double CountdownScale { get; set; } = 1;
        public double CountdownRotation { get; set; }
        public string CountdownStyle { get; set; } = "glass";
        public string CountdownAccent { get; set; } = "pink";
        public bool CountdownShowLabel { get; set; } = true;
        public bool CountdownHidden { get; set; }

        /// <summary>"yyyy-MM-dd": oyunun su anki sistem tarihi kesin degil. Bos ise isaret yok.</summary>
        public string? UnconfirmedRelease { get; set; }

        public string? LinkUrl { get; set; }
        public string? LinkLabel { get; set; }
        public bool LinkToGame { get; set; }

        public int DurationSeconds { get; set; } = 20;
        public string? Language { get; set; }
    }

    public class StoryPublishDto
    {
        /// <summary>Bos ise simdi. Gelecekteyse zamanlanir.</summary>
        public DateTime? PublishAt { get; set; }

        /// <summary>Serbest hikayede yayin suresi (saat). ExpiresAt verilmediyse kullanilir; ikisi de bos ise 48.</summary>
        public int? LifetimeHours { get; set; }

        public DateTime? ExpiresAt { get; set; }
    }

    public class StoryViewerDto
    {
        public int UserId { get; set; }
        public string Username { get; set; } = string.Empty;
        public string? FirstName { get; set; }
        public string? ProfileImageUrl { get; set; }
        public DateTime FirstViewedAt { get; set; }
        public DateTime LastViewedAt { get; set; }
    }

    public class StoryViewerListDto
    {
        public List<StoryViewerDto> Items { get; set; } = new();
        public int TotalCount { get; set; }
    }

    public class StorySettingsDto
    {
        /// <summary>"off" | "admins" | "everyone".</summary>
        public string Visibility { get; set; } = "admins";
    }

    public class StoryImageUploadDto
    {
        public string Url { get; set; } = string.Empty;
        public int Width { get; set; }
        public int Height { get; set; }
    }
}
