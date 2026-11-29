using GGHub.Application.Dtos;

namespace GGHub.Application.Interfaces
{
    public interface IPostVideoService
    {
        Task<VideoConfigDto> GetConfigAsync(int? userId, CancellationToken ct = default);

        /// <summary>Kotayi ayirir ve dogrudan depoya yazma adresi verir.</summary>
        Task<VideoUploadTicketDto> CreateUploadAsync(int userId, VideoUploadRequestDto dto, CancellationToken ct = default);

        /// <summary>Yuklenen dosyayi dogrular, kalici yerine tasir.</summary>
        Task<VideoReadyDto> CompleteAsync(int userId, int videoId, VideoCompleteDto dto, CancellationToken ct = default);

        /// <summary>Gonderiye baglanmamis yuklemeyi iptal eder (dosya silinir). Yoksa sessizce doner.</summary>
        Task CancelAsync(int userId, int videoId, CancellationToken ct = default);

        Task<MediaSettingsDto> GetSettingsAsync(CancellationToken ct = default);
        Task<MediaSettingsDto> UpdateSettingsAsync(MediaSettingsDto dto, CancellationToken ct = default);
        Task<MediaSettingsDto> MeasureAsync(CancellationToken ct = default);

        /// <summary>Yarim kalan yuklemeler ve gonderisi silinmis videolar. Silinen dosya sayisini doner.</summary>
        Task<int> SweepAsync(CancellationToken ct = default);
    }
}
