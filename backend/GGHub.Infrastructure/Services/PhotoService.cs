using Amazon.S3;
using Amazon.S3.Model;
using Amazon.S3.Transfer;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Localization;
using GGHub.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Processing;


namespace GGHub.Infrastructure.Services
{
    public class PhotoService : IPhotoService
    {
        // Yüklenen görsel sunucuda küçültülür. Öncesinde orijinal dosya byte-byte R2'ye
        // kopyalanıyordu: telefondan çekilmiş bir fotoğrafın kırpılmışı 600 KB+ JPEG olarak
        // gidiyor, ana sayfada 28-48 px'lik avatar dairesine basılıyordu (Lighthouse'ta tek
        // sayfada ~1.7 MB avatar). İstemci tarafı da kısıtlandı ama bu sunucu tarafı tavan,
        // eski mobil sürümler ve gelecekteki istemciler için güvenlik ağı.
        private const int ProfileMaxEdge = 512;
        private const int HeaderMaxEdge = 1600;

        // Gonderi gorseli akista tam genislikte cizilir; avatardan buyuk, kapak
        // gorselinden kucuk olmali. 1280 retina ekranda da net duruyor.
        private const int PostImageMaxEdge = 1280;

        private const int WebpQuality = 82;

        // Key'ler GUID içerdiği için içerik hiç değişmez; bir yıl immutable cache güvenli.
        // Bu başlık olmadığında Cloudflare kendi varsayılanına (4 saat) düşüyordu.
        private const string AssetCacheControl = "public, max-age=31536000, immutable";

        private readonly GGHubDbContext _context;
        private readonly IAmazonS3 _s3Client;
        private readonly string _bucketName;

        private readonly string _publicR2Url;

        public PhotoService(
            GGHubDbContext context,
            IAmazonS3 s3Client,
            IConfiguration configuration)
        {
            _context = context;
            _s3Client = s3Client;

            _bucketName = configuration["R2:BucketName"]
                ?? throw new ArgumentNullException(AppText.Get("photo.bucketConfigMissing"));

            _publicR2Url = configuration["R2:PublicUrl"]
                ?? throw new ArgumentNullException(AppText.Get("photo.publicUrlConfigMissing"));
        }

        public Task<string> UploadProfilePhotoAsync(int userId, IFormFile file) =>
            UploadAndAssignAsync(userId, file, "profiles", ProfileMaxEdge, user => user.ProfileImageUrl, (user, url) => user.ProfileImageUrl = url);

        public Task<string> UploadHeaderPhotoAsync(int userId, IFormFile file) =>
            UploadAndAssignAsync(userId, file, "headers", HeaderMaxEdge, user => user.HeaderImageUrl, (user, url) => user.HeaderImageUrl = url);

        /// <summary>
        /// Degistirilen ya da kaldirilan profil/kapak gorselini R2'den siler. Eskiden yalniz DB adresi
        /// degisiyordu, eski dosya sonsuza kadar bucket'ta kaliyordu (depolama sinirsiz buyur). Adlar GUID
        /// icerdigi icin baska bir kayit ayni dosyayi gostermez. Yalniz bizim bucket'imizdaki ve beklenen
        /// klasordeki adresler silinir (Google profil fotografi gibi dis adreslere dokunulmaz). Hata yutulur:
        /// silinemeyen dosya kullanici islemini bozmamali.
        /// </summary>
        private async Task DeleteOwnedObjectAsync(string? url, string keyPrefix)
        {
            var prefix = $"{_publicR2Url}/{keyPrefix}/";
            if (string.IsNullOrEmpty(url) || !url.StartsWith(prefix, StringComparison.Ordinal)) return;

            var key = url[(_publicR2Url.Length + 1)..];
            if (key.Contains("..") || key.Contains('?')) return;

            try
            {
                await _s3Client.DeleteObjectAsync(_bucketName, key);
            }
            catch
            {
                // En kotu durum: eski davranis (dosya bucket'ta kalir).
            }
        }

        public async Task DeleteHeaderPhotoAsync(int userId)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null)
                throw new KeyNotFoundException(AppText.Get("photo.userNotFound"));

            var oldUrl = user.HeaderImageUrl;
            user.HeaderImageUrl = null;
            await _context.SaveChangesAsync();
            await DeleteOwnedObjectAsync(oldUrl, "headers");
        }

        /// <summary>
        /// Gonderi gorseli. Diger uc metottan farki: sonucu bir User kolonuna
        /// ATAMAZ, yalnizca adresi ve boyutlari doner. Gorsel gonderi ile
        /// iliskilendirilmesini PostService yapiyor.
        ///
        /// Boyutlar doniyor cunku akista gorsel yuklenmeden once dogru oranli
        /// yer tutucu cizilmezse kart yuklendikce ziplar (layout shift).
        /// </summary>
        public async Task<PostImageUploadResult> UploadPostImageAsync(int userId, IFormFile file)
        {
            var userExists = await _context.Users.AnyAsync(u => u.Id == userId);
            if (!userExists)
                throw new KeyNotFoundException(AppText.Get("photo.userNotFound"));

            return await UploadToStorageAsync(userId, file, "posts", PostImageMaxEdge);
        }

        // Hikaye gorselinde yazi gorsele basilidir: 82 kalitede harf kenarlari bulaniyor.
        private const int StoryWebpQuality = 90;
        private const string StoryKeyPrefix = "stories";

        public Task<PostImageUploadResult> UploadStoryImageAsync(int userId, IFormFile file, int maxEdge) =>
            UploadToStorageAsync(userId, file, StoryKeyPrefix, Math.Clamp(maxEdge, 64, 1920), StoryWebpQuality);

        public Task DeleteStoryImageAsync(string? url) => DeleteOwnedObjectAsync(url, StoryKeyPrefix);

        public bool IsStoryImageUrl(string? url) =>
            !string.IsNullOrEmpty(url)
            && url.StartsWith($"{_publicR2Url}/{StoryKeyPrefix}/", StringComparison.Ordinal)
            && !url.Contains("..") && !url.Contains('?');

        private async Task<string> UploadAndAssignAsync(
            int userId,
            IFormFile file,
            string keyPrefix,
            int maxEdge,
            Func<Core.Entities.User, string?> current,
            Action<Core.Entities.User, string> assign)
        {
            var user = await _context.Users.FindAsync(userId);
            if (user == null)
                throw new KeyNotFoundException(AppText.Get("photo.userNotFound"));

            var uploaded = await UploadToStorageAsync(userId, file, keyPrefix, maxEdge);

            var oldUrl = current(user);
            assign(user, uploaded.Url);
            await _context.SaveChangesAsync();

            // Yeni adres DB'ye yazildiktan SONRA eskisi silinir: sira tersine olsaydi kayit hatasinda
            // kullanici gorselsiz kalirdi.
            if (oldUrl != uploaded.Url) await DeleteOwnedObjectAsync(oldUrl, keyPrefix);

            return uploaded.Url;
        }

        /// <summary>
        /// Dogrulama + normalize + R2'ye yukleme. Atama yapmaz, veritabanina
        /// yazmaz. Profil/kapak ve gonderi yollarinin ORTAK govdesi; kural
        /// (izinli uzantilar, 5 MB tavani, WebP'e cevirme, metadata temizligi)
        /// tek yerde dursun diye ayrildi.
        /// </summary>
        private async Task<PostImageUploadResult> UploadToStorageAsync(
            int userId,
            IFormFile file,
            string keyPrefix,
            int maxEdge,
            int quality = WebpQuality)
        {
            if (file == null || file.Length == 0)
                throw new ArgumentException(AppText.Get("photo.fileEmpty"));

            var allowedExtensions = new[] { ".jpg", ".jpeg", ".png", ".gif", ".webp" };

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();

            if (string.IsNullOrEmpty(extension) || !allowedExtensions.Contains(extension))
                throw new ArgumentException(AppText.Get("photo.invalidFormat", new Dictionary<string, object?> { ["extension"] = extension }));

            if (file.Length > 5 * 1024 * 1024)
                throw new ArgumentException(AppText.Get("photo.fileTooLarge"));

            // Çıktı her zaman WebP: uzantıyı girdi dosyasından değil dönüştürmenin sonucundan al.
            var fileName = $"{keyPrefix}/{userId}-{Guid.NewGuid()}.webp";
            var transferUtility = new TransferUtility(_s3Client);

            var (normalized, width, height) = await NormalizeAsync(file, maxEdge, quality);

            using (var uploadStream = normalized)
            {
                var uploadRequest = new TransferUtilityUploadRequest
                {
                    BucketName = _bucketName,
                    Key = fileName,
                    InputStream = uploadStream,
                    ContentType = "image/webp",
                    CannedACL = S3CannedACL.PublicRead,
                    DisablePayloadSigning = true,
                    DisableDefaultChecksumValidation = true
                };

                uploadRequest.Headers.CacheControl = AssetCacheControl;

                await transferUtility.UploadAsync(uploadRequest);
            }

            return new PostImageUploadResult
            {
                Url = $"{_publicR2Url}/{fileName}",
                Width = width,
                Height = height
            };
        }

        /// <summary>
        /// Görseli uzun kenarı <paramref name="maxEdge"/> pikseli aşmayacak şekilde küçültüp
        /// WebP'e çevirir. Küçültme yalnızca gerektiğinde yapılır (küçük görsel büyütülmez).
        /// EXIF yönlendirmesi uygulanır ve metadata düşer, böylece konum bilgisi de sızmaz.
        /// </summary>
        private const long MaxDecodedPixels = 50_000_000;

        private static async Task<(Stream Stream, int Width, int Height)> NormalizeAsync(IFormFile file, int maxEdge, int quality)
        {
            Image image;
            try
            {
                // Sikistirma bombasi freni: 5 MB'lik bir PNG/GIF acildiginda gigabaytlarca piksele
                // genisleyebilir (Railway bellegi, kap coker). Once yalniz basliklar okunur; tum
                // karelerin toplam pikseli tavani asarsa dosya acilmadan reddedilir (~200 MB RGBA).
                await using (var probe = file.OpenReadStream())
                {
                    var info = await Image.IdentifyAsync(probe);
                    var frames = Math.Max(1, info.FrameMetadataCollection.Count);
                    if ((long)info.Width * info.Height * frames > MaxDecodedPixels)
                        throw new ArgumentException(AppText.Get("photo.fileTooLarge"));
                }

                await using var source = file.OpenReadStream();
                image = await Image.LoadAsync(source);
            }
            catch (Exception ex) when (ex is UnknownImageFormatException or InvalidImageContentException)
            {
                // Uzantısı doğru ama içeriği görsel olmayan dosya.
                throw new ArgumentException(AppText.Get("photo.invalidFormat", new Dictionary<string, object?> { ["extension"] = Path.GetExtension(file.FileName) }));
            }

            using (image)
            {
                image.Mutate(ctx =>
                {
                    ctx.AutoOrient();

                    if (image.Width > maxEdge || image.Height > maxEdge)
                    {
                        ctx.Resize(new ResizeOptions
                        {
                            Size = new Size(maxEdge, maxEdge),
                            Mode = ResizeMode.Max,
                            Sampler = KnownResamplers.Lanczos3
                        });
                    }
                });

                image.Metadata.ExifProfile = null;
                image.Metadata.IptcProfile = null;
                image.Metadata.XmpProfile = null;

                var output = new MemoryStream();
                await image.SaveAsync(output, new WebpEncoder { Quality = quality });
                output.Position = 0;

                // Boyutlar kucultme SONRASI okunuyor; istemcinin yer tutucuda
                // kullanacagi oran depolanan dosyanin orani olmali.
                return (output, image.Width, image.Height);
            }
        }
    }
}
