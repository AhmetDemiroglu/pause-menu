namespace GGHub.Core.Entities
{
    public enum StoryKind
    {
        /// <summary>Oyun cikisina geri sayim. Hedef tarih okurken cozulur (StoryRelease).</summary>
        Countdown = 1,

        /// <summary>Serbest paylasim: duyuru, haber. Yayin suresi ExpiresAt ile biter.</summary>
        Free = 2,
    }

    public enum StoryStatus
    {
        Draft = 0,
        Published = 1,

        /// <summary>Elle yayindan kaldirildi. Arsivde durur, yeniden yayina alinabilir.</summary>
        Unpublished = 2,
    }

    /// <summary>Faz 2 icin simdiden var: kullanici hikayeleri yalniz takipcilere gider.</summary>
    public enum StoryAudience
    {
        Public = 0,
        Followers = 1,
    }

    /// <summary>
    /// Istemciler tanimadigi turu ATLAR (eski mobil surum ileride gelecek videoyu gorsel diye cizmesin).
    /// </summary>
    public enum StoryMediaType
    {
        Image = 0,
        Video = 1,
    }

    public enum StoryVisibility
    {
        Off = 0,
        AdminsOnly = 1,
        Everyone = 2,
    }

    /// <summary>
    /// Ana sayfadaki hikaye. Faz 1'de yalniz admin paylasir (IsOfficial = true, Audience = Public).
    ///
    /// Gorsel ve yazilar yayin aninda TEK gorsele basilir (MediaUrl): web ve mobil ayni fontlari
    /// yuklemedigi icin canli yazi iki tarafta farkli kirilirdi. Yalniz geri sayim canli cizilir;
    /// yeri 9:16 sahneye gore normalize saklanir. Duzenleme icin katmanlar LayersJson'da durur.
    ///
    /// Arsiv ayri bir durum degildir: yayinlanmis ama artik aktif olmayan her hikaye arsivdir
    /// (StoryRelease.IsActive). Bu yuzden zamanlanmis temizlik isi yok.
    /// </summary>
    public class Story
    {
        public int Id { get; set; }

        public int OwnerUserId { get; set; }
        public User Owner { get; set; } = null!;

        public bool IsOfficial { get; set; } = true;
        public StoryAudience Audience { get; set; } = StoryAudience.Public;

        public StoryKind Kind { get; set; }
        public StoryStatus Status { get; set; } = StoryStatus.Draft;
        public StoryMediaType MediaType { get; set; } = StoryMediaType.Image;

        // ------------------------------------------------------------ geri sayim

        public int? GameId { get; set; }
        public Game? Game { get; set; }

        /// <summary>
        /// Oyunun sistemde tam tarihi yokken kullanilir. Sistem tarihi gelince devre disi kalir:
        /// tarih KOPYALANMAZ, katalog guncellenince geri sayim da degisir.
        /// </summary>
        public DateOnly? ManualReleaseDate { get; set; }

        /// <summary>Istege bagli cikis saati (Turkiye saati). Bos ise 00:00.</summary>
        public TimeOnly? ReleaseTime { get; set; }

        /// <summary>Geri sayim bittikten sonra "cikti" haliyle kac saat daha kalir. 0 = hemen kalkar.</summary>
        public int KeepAfterReleaseHours { get; set; }

        public double CountdownX { get; set; } = 0.5;
        public double CountdownY { get; set; } = 0.62;
        public double CountdownScale { get; set; } = 1;
        public double CountdownRotation { get; set; }
        public string CountdownStyle { get; set; } = "glass";
        public string CountdownAccent { get; set; } = "pink";
        public bool CountdownShowLabel { get; set; } = true;

        /// <summary>
        /// Admin sayaci kapatti: hikaye oyunla birlikte durur, sayac hic cizilmez. Yayin omru
        /// degismez (kesin tarih varsa cikista kalkar, yoksa durur).
        /// </summary>
        public bool CountdownHidden { get; set; }

        /// <summary>
        /// Admin, oyunun o anki sistem tarihini ("yyyy-MM-dd") kesin saymadi. Katalog tarihi
        /// degistirince isaret kendiliginden gecersiz olur ve sayac yeni tarihle baslar
        /// (StoryRelease.IsTentative).
        /// </summary>
        public string? UnconfirmedRelease { get; set; }

        // ------------------------------------------------------------ medya

        /// <summary>Basilmis 9:16 gorsel (arka plan + yazilar). Taslakta bos olabilir.</summary>
        public string? MediaUrl { get; set; }

        /// <summary>Yuklenen ozgun arka plan. Yeniden duzenlemede kullanilir.</summary>
        public string? BackgroundUrl { get; set; }

        /// <summary>Dairede gorunen kucuk gorsel. Bos ise oyun gorseli.</summary>
        public string? RingImageUrl { get; set; }

        /// <summary>Duzenleyici durumu (katmanlar, arka plan yerlesimi). Yalniz admin uclarinda doner.</summary>
        public string? LayersJson { get; set; }

        // ------------------------------------------------------------ baglanti

        public string? LinkUrl { get; set; }
        public string? LinkLabel { get; set; }

        /// <summary>Geri sayimda: baglanti oyunun sayfasina gider.</summary>
        public bool LinkToGame { get; set; }

        // ------------------------------------------------------------ yayin

        /// <summary>Izleyicide ekranda kalma suresi.</summary>
        public int DurationSeconds { get; set; } = 20;

        /// <summary>"tr" | "en" | null (herkes). Yazilar gorsele basili oldugu icin dil hedefi hikaye bazinda.</summary>
        public string? Language { get; set; }

        /// <summary>Gelecekteyse zamanlanmis. Yeniden yayinda guncellenir: "izlendi" bu ana gore sifirlanir.</summary>
        public DateTime? PublishedAt { get; set; }

        /// <summary>Serbest hikayede yayin sonu. Geri sayimda bos: bitis cikis tarihidir.</summary>
        public DateTime? ExpiresAt { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

        public ICollection<StoryView> Views { get; set; } = new List<StoryView>();
    }

    /// <summary>
    /// Bir uyenin bir hikayeyi izlemesi. Kisi basina tek satir: sayi tekil izleyicidir.
    /// "Izlendi" = LastViewedAt >= Story.PublishedAt; yeniden yayinda daire yeniden yanar.
    /// </summary>
    public class StoryView
    {
        public int StoryId { get; set; }
        public Story Story { get; set; } = null!;

        public int UserId { get; set; }
        public User User { get; set; } = null!;

        public DateTime FirstViewedAt { get; set; } = DateTime.UtcNow;
        public DateTime LastViewedAt { get; set; } = DateTime.UtcNow;
    }

    /// <summary>Hikaye ayarlari. TEK satir (Id = 1), admin panelinden yonetilir.</summary>
    public class StorySettings
    {
        public int Id { get; set; } = 1;

        /// <summary>Varsayilan AdminsOnly: ozellik once yalniz adminlere gorunur, hazir olunca acilir.</summary>
        public StoryVisibility Visibility { get; set; } = StoryVisibility.AdminsOnly;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
