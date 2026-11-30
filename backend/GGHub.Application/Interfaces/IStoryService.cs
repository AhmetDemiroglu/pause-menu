using GGHub.Application.Dtos;

namespace GGHub.Application.Interfaces
{
    public interface IStoryService
    {
        /// <summary>
        /// Ana sayfa hikaye sirasi. Gorunurluk salteri kapaliysa ya da izleyici kapsam disindaysa
        /// BOS doner; istemci o zaman hicbir sey cizmez.
        /// </summary>
        Task<StoryFeedDto> GetFeedAsync(int? viewerId, bool viewerIsAdmin, string? language, CancellationToken ct = default);

        /// <summary>Izlenmeyi yazar. Aktif olmayan ya da izleyiciye kapali kimlikler sessizce atlanir.</summary>
        Task RecordViewsAsync(int viewerId, bool viewerIsAdmin, IReadOnlyCollection<int> storyIds, CancellationToken ct = default);

        // admin
        Task<StoryAdminListDto> ListAsync(string? state, int page, int pageSize, CancellationToken ct = default);
        Task<StoryAdminDto> GetAsync(int id, CancellationToken ct = default);
        Task<StoryAdminDto> CreateAsync(int adminId, StorySaveDto dto, CancellationToken ct = default);
        Task<StoryAdminDto> UpdateAsync(int id, StorySaveDto dto, CancellationToken ct = default);
        Task<StoryAdminDto> PublishAsync(int id, StoryPublishDto dto, CancellationToken ct = default);
        Task<StoryAdminDto> UnpublishAsync(int id, CancellationToken ct = default);
        Task DeleteAsync(int id, CancellationToken ct = default);
        Task<StoryViewerListDto> GetViewersAsync(int id, int page, int pageSize, CancellationToken ct = default);
        Task<StorySettingsDto> GetSettingsAsync(CancellationToken ct = default);
        Task<StorySettingsDto> UpdateSettingsAsync(StorySettingsDto dto, CancellationToken ct = default);
    }
}
