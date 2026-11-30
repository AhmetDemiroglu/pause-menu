using GGHub.Application.Dtos;

namespace GGHub.Application.Interfaces
{
    public interface IActivityService
    {
        /// <summary>
        /// Profil aktivitesi. includePosts kapaliyken Post/Repost tipi URETMEZ: magazadaki mobil
        /// surumler bu listede o tipleri cizemiyor. Web ?includePosts=true ile ister.
        /// </summary>
        Task<IEnumerable<ActivityDto>> GetUserActivityFeedAsync(string username, int? currentUserId = null, int limit = 20, bool includePosts = false);

        /// <summary>
        /// Eski istemci yolu (?type=). Mağazadaki surumler bunu cagiriyor,
        /// davranisi DEGISMEZ ve Post/Repost tipi URETMEZ.
        /// </summary>
        Task<IEnumerable<ActivityDto>> GetPersonalizedFeedAsync(int currentUserId, int limit = 20, DateTime? cursor = null, ActivityType? type = null);

        /// <summary>Yeni istemci yolu (?tab=): Gonderiler / Incelemeler / Kesfet.</summary>
        Task<IEnumerable<ActivityDto>> GetFeedAsync(int currentUserId, FeedTab tab, int limit = 20, DateTime? cursor = null, bool humansOnly = false);
    }
}
