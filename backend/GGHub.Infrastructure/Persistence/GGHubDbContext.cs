using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using GGHub.Core.Entities;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Persistence
{
    public class GGHubDbContext : DbContext
    {
        public GGHubDbContext(DbContextOptions<GGHubDbContext> options) : base(options)
        {
        }

        public override int SaveChanges(bool acceptAllChangesOnSuccess)
        {
            RefreshGameSearchText();
            return base.SaveChanges(acceptAllChangesOnSuccess);
        }

        public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
        {
            RefreshGameSearchText();
            return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }

        /// <summary>
        /// Oyun eklenince veya adi degisince arama metnini yeniden uretir. Ingest yollari
        /// (RAWG, Steam, IGDB, dedupe) cok; her birine ayri ayri yazmak yerine tek kapi burasi.
        /// Yalniz SearchText'i guncelleyen geri doldurma satirlari (Name degismedi) atlanir:
        /// orada Name bos bir taslak olabilir.
        /// </summary>
        private void RefreshGameSearchText()
        {
            foreach (var entry in ChangeTracker.Entries<Game>())
            {
                var nameChanged = entry.State == EntityState.Added
                    || (entry.State == EntityState.Modified && entry.Property(g => g.Name).IsModified);
                if (!nameChanged) continue;

                entry.Entity.SearchText = GGHub.Core.Specifications.GameSearchKeys.Build(entry.Entity.Name);
            }
        }
        public DbSet<Game> Games { get; set; }
        public DbSet<GameTag> GameTags { get; set; }
        public DbSet<User> Users { get; set; }
        public DbSet<Review> Reviews { get; set; }
        public DbSet<ReviewVote> ReviewVotes { get; set; }
        public DbSet<UserList> UserLists { get; set; }
        public DbSet<UserListGame> UserListGames { get; set; }
        public DbSet<RefreshToken> RefreshTokens { get; set; }
        public DbSet<Follow> Follows { get; set; }
        public DbSet<AuditLog> AuditLogs { get; set; }
        public DbSet<ContentReport> ContentReports { get; set; }
        public DbSet<Notification> Notifications { get; set; }
        public DbSet<UserListFollow> UserListFollows { get; set; }
        public DbSet<Message> Messages { get; set; }
        public DbSet<UserBlock> UserBlocks { get; set; }
        public DbSet<UserListRating> UserListRatings { get; set; }
        public DbSet<UserListComment> UserListComments { get; set; }
        public DbSet<UserListCommentVote> UserListCommentVotes { get; set; }
        public DbSet<ReviewComment> ReviewComments { get; set; }
        public DbSet<ReviewCommentVote> ReviewCommentVotes { get; set; }
        public DbSet<Level> Levels { get; set; }
        public DbSet<Achievement> Achievements { get; set; }
        public DbSet<UserAchievement> UserAchievements { get; set; }
        public DbSet<UserStats> UserStats { get; set; }
        public DbSet<XpTransaction> XpTransactions { get; set; }
        public DbSet<RawgImportCheckpoint> RawgImportCheckpoints { get; set; }
        public DbSet<PushToken> PushTokens { get; set; }
        public DbSet<UserNotificationPreference> UserNotificationPreferences { get; set; }
        public DbSet<GeminiUsage> GeminiUsages { get; set; }
        public DbSet<DownloadPageEvent> DownloadPageEvents { get; set; }
        public DbSet<SiteEvent> SiteEvents { get; set; }
        public DbSet<Post> Posts { get; set; }
        public DbSet<PostLike> PostLikes { get; set; }
        public DbSet<PostImage> PostImages { get; set; }
        public DbSet<PostPoll> PostPolls { get; set; }
        public DbSet<PostVideo> PostVideos { get; set; }
        public DbSet<MediaSettings> MediaSettings { get; set; }
        public DbSet<PostPollOption> PostPollOptions { get; set; }
        public DbSet<PostPollVote> PostPollVotes { get; set; }
        public DbSet<PostMention> PostMentions { get; set; }
        public DbSet<Hashtag> Hashtags { get; set; }
        public DbSet<PostHashtag> PostHashtags { get; set; }
        public DbSet<Story> Stories { get; set; }
        public DbSet<StoryView> StoryViews { get; set; }
        public DbSet<StorySettings> StorySettings { get; set; }
        public DbSet<BirthdayGreeting> BirthdayGreetings { get; set; }
        public DbSet<AiAgentProfile> AiAgentProfiles { get; set; }
        public DbSet<AiAgentTask> AiAgentTasks { get; set; }
        public DbSet<AiSettings> AiSettings { get; set; }
        public DbSet<AiConsentRecord> AiConsentRecords { get; set; }
        public DbSet<AiConversation> AiConversations { get; set; }
        public DbSet<AppReleasePolicy> AppReleasePolicies { get; set; }
        public DbSet<ErrorGroup> ErrorGroups { get; set; }
        public DbSet<ErrorEvent> ErrorEvents { get; set; }
        public DbSet<NewsArticle> NewsArticles { get; set; }
        public DbSet<NewsArticleSource> NewsArticleSources { get; set; }
        public DbSet<NewsFeedState> NewsFeedStates { get; set; }
        public DbSet<NewsRunLease> NewsRunLeases { get; set; }
        public DbSet<NewsSkippedItem> NewsSkippedItems { get; set; }
        public DbSet<NewsPendingItem> NewsPendingItems { get; set; }
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            // Raporlayan istege bagli (misafir geri bildirimi). Hesap silinince raporlari
            // yine silinsin: istege bagli iliskinin varsayilani SetNull/NoAction olurdu.
            modelBuilder.Entity<ContentReport>()
                .HasOne(r => r.ReporterUser)
                .WithMany()
                .HasForeignKey(r => r.ReporterUserId)
                .IsRequired(false)
                .OnDelete(DeleteBehavior.Cascade);

            base.OnModelCreating(modelBuilder);

            modelBuilder.Entity<User>()
                .HasIndex(u => u.Email)
                .IsUnique();

            modelBuilder.Entity<User>()
                .HasIndex(u => u.Username)
                .IsUnique();

            // BILEREK unique DEGIL ve kolon BILEREK required degil.
            // Production'da halihazirda carpisan kullanici adlari var ("ahmetdemiroglu" ve
            // "ahmetdemiroğlu"). Unique bir index acilis migration'inda patlardi; Program.cs
            // Database.Migrate() cagrisini yutulan bir try/catch icinde calistirdigi icin de
            // uygulama sessizce ESKI sema uzerinden hizmet vermeye devam ederdi.
            // Once UsernameNormalizationSeeder backfill + carpisma temizligini yapar; unique
            // kisiti backfill production'da dogrulandiktan SONRA takip eden migration ile gelir.
            modelBuilder.Entity<User>()
                .HasIndex(u => u.UsernameNormalized)
                .HasDatabaseName("IX_Users_UsernameNormalized");

            // Filtered unique indexes: allow many NULLs but enforce one user per external provider id.
            modelBuilder.Entity<User>()
                .HasIndex(u => u.GoogleId)
                .IsUnique()
                .HasFilter("\"GoogleId\" IS NOT NULL");

            modelBuilder.Entity<User>()
                .HasIndex(u => u.AppleId)
                .IsUnique()
                .HasFilter("\"AppleId\" IS NOT NULL");

            // Push ana salteri VARSAYILAN ACIK olmali; DB varsayilani acikca veriliyor.
            // Aksi halde EF kolonu "default false" ile ekliyor (C# tarafindaki `= true`
            // baslatici SQL varsayilanina yansimaz) ve migration MEVCUT TUM kullanicilarin
            // push'unu kapatirdi.
            //
            // UserNotificationPreference.Enabled'a AYNI SEY YAPILMADI, bilerek: bool bir
            // kolonda store varsayilani varsa EF, deger CLR varsayilanina (false) esit oldugunda
            // onu INSERT'e hic koymaz ve DB varsayilani (true) kazanir. Yani "bu bildirimi
            // kapat" ilk kez kaydedilirken satir sessizce ACIK olarak yazilirdi. O tabloda
            // deger her zaman acikca yaziliyor ve tablo yeni oldugu icin varsayilana ihtiyac yok.
            modelBuilder.Entity<User>()
                .Property(u => u.PushNotificationsEnabled)
                .HasDefaultValue(true);

            // AI etkilesimi varsayilan KAPALI (29 Eyl 2026, Apple 5.1.2(i)): yalnizca acik riza
            // ile acilir. Store varsayilani CLR varsayilaniyla (false) ayni oldugu icin bool
            // tuzagi yok; ham SQL ile acilan satirlar da kapali baslar.
            modelBuilder.Entity<User>()
                .Property(u => u.AllowAiInteraction)
                .HasDefaultValue(false);

            modelBuilder.Entity<User>()
                .Property(u => u.AiConsentVersion)
                .HasMaxLength(16);

            // Bot kumesi kucuk (~10); AiAgentDirectory her 5 dk bu indeksle okur.
            modelBuilder.Entity<User>()
                .HasIndex(u => u.IsAiAgent)
                .HasFilter("\"IsAiAgent\" = TRUE")
                .HasDatabaseName("IX_Users_IsAiAgent");

            modelBuilder.Entity<UserListRating>()
                .HasKey(r => new { r.UserId, r.UserListId });

            modelBuilder.Entity<UserListCommentVote>()
                .HasKey(v => new { v.UserId, v.UserListCommentId });

            // Cascade (eskiden ClientSetNull'du): DeleteCommentAsync yorumu FindAsync ile cekiyor,
            // Replies'i Include ETMIYOR. ClientSetNull'da EF yuklenmemis cocuklarin FK'sini
            // null'layamiyor, yaniti olan yorum silinince Postgres FK ihlali atiyordu (prod'da
            // DELETE api/userlistcomments/{id} -> 500). ReviewComment ile ayni cozum: silmeyi
            // Postgres ustlenir, yanit zinciri yorumla birlikte gider.
            modelBuilder.Entity<UserListComment>()
                .HasOne(c => c.ParentComment)
                .WithMany(c => c.Replies)
                .HasForeignKey(c => c.ParentCommentId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<ReviewCommentVote>()
                .HasKey(v => new { v.UserId, v.ReviewCommentId });

            // Sebep: DeleteCommentAsync yorumu FindAsync ile cekiyor, Replies'i Include ETMIYOR.
            // ClientSetNull'da EF yuklenmemis cocuklarin FK'sini null'layamaz ve yaniti olan bir
            // yorum silinmeye calisilinca DbUpdateException firlatir (referanstaki gizli hata).
            // Cascade'de silmeyi Postgres ustleniyor; cok seviyeli self-referencing cascade'i
            // sorunsuz isliyor, yaniti olan yorum da temiz siliniyor.
            modelBuilder.Entity<ReviewComment>()
                .HasOne(c => c.ParentComment)
                .WithMany(c => c.Replies)
                .HasForeignKey(c => c.ParentCommentId)
                .OnDelete(DeleteBehavior.Cascade);

            // Koklerin sayfalanmasi icin (ReviewId + ParentCommentId == null sorgusu).
            modelBuilder.Entity<ReviewComment>()
                .HasIndex(c => new { c.ReviewId, c.ParentCommentId })
                .HasDatabaseName("IX_ReviewComments_ReviewId_ParentCommentId");

            modelBuilder.Entity<UserListGame>()
                .HasKey(ulg => new { ulg.UserListId, ulg.GameId });

            modelBuilder.Entity<Review>()
                .HasIndex(r => new { r.UserId, r.GameId })
                .IsUnique();

            // Akis aday sorgusu (ActivityService.BuildReviewCandidatesAsync): yazar kumesi
            // suzgeci + CreatedAt sirali sayfa. (UserId, GameId) index'i siralamaya yardim etmiyordu.
            modelBuilder.Entity<Review>()
                .HasIndex(r => new { r.UserId, r.CreatedAt })
                .HasDatabaseName("IX_Reviews_UserId_CreatedAt");

            // AuthService.RefreshTokenAsync her yenilemede Token ile arar. Index yokken bu arama
            // tam tablo taramasiydi ve tablo her giris/yenilemede buyuyordu (iptal edilen satir
            // silinmiyordu; artik DownloadEventRetentionJob buduyor), yani yenileme zamanla
            // yavasliyordu. Unique DEGIL, bilerek: Migrate() Program.cs'te yutulan bir try/catch
            // icinde calisiyor; olasi bir cift kayit acilista migration'i patlatmasin.
            modelBuilder.Entity<RefreshToken>()
                .HasIndex(rt => rt.Token)
                .HasDatabaseName("IX_RefreshTokens_Token");
            modelBuilder.Entity<RefreshToken>()
                .Property(rt => rt.ReplacedByToken)
                .HasMaxLength(128);

            // NOT (Kesfet zevk grafigi icin): "su oyunlari iceren listeler" ve
            // "su oyunlar hakkindaki incelemeler" sorgulari GameId uzerinden ters
            // okuma yapiyor. Ikisinin de indeksi ZATEN VAR: EF her FK kolonuna
            // otomatik index aciyor (IX_UserListGames_GameId, IX_Reviews_GameId).
            // Elle yeniden tanimlamaya gerek yok, sadece snapshot'i kirletir.
            modelBuilder.Entity<Follow>(entity =>
            {
                entity.HasKey(k => new { k.FollowerId, k.FolloweeId });

                entity.HasOne(d => d.Follower)
                    .WithMany(p => p.Following)
                    .HasForeignKey(d => d.FollowerId)
                    .OnDelete(DeleteBehavior.Restrict); 

                entity.HasOne(d => d.Followee)
                    .WithMany(p => p.Followers)
                    .HasForeignKey(d => d.FolloweeId)
                    .OnDelete(DeleteBehavior.Restrict);
            });
            modelBuilder.Entity<UserListFollow>(entity =>
            {
                entity.HasKey(k => new { k.FollowerUserId, k.FollowedListId });

                entity.HasOne(d => d.FollowerUser)
                    .WithMany(p => p.FollowedLists)
                    .HasForeignKey(d => d.FollowerUserId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(d => d.FollowedList)
                    .WithMany(p => p.Followers)
                    .HasForeignKey(d => d.FollowedListId)
                    .OnDelete(DeleteBehavior.Restrict);
            });
            modelBuilder.Entity<Message>(entity =>
            {
                entity.HasOne(d => d.Sender)
                    .WithMany(p => p.MessagesSent)
                    .HasForeignKey(d => d.SenderId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(d => d.Recipient)
                    .WithMany(p => p.MessagesReceived)
                    .HasForeignKey(d => d.RecipientId)
                    .OnDelete(DeleteBehavior.Restrict);

                // Unread count sorgusu için (RecipientId + ReadAt + RecipientDeleted)
                entity.HasIndex(m => new { m.RecipientId, m.ReadAt, m.RecipientDeleted })
                    .HasDatabaseName("IX_Messages_RecipientId_ReadAt_RecipientDeleted");

                // Conversations sorgusu için (SenderId + RecipientId + SentAt)
                entity.HasIndex(m => new { m.SenderId, m.RecipientId, m.SentAt })
                    .HasDatabaseName("IX_Messages_SenderId_RecipientId_SentAt");
            });
            modelBuilder.Entity<UserBlock>(entity =>
            {
                entity.HasKey(k => new { k.BlockerId, k.BlockedId });

                entity.HasOne(d => d.Blocker)
                    .WithMany(p => p.BlockedUsers)
                    .HasForeignKey(d => d.BlockerId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(d => d.Blocked)
                    .WithMany(p => p.BlockedByUsers)
                    .HasForeignKey(d => d.BlockedId)
                    .OnDelete(DeleteBehavior.Restrict);
            });
            // Notification unread count ve listeleme sorguları için indeksler
            modelBuilder.Entity<Notification>(entity =>
            {
                entity.HasIndex(n => new { n.RecipientUserId, n.IsRead })
                    .HasDatabaseName("IX_Notifications_RecipientUserId_IsRead");

                entity.HasIndex(n => new { n.RecipientUserId, n.CreatedAt })
                    .HasDatabaseName("IX_Notifications_RecipientUserId_CreatedAt");

                // Users'a ikinci FK (RecipientUserId'nin yanina Actor). Ayni tabloya iki
                // iliski oldugu icin konvansiyon yetmez, ACIKCA tanimlanmali.
                // SetNull: aktor hesabi silinirse bildirim satiri kalir, yalnizca aktor bilgisi
                // dusar (istemci Actor == null halini zaten metne duserek karsiliyor).
                entity.HasOne(n => n.Actor)
                    .WithMany()
                    .HasForeignKey(n => n.ActorUserId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            // Follow FolloweeId indeksi (takipçi sayısı sorguları için)
            modelBuilder.Entity<Follow>()
                .HasIndex(f => f.FolloweeId)
                .HasDatabaseName("IX_Follows_FolloweeId");

            modelBuilder.Entity<UserStats>()
                .HasOne(us => us.User)
                .WithOne(u => u.Stats)
                .HasForeignKey<UserStats>(us => us.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<UserAchievement>()
                .HasKey(ua => new { ua.UserId, ua.AchievementId });

            // Gamification 2.0: XP defteri. (UserId, DedupeKey) ayni olayin ikinci kez XP
            // kazandirmasini veritabani seviyesinde imkansiz kilar; (UserId, CreatedAt) gunluk
            // tavan sayimi ve gecmis listesi, (CreatedAt) haftalik liderlik icin.
            modelBuilder.Entity<XpTransaction>(entity =>
            {
                entity.Property(x => x.Reason).HasMaxLength(32);
                entity.Property(x => x.DedupeKey).HasMaxLength(96);
                entity.HasIndex(x => new { x.UserId, x.DedupeKey }).IsUnique();
                entity.HasIndex(x => new { x.UserId, x.CreatedAt });
                entity.HasIndex(x => x.CreatedAt);
                entity.HasOne(x => x.User)
                    .WithMany()
                    .HasForeignKey(x => x.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<Achievement>(entity =>
            {
                entity.Property(a => a.Code).HasMaxLength(48);
                entity.Property(a => a.Family).HasMaxLength(32);
                entity.Property(a => a.Category).HasMaxLength(32);
                entity.Property(a => a.Metric).HasMaxLength(32);
                entity.HasIndex(a => a.Code).IsUnique();
            });

            // RawgImportCheckpoint: unique strategy key
            modelBuilder.Entity<RawgImportCheckpoint>()
                .HasIndex(c => c.StrategyKey)
                .IsUnique()
                .HasDatabaseName("IX_RawgImportCheckpoints_StrategyKey");

            // Game: unique RawgId for duplicate protection
            modelBuilder.Entity<Game>()
                .HasIndex(g => g.RawgId)
                .IsUnique()
                .HasDatabaseName("IX_Games_RawgId");

            // Game: Steam appid baglantisi (Steam kaynakli oyunlar + RAWG satirina sonradan
            // baglanan appid'ler). Partial unique: NULL'lar index'e girmez.
            modelBuilder.Entity<Game>()
                .HasIndex(g => g.SteamAppId)
                .IsUnique()
                .HasFilter("\"SteamAppId\" IS NOT NULL")
                .HasDatabaseName("IX_Games_SteamAppId");

            // Game: IGDB baglantisi (konsol ozel yapimlarin kaynagi). Partial unique.
            modelBuilder.Entity<Game>()
                .HasIndex(g => g.IgdbId)
                .IsUnique()
                .HasFilter("\"IgdbId\" IS NOT NULL")
                .HasDatabaseName("IX_Games_IgdbId");

            // Game: index for import queries
            modelBuilder.Entity<Game>()
                .HasIndex(g => g.ImportSource)
                .HasDatabaseName("IX_Games_ImportSource");

            // MetacriticSyncJob kuyrugu. Bu index yokken sorgu Seq Scan + sort yapiyordu
            // (olculdu: Buffers shared hit=1797, ~12 ms) ve job dakikada bir bunu tekrarliyordu.
            // Partial: puani zaten olan ~8 bin satir index'e hic girmiyor.
            modelBuilder.Entity<Game>()
                .HasIndex(g => new { g.MetacriticUrl, g.LastSyncedAt })
                .HasFilter("\"Metacritic\" IS NULL")
                .HasDatabaseName("IX_Games_MetacriticQueue");

            // GameDetailBackfillJob kuyrugu. Partial index is bittikce kuculur: her islenen oyun
            // DetailSyncedAt aldigi icin index'ten dusuyor, sonunda bosalıyor.
            modelBuilder.Entity<Game>()
                .HasIndex(g => new { g.DetailSyncedAt, g.RawgAdded })
                .HasFilter("\"DetailSyncedAt\" IS NULL")
                .HasDatabaseName("IX_Games_DetailBackfillQueue");

            // GameTagSyncJob kuyrugu: IGDB'ye bagli ama etiketi hic cekilmemis (veya eski) satirlar.
            // Partial: IgdbId olmayan satirlar (katalogun buyuk kismi) index'e girmez.
            modelBuilder.Entity<Game>()
                .HasIndex(g => new { g.TagsSyncedAt, g.RawgAdded })
                .HasFilter("\"IgdbId\" IS NOT NULL")
                .HasDatabaseName("IX_Games_TagSyncQueue");

            // GameTag: oyun basina slug tekil (iki kaynak ayni etiketi verirse tek satir).
            // Slug index'i benzer oyunlar aday sorgusunun ("bu etiketleri tasiyan oyunlar")
            // ve etiket yayginligi (IDF) hesabinin dayanagi.
            modelBuilder.Entity<GameTag>(entity =>
            {
                entity.Property(t => t.Slug).HasMaxLength(120).IsRequired();
                entity.Property(t => t.Name).HasMaxLength(160).IsRequired();
                entity.Property(t => t.Source).HasMaxLength(16).IsRequired();
                entity.HasOne(t => t.Game)
                    .WithMany(g => g.Tags)
                    .HasForeignKey(t => t.GameId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasIndex(t => new { t.GameId, t.Slug })
                    .IsUnique()
                    .HasDatabaseName("IX_GameTags_GameId_Slug");
                entity.HasIndex(t => t.Slug)
                    .HasDatabaseName("IX_GameTags_Slug");
            });

            // GeminiUsage: (gun, kaynak, model) satir kimligi. Unique index ON CONFLICT upsert'inin dayanagi.
            // Kaynak ve model sonradan geldi (AI botlari, Eyl 2026): her kaynagin kendi TL tavani var
            // ve ucretsiz Gemma cagrilari 0 USD ile ama token'lariyla ayri satira yazilir.
            modelBuilder.Entity<GeminiUsage>(entity =>
            {
                entity.HasIndex(u => new { u.PeriodKey, u.Source, u.Model })
                    .IsUnique()
                    .HasDatabaseName("IX_GeminiUsages_PeriodKey_Source_Model");

                // Varsayilanlar MEVCUT satirlar icin: kaynak/model ayrimindan onceki tum harcama
                // ceviriydi ve gemini-3.1-flash-lite ile yapildi.
                entity.Property(u => u.Source).HasMaxLength(16).HasDefaultValue("translation");
                entity.Property(u => u.Model).HasMaxLength(48).HasDefaultValue("gemini-3.1-flash-lite");

                // "2026-07-16" = 10 karakter. Defter GUNLUK satir tutuyor; aylik harcama o ayin
                // gunlerinin toplami. Gunluk kirilim sart cunku Gemini ucretsiz katmani GUNLUK
                // istek sayisiyla sinirli ve botun siteye pay birakmasi gerekiyor.
                entity.Property(u => u.PeriodKey).HasMaxLength(10);

                // Cagri basina maliyet ~0.0009 USD; iki ondalik basamak bunu sifira yuvarlardi.
                entity.Property(u => u.SpentUsd).HasPrecision(18, 8);
            });

            modelBuilder.Entity<AiAgentProfile>(entity =>
            {
                entity.HasKey(p => p.UserId);
                entity.HasOne(p => p.User)
                    .WithOne()
                    .HasForeignKey<AiAgentProfile>(p => p.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.Property(p => p.PersonaKey).HasMaxLength(32).IsRequired();
                entity.HasIndex(p => p.PersonaKey).IsUnique().HasDatabaseName("IX_AiAgentProfiles_PersonaKey");
                entity.Property(p => p.Persona).HasMaxLength(2000).IsRequired();
                entity.Property(p => p.FavoriteGenres).HasMaxLength(200);
                entity.Property(p => p.Language).HasMaxLength(8).IsRequired();
            });

            modelBuilder.Entity<AiAgentTask>(entity =>
            {
                entity.HasOne(t => t.AgentUser)
                    .WithMany()
                    .HasForeignKey(t => t.AgentUserId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.Property(t => t.Model).HasMaxLength(48);
                entity.Property(t => t.ResultSummary).HasMaxLength(300);
                entity.Property(t => t.Error).HasMaxLength(500);

                // Motorun kuyruk sorgusu: bekleyen ve zamani gelmis gorevler.
                entity.HasIndex(t => new { t.Status, t.ScheduledAt })
                    .HasDatabaseName("IX_AiAgentTasks_Status_ScheduledAt");
                // Bot basina gunluk kota sayimi.
                entity.HasIndex(t => new { t.AgentUserId, t.CreatedAt })
                    .HasDatabaseName("IX_AiAgentTasks_AgentUserId_CreatedAt");
                // Kullanici basina tavanlar (haftalik hos geldin DM'i vb.).
                entity.HasIndex(t => new { t.TargetUserId, t.Type, t.CreatedAt })
                    .HasDatabaseName("IX_AiAgentTasks_TargetUserId_Type_CreatedAt")
                    .HasFilter("\"TargetUserId\" IS NOT NULL");
            });

            // Riza gunlugu: yalnizca eklenir. Kullanici basina zaman sirali okunur.
            modelBuilder.Entity<AiConsentRecord>(entity =>
            {
                entity.HasOne(r => r.User)
                    .WithMany()
                    .HasForeignKey(r => r.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.Property(r => r.TextVersion).HasMaxLength(16).IsRequired();
                entity.Property(r => r.Source).HasMaxLength(16).IsRequired();
                entity.HasIndex(r => new { r.UserId, r.CreatedAt })
                    .HasDatabaseName("IX_AiConsentRecords_UserId_CreatedAt");
            });

            // Bot sohbet sahnesi. Kok gonderi silinirse sahne de gider.
            modelBuilder.Entity<AiConversation>(entity =>
            {
                entity.HasOne(c => c.RootPost)
                    .WithMany()
                    .HasForeignKey(c => c.RootPostId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasIndex(c => c.RootPostId).IsUnique()
                    .HasDatabaseName("IX_AiConversations_RootPostId");
                entity.HasIndex(c => new { c.Status, c.CreatedAt })
                    .HasDatabaseName("IX_AiConversations_Status_CreatedAt");
                entity.Property(c => c.ParticipantIds).HasMaxLength(200).IsRequired();
                entity.Property(c => c.Brief).HasMaxLength(2000).IsRequired();
                entity.Property(c => c.StancesJson).HasMaxLength(4000);
            });

            modelBuilder.Entity<AiSettings>(entity =>
            {
                entity.Property(s => s.Id).ValueGeneratedNever();
                entity.Property(s => s.GenerationPaused).HasDefaultValue(false);
                entity.Property(s => s.TotalMonthlyBudgetTry).HasPrecision(12, 2);
                entity.Property(s => s.TotalDailyBudgetTry).HasPrecision(12, 2);
                entity.Property(s => s.TranslationMonthlyBudgetTry).HasPrecision(12, 2);
                entity.Property(s => s.AgentMonthlyBudgetTry).HasPrecision(12, 2);
                entity.Property(s => s.UsdToTryRate).HasPrecision(12, 4);
                entity.Property(s => s.PrimaryModel).HasMaxLength(48);
                entity.Property(s => s.FallbackModel).HasMaxLength(48);
            });

            // AppReleasePolicy: tek satir (Id = 1), mobil surum/bakim politikasi.
            modelBuilder.Entity<AppReleasePolicy>(entity =>
            {
                entity.Property(p => p.Id).ValueGeneratedNever();
                entity.Property(p => p.MaintenanceMessageTr).HasMaxLength(500);
                entity.Property(p => p.MaintenanceMessageEn).HasMaxLength(500);
                entity.Property(p => p.IosMinVersion).HasMaxLength(20);
                entity.Property(p => p.IosRecommendedVersion).HasMaxLength(20);
                entity.Property(p => p.AndroidMinVersion).HasMaxLength(20);
                entity.Property(p => p.AndroidRecommendedVersion).HasMaxLength(20);
                entity.Property(p => p.IosStoreUrl).HasMaxLength(300);
                entity.Property(p => p.AndroidStoreUrl).HasMaxLength(300);
            });

            // BirthdayGreeting: kullanici basina yil basina TEK satir.
            modelBuilder.Entity<BirthdayGreeting>(entity =>
            {
                // Bu index yalnizca bir dogrulama degil, ESZAMANLILIK KILIDI: Railway rolling
                // deploy sirasinda eski ve yeni container bir sure birlikte kosar ve ikisi de
                // ayni kullaniciyi kutlamaya calisir. ON CONFLICT ile birlestiginde mukerrer
                // dogum gunu maili yapisal olarak imkansiz hale gelir.
                entity.HasIndex(g => new { g.UserId, g.GreetingYear })
                    .IsUnique()
                    .HasDatabaseName("IX_BirthdayGreetings_UserId_GreetingYear");

                entity.HasOne(g => g.User)
                    .WithMany()
                    .HasForeignKey(g => g.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            // PushToken: one row per device token, cascade-delete with the user
            modelBuilder.Entity<PushToken>(entity =>
            {
                entity.HasIndex(t => t.Token)
                    .IsUnique()
                    .HasDatabaseName("IX_PushTokens_Token");

                entity.HasIndex(t => t.UserId)
                    .HasDatabaseName("IX_PushTokens_UserId");

                entity.HasOne(t => t.User)
                    .WithMany()
                    .HasForeignKey(t => t.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            // UserNotificationPreference: kullanici basina TIP basina tek satir.
            // Unique index hem upsert'in dogrulugunu garanti eder hem de okuma
            // sorgusunun (UserId) indeksli kalmasini saglar.
            modelBuilder.Entity<UserNotificationPreference>(entity =>
            {
                entity.HasIndex(p => new { p.UserId, p.Type })
                    .IsUnique()
                    .HasDatabaseName("IX_UserNotificationPreferences_UserId_Type");

                entity.HasOne(p => p.User)
                    .WithMany(u => u.NotificationPreferences)
                    .HasForeignKey(p => p.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            // SiteEvent: site geneli davranis telemetrisi. Yazma-agirlikli; index sayisi bilerek az.
            modelBuilder.Entity<SiteEvent>(entity =>
            {
                entity.Property(e => e.EventType).IsRequired().HasMaxLength(16);
                entity.Property(e => e.Route).IsRequired().HasMaxLength(64);
                entity.Property(e => e.PathKey).HasMaxLength(96);
                entity.Property(e => e.ActionName).HasMaxLength(48);
                entity.Property(e => e.Locale).HasMaxLength(8);
                entity.Property(e => e.Platform).HasMaxLength(16);
                entity.Property(e => e.DeviceType).HasMaxLength(16);
                entity.Property(e => e.Browser).HasMaxLength(32);
                entity.Property(e => e.UtmSource).HasMaxLength(64);
                entity.Property(e => e.UtmMedium).HasMaxLength(64);
                entity.Property(e => e.UtmCampaign).HasMaxLength(96);
                entity.Property(e => e.ClickIdSource).HasMaxLength(16);
                entity.Property(e => e.ReferrerHost).HasMaxLength(128);
                entity.Property(e => e.CountryCode).HasMaxLength(2);
                entity.Property(e => e.Language).HasMaxLength(16);
                entity.Property(e => e.VisitorHash).HasMaxLength(32);

                // Tum raporlar tarih araligiyla baslar; olay tipi hemen ardindan ayrisir.
                entity.HasIndex(e => new { e.OccurredAt, e.EventType })
                    .HasDatabaseName("IX_SiteEvents_OccurredAt_EventType");
                // Oturum toplama (GROUP BY SessionId) ve oturum yolculugu.
                entity.HasIndex(e => e.SessionId)
                    .HasDatabaseName("IX_SiteEvents_SessionId");
                // Kayitli kullanici bazli sorgular; anonim satirlar indexe girmez.
                entity.HasIndex(e => new { e.UserId, e.OccurredAt })
                    .HasDatabaseName("IX_SiteEvents_UserId_OccurredAt")
                    .HasFilter("\"UserId\" IS NOT NULL");
                // Tekil ziyaretci ve "yonetici cihazi" ayiklamasi (EXISTS alt sorgusu).
                entity.HasIndex(e => e.VisitorId)
                    .HasDatabaseName("IX_SiteEvents_VisitorId")
                    .HasFilter("\"VisitorId\" IS NOT NULL");
                // Yalniz yonetici olaylari: ayiklama alt sorgusu bu kucuk kume uzerinde doner.
                entity.HasIndex(e => new { e.SessionId, e.VisitorId, e.VisitorHash })
                    .HasDatabaseName("IX_SiteEvents_Internal")
                    .HasFilter("\"IsInternal\"");
            });

            // DownloadPageEvent: /download-app kampanya telemetrisi.
            // Yazma-ağırlıklı bir tablo, o yüzden index sayısı BİLEREK üçle sınırlı;
            // her ek index insert maliyetidir.
            modelBuilder.Entity<DownloadPageEvent>(entity =>
            {
                entity.Property(e => e.EventType).IsRequired().HasMaxLength(24);
                entity.Property(e => e.Platform).HasMaxLength(16);
                entity.Property(e => e.DeviceType).HasMaxLength(16);
                entity.Property(e => e.Browser).HasMaxLength(32);
                entity.Property(e => e.UtmSource).HasMaxLength(64);
                entity.Property(e => e.UtmMedium).HasMaxLength(64);
                entity.Property(e => e.UtmCampaign).HasMaxLength(96);
                entity.Property(e => e.UtmContent).HasMaxLength(96);
                entity.Property(e => e.UtmTerm).HasMaxLength(96);
                entity.Property(e => e.ClickIdSource).HasMaxLength(16);
                entity.Property(e => e.ReferrerHost).HasMaxLength(128);
                entity.Property(e => e.CountryCode).HasMaxLength(2);
                entity.Property(e => e.Language).HasMaxLength(16);
                entity.Property(e => e.Target).HasMaxLength(24);
                entity.Property(e => e.VisitorHash).HasMaxLength(32);

                // İş atı: tüm raporlar tarih aralıklı, EventType ikinci sütun olarak
                // özet sayımlarını karşılar. Saklama süresi DELETE'i de bunu sürer.
                // Ayrı bir (OccurredAt) index'i GEREKSİZ, bu composite onu kapsıyor.
                entity.HasIndex(e => new { e.OccurredAt, e.EventType })
                    .HasDatabaseName("IX_DownloadPageEvents_OccurredAt_EventType");

                // Huni: bir ziyaretin tüm olaylarını toplamak için.
                entity.HasIndex(e => e.VisitId)
                    .HasDatabaseName("IX_DownloadPageEvents_VisitId");

                // Kampanya kırılımı. UtmSource için ayrı index'e değmez; iş atı
                // index'i + heap onu zaten karşılıyor.
                entity.HasIndex(e => new { e.UtmCampaign, e.OccurredAt })
                    .HasDatabaseName("IX_DownloadPageEvents_UtmCampaign_OccurredAt");
            });

            modelBuilder.Entity<Post>(entity =>
            {
                entity.Property(e => e.Content).HasMaxLength(500);

                // Restrict: kullanicilar soft-delete ediliyor (IsDeleted), gercek
                // silme yalnizca seed temizliginde oluyor. Cascade birakmak kazara
                // bir User silmesinde tum gonderileri goturur.
                entity.HasOne(e => e.User)
                    .WithMany()
                    .HasForeignKey(e => e.UserId)
                    .OnDelete(DeleteBehavior.Restrict);

                // ReviewComment ile AYNI gerekce (yukaridaki uzun yorum): ClientSetNull
                // ile yaniti olan bir gonderi silinirken EF yuklenmemis cocuklarin
                // FK'sini null'layamiyor ve DbUpdateException firlatiyor. Cascade'de
                // silmeyi Postgres ustleniyor, cok seviyeli self-referencing zinciri
                // sorunsuz isliyor.
                entity.HasOne(e => e.ParentPost)
                    .WithMany(e => e.Replies)
                    .HasForeignKey(e => e.ParentPostId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Kaynak gonderi silinince repost'lari da gitmeli; aksi halde
                // icerigi olmayan hayalet kartlar akista kalirdi.
                entity.HasOne(e => e.RepostOfPost)
                    .WithMany(e => e.Reposts)
                    .HasForeignKey(e => e.RepostOfPostId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Profil "Gonderiler" sekmesi ve akisin ag ici aday sorgusu.
                entity.HasIndex(e => new { e.UserId, e.CreatedAt })
                    .HasDatabaseName("IX_Posts_UserId_CreatedAt");

                // Kesfet'in trend/ag disi aday havuzu ve cursor sayfalamasi.
                entity.HasIndex(e => e.CreatedAt)
                    .HasDatabaseName("IX_Posts_CreatedAt");

                // Yanit sayfalamasi (ParentPostId + kronoloji).
                entity.HasIndex(e => new { e.ParentPostId, e.CreatedAt })
                    .HasDatabaseName("IX_Posts_ParentPostId_CreatedAt");

                // "Bu gonderiyi repost ettim mi" ve repost zinciri gorunurluk suzgeci.
                entity.HasIndex(e => e.RepostOfPostId)
                    .HasDatabaseName("IX_Posts_RepostOfPostId");
            });

            modelBuilder.Entity<Hashtag>(entity =>
            {
                entity.Property(e => e.Key).HasMaxLength(30).IsRequired();
                entity.Property(e => e.Display).HasMaxLength(30).IsRequired();

                // Tekillik anahtarda: ayni konu tek satir. PostService cakismayi
                // ON CONFLICT DO NOTHING ile yutar, gonderi dusmez.
                entity.HasIndex(e => e.Key).IsUnique().HasDatabaseName("IX_Hashtags_Key");
            });

            modelBuilder.Entity<PostHashtag>(entity =>
            {
                entity.HasKey(k => new { k.PostId, k.HashtagId });

                entity.HasOne(e => e.Post)
                    .WithMany(p => p.Hashtags)
                    .HasForeignKey(e => e.PostId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Hashtag)
                    .WithMany(h => h.Posts)
                    .HasForeignKey(e => e.HashtagId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Konu sayfasi ve trend sayimi etiketten gonderiye gider.
                entity.HasIndex(e => e.HashtagId).HasDatabaseName("IX_PostHashtags_HashtagId");
            });

            modelBuilder.Entity<PostLike>(entity =>
            {
                entity.HasKey(k => new { k.UserId, k.PostId });

                entity.HasOne(e => e.User)
                    .WithMany()
                    .HasForeignKey(e => e.UserId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.Post)
                    .WithMany(p => p.Likes)
                    .HasForeignKey(e => e.PostId)
                    .OnDelete(DeleteBehavior.Cascade);

                // PK (UserId, PostId) "ben begendim mi" sorgusunu karsiliyor ama
                // "bu gonderiyi kimler begendi" icin PostId onde bir index sart.
                entity.HasIndex(e => e.PostId)
                    .HasDatabaseName("IX_PostLikes_PostId");
            });

            modelBuilder.Entity<PostImage>(entity =>
            {
                entity.Property(e => e.Url).HasMaxLength(512).IsRequired();

                entity.HasOne(e => e.Post)
                    .WithMany(p => p.Images)
                    .HasForeignKey(e => e.PostId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasIndex(e => e.PostId)
                    .HasDatabaseName("IX_PostImages_PostId");
            });

            modelBuilder.Entity<PostPoll>(entity =>
            {
                entity.HasOne(e => e.Post)
                    .WithOne(p => p.Poll)
                    .HasForeignKey<PostPoll>(e => e.PostId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Gonderi basina en fazla bir anket, veritabani seviyesinde.
                entity.HasIndex(e => e.PostId)
                    .IsUnique()
                    .HasDatabaseName("IX_PostPolls_PostId");
            });

            modelBuilder.Entity<PostVideo>(entity =>
            {
                entity.Property(e => e.StagingKey).HasMaxLength(160).IsRequired();
                entity.Property(e => e.ObjectKey).HasMaxLength(160);
                entity.Property(e => e.PosterKey).HasMaxLength(160);

                // Ayni video iki gonderiye baglanamaz, temizlik de baglanmakta olan videoyu silemez:
                // durum degismisse ikinci yazim 0 satir gunceller.
                entity.Property(e => e.Status).IsConcurrencyToken();

                // SetNull: gonderi (ya da ust gonderi cascade'i) silininince satir kalir; dosyanin silinmesi
                // ve gunluk kota bu satirdan yurur.
                entity.HasOne(e => e.Post)
                    .WithOne(p => p.Video)
                    .HasForeignKey<PostVideo>(e => e.PostId)
                    .IsRequired(false)
                    .OnDelete(DeleteBehavior.SetNull);

                entity.HasOne<User>()
                    .WithMany()
                    .HasForeignKey(e => e.UserId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasIndex(e => e.PostId)
                    .IsUnique()
                    .HasDatabaseName("IX_PostVideos_PostId");

                // Kullanici kotasi.
                entity.HasIndex(e => new { e.UserId, e.CreatedAt })
                    .HasDatabaseName("IX_PostVideos_UserId_CreatedAt");

                // Temizlik ve toplam boyut.
                entity.HasIndex(e => new { e.Status, e.CreatedAt })
                    .HasDatabaseName("IX_PostVideos_Status_CreatedAt");
            });

            // MediaSettings: tek satir (Id = 1), gonderi videosu ayarlari ve depolama tavani.
            modelBuilder.Entity<MediaSettings>(entity =>
            {
                entity.Property(s => s.Id).ValueGeneratedNever();
            });

            modelBuilder.Entity<PostPollOption>(entity =>
            {
                entity.Property(e => e.Text).HasMaxLength(40).IsRequired();

                entity.HasOne(e => e.Poll)
                    .WithMany(p => p.Options)
                    .HasForeignKey(e => e.PollId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasIndex(e => e.PollId)
                    .HasDatabaseName("IX_PostPollOptions_PollId");
            });

            modelBuilder.Entity<PostPollVote>(entity =>
            {
                // Anket basina tek oy. (UserId, OptionId) olsaydi ayni kisi birden
                // fazla secenege oy verebilirdi; anahtar BILEREK PollId uzerinden.
                entity.HasKey(k => new { k.UserId, k.PollId });

                entity.HasOne(e => e.User)
                    .WithMany()
                    .HasForeignKey(e => e.UserId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.Poll)
                    .WithMany(p => p.Votes)
                    .HasForeignKey(e => e.PollId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Restrict SART: Poll -> Option -> Vote ile Poll -> Vote iki ayri
                // cascade yolu olusturur ve EF model dogrulamasi bunu reddeder.
                // Anket silinince oylar zaten PollId cascade'i ile gidiyor.
                entity.HasOne(e => e.Option)
                    .WithMany(o => o.Votes)
                    .HasForeignKey(e => e.OptionId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasIndex(e => e.OptionId)
                    .HasDatabaseName("IX_PostPollVotes_OptionId");
            });

            modelBuilder.Entity<PostMention>(entity =>
            {
                entity.HasOne(e => e.Post)
                    .WithMany(p => p.Mentions)
                    .HasForeignKey(e => e.PostId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Uc hedef de Restrict: etiketlenen kullanici/oyun/liste silinince
                // gonderi kaybolmamali. Etiket cozumsuz kalir, istemci duz gri metin
                // basar (PostMentionDto.Resolved = false).
                entity.HasOne(e => e.TargetUser)
                    .WithMany()
                    .HasForeignKey(e => e.TargetUserId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.TargetGame)
                    .WithMany()
                    .HasForeignKey(e => e.TargetGameId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.TargetList)
                    .WithMany()
                    .HasForeignKey(e => e.TargetListId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasIndex(e => e.PostId)
                    .HasDatabaseName("IX_PostMentions_PostId");

                // Kesfet'in zevk grafigi: kullanicinin etiketledigi oyunlar.
                entity.HasIndex(e => e.TargetGameId)
                    .HasDatabaseName("IX_PostMentions_TargetGameId");

                entity.HasIndex(e => e.TargetListId)
                    .HasDatabaseName("IX_PostMentions_TargetListId");

                entity.HasIndex(e => e.TargetUserId)
                    .HasDatabaseName("IX_PostMentions_TargetUserId");
            });

            // Hata kayitlari (admin paneli /errors). Grup = ayni hatanin tum tekrarlari.
            modelBuilder.Entity<ErrorGroup>(entity =>
            {
                entity.Property(e => e.Fingerprint).HasMaxLength(64).IsRequired();
                entity.Property(e => e.ExceptionType).HasMaxLength(256).IsRequired();
                entity.Property(e => e.Message).HasMaxLength(2000).IsRequired();
                entity.Property(e => e.Logger).HasMaxLength(256);
                entity.Property(e => e.Method).HasMaxLength(16);
                entity.Property(e => e.RouteTemplate).HasMaxLength(256);
                entity.Property(e => e.Note).HasMaxLength(1000);

                // Yazici her olayda grubu parmak iziyle arar; unique ayrica rolling deploy'da
                // iki container'in ayni grubu iki kez acmasini engeller.
                entity.HasIndex(e => e.Fingerprint)
                    .IsUnique()
                    .HasDatabaseName("IX_ErrorGroups_Fingerprint");

                // Panel listesi: duruma gore suz, son gorulmeye gore sirala.
                entity.HasIndex(e => new { e.Status, e.LastSeenAt })
                    .HasDatabaseName("IX_ErrorGroups_Status_LastSeenAt");
            });

            modelBuilder.Entity<ErrorEvent>(entity =>
            {
                entity.Property(e => e.Message).HasMaxLength(2000).IsRequired();
                entity.Property(e => e.Method).HasMaxLength(16);
                entity.Property(e => e.Path).HasMaxLength(512);
                entity.Property(e => e.QueryString).HasMaxLength(1024);
                entity.Property(e => e.Username).HasMaxLength(64);
                entity.Property(e => e.UserAgent).HasMaxLength(512);
                entity.Property(e => e.Locale).HasMaxLength(16);
                entity.Property(e => e.TraceId).HasMaxLength(64);
                entity.Property(e => e.Environment).HasMaxLength(32);

                entity.HasOne(e => e.ErrorGroup)
                    .WithMany(g => g.Events)
                    .HasForeignKey(e => e.ErrorGroupId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Detay paneli (grubun son olaylari) ve olay freni.
                entity.HasIndex(e => new { e.ErrorGroupId, e.OccurredAt })
                    .HasDatabaseName("IX_ErrorEvents_ErrorGroupId_OccurredAt");

                // Saklama budamasi.
                entity.HasIndex(e => e.OccurredAt)
                    .HasDatabaseName("IX_ErrorEvents_OccurredAt");
            });

            // Oyun haberleri (Worker yazar, API okur).
            modelBuilder.Entity<NewsArticle>(entity =>
            {
                entity.Property(e => e.Slug).HasMaxLength(160).IsRequired();
                entity.Property(e => e.TitleTr).HasMaxLength(300).IsRequired();
                entity.Property(e => e.TitleEn).HasMaxLength(300).IsRequired();
                entity.Property(e => e.SummaryTr).HasMaxLength(800).IsRequired();
                entity.Property(e => e.SummaryEn).HasMaxLength(800).IsRequired();
                entity.Property(e => e.BodyTr).HasMaxLength(6000).IsRequired();
                entity.Property(e => e.BodyEn).HasMaxLength(6000).IsRequired();
                entity.Property(e => e.ImageUrl).HasMaxLength(800);
                entity.Property(e => e.ImageCredit).HasMaxLength(80);

                entity.HasIndex(e => e.Slug).IsUnique().HasDatabaseName("IX_NewsArticles_Slug");

                // Liste: gizli olmayanlar, en yeni once, istege bagli kategori.
                entity.HasIndex(e => new { e.IsHidden, e.PublishedAt })
                    .HasDatabaseName("IX_NewsArticles_IsHidden_PublishedAt");
                entity.HasIndex(e => new { e.Category, e.PublishedAt })
                    .HasDatabaseName("IX_NewsArticles_Category_PublishedAt");

                // Oyun silinirse haber kalir, yalniz baglanti kopar.
                entity.HasOne(e => e.Game)
                    .WithMany()
                    .HasForeignKey(e => e.GameId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<NewsArticleSource>(entity =>
            {
                entity.Property(e => e.SourceName).HasMaxLength(80).IsRequired();
                entity.Property(e => e.FeedKey).HasMaxLength(40).IsRequired();
                entity.Property(e => e.Url).HasMaxLength(800).IsRequired();
                entity.Property(e => e.OriginalTitle).HasMaxLength(400).IsRequired();
                entity.Property(e => e.Language).HasMaxLength(8).IsRequired();

                entity.HasIndex(e => e.Url).IsUnique().HasDatabaseName("IX_NewsArticleSources_Url");

                entity.HasOne(e => e.NewsArticle)
                    .WithMany(a => a.Sources)
                    .HasForeignKey(e => e.NewsArticleId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<NewsFeedState>(entity =>
            {
                entity.HasKey(e => e.FeedKey);
                entity.Property(e => e.FeedKey).HasMaxLength(40);
                entity.Property(e => e.ETag).HasMaxLength(200);
                entity.Property(e => e.LastModified).HasMaxLength(100);
            });

            modelBuilder.Entity<NewsPendingItem>(entity =>
            {
                entity.HasKey(e => e.Url);
                entity.Property(e => e.Url).HasMaxLength(800);
                entity.Property(e => e.FeedKey).HasMaxLength(40).IsRequired();
                entity.Property(e => e.Title).HasMaxLength(400).IsRequired();
                entity.Property(e => e.Text).HasMaxLength(4000).IsRequired();
                entity.Property(e => e.ImageUrl).HasMaxLength(800);
                entity.HasIndex(e => e.FirstSeenAt).HasDatabaseName("IX_NewsPendingItems_FirstSeenAt");
            });

            modelBuilder.Entity<NewsSkippedItem>(entity =>
            {
                entity.HasKey(e => e.Url);
                entity.Property(e => e.Url).HasMaxLength(800);
                entity.Property(e => e.Reason).HasMaxLength(40).IsRequired();
                entity.HasIndex(e => e.SkippedAt).HasDatabaseName("IX_NewsSkippedItems_SkippedAt");
            });

            modelBuilder.Entity<NewsRunLease>(entity =>
            {
                entity.Property(e => e.Id).ValueGeneratedNever();
                entity.Property(e => e.Holder).HasMaxLength(64);
                entity.Property(e => e.LastCompletedBy).HasMaxLength(64);
                entity.HasData(new NewsRunLease { Id = 1, ExpiresAt = new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc) });
            });

            // Hikayeler (faz 1: admin paylasir). Durum sorgulari hep Status + PublishedAt uzerinden.
            modelBuilder.Entity<Story>(entity =>
            {
                entity.Property(e => e.MediaUrl).HasMaxLength(500);
                entity.Property(e => e.BackgroundUrl).HasMaxLength(500);
                entity.Property(e => e.RingImageUrl).HasMaxLength(500);
                entity.Property(e => e.LinkUrl).HasMaxLength(500);
                entity.Property(e => e.LinkLabel).HasMaxLength(40);
                entity.Property(e => e.Language).HasMaxLength(5);
                entity.Property(e => e.CountdownStyle).HasMaxLength(20).IsRequired();
                entity.Property(e => e.CountdownAccent).HasMaxLength(20).IsRequired();
                entity.Property(e => e.UnconfirmedRelease).HasMaxLength(10);

                entity.HasOne(e => e.Owner)
                    .WithMany()
                    .HasForeignKey(e => e.OwnerUserId)
                    .OnDelete(DeleteBehavior.Cascade);

                // Oyun katalogdan silinirse hikaye kalir; geri sayim tarihi cozulemedigi icin arsive duser.
                entity.HasOne(e => e.Game)
                    .WithMany()
                    .HasForeignKey(e => e.GameId)
                    .OnDelete(DeleteBehavior.SetNull);

                entity.HasIndex(e => new { e.Status, e.PublishedAt }).HasDatabaseName("IX_Stories_Status_PublishedAt");
                entity.HasIndex(e => e.OwnerUserId).HasDatabaseName("IX_Stories_OwnerUserId");
                entity.HasIndex(e => e.GameId).HasDatabaseName("IX_Stories_GameId");
            });

            // Kisi basina tek satir: sayi tekil izleyicidir, tekrar izleme LastViewedAt'i gunceller.
            modelBuilder.Entity<StoryView>(entity =>
            {
                entity.HasKey(k => new { k.StoryId, k.UserId });

                entity.HasOne(e => e.Story)
                    .WithMany(s => s.Views)
                    .HasForeignKey(e => e.StoryId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.User)
                    .WithMany()
                    .HasForeignKey(e => e.UserId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasIndex(e => e.UserId).HasDatabaseName("IX_StoryViews_UserId");
            });

            // StorySettings: tek satir (Id = 1), gorunurluk salteri.
            modelBuilder.Entity<StorySettings>(entity =>
            {
                entity.Property(e => e.Id).ValueGeneratedNever();
            });

            // Haber ayarlari: AiSettingsProvider satiri ham SQL ile acarken bu kolonlari yazmiyor,
            // varsayilanlar DB'den gelsin.
            modelBuilder.Entity<AiSettings>(entity =>
            {
                entity.Property(e => e.NewsEnabled).HasDefaultValue(false);
                entity.Property(e => e.NewsMonthlyBudgetTry).HasPrecision(12, 2).HasDefaultValue(450m);
                entity.Property(e => e.NewsDailyArticleCap).HasDefaultValue(40);
                entity.Property(e => e.NewsDailyGeneratedImageCap).HasDefaultValue(8);
            });
        }
    }

}
