using GGHub.Application.Dtos.Home;

namespace GGHub.Application.Interfaces
{
    public interface IHomeService
    {
        Task<HomeViewModel> GetHomeContentAsync(int? currentUserId, bool preferTurkish);

        /// <summary>Herkese acik site sayaclari (oyun, kullanici, inceleme, liste, AI bot).</summary>
        Task<SiteStatsDto> GetSiteStatsAsync();
    }
}
