using GGHub.Application.Dtos;
using GGHub.Application.DTOs.Common;
using GGHub.Core.Entities;

namespace GGHub.Application.Interfaces
{
    public interface IGameService
    {
        Task<PaginatedResult<GameDto>> GetGamesAsync(GameQueryParams queryParams, int? userId = null);

        /// <summary>
        /// Aramali oyun listesi (queryParams.Search dolu). Sitenin tek oyun aramasi: ust cubukla ayni
        /// eslesme ve sira. allowLiveCatalog false ise yalniz katalogda arar, disari hic cikmaz
        /// (kesfet: her tus vurusunda ve arama motoru taramasinda Steam/IGDB cagrisi olmasin).
        /// </summary>
        Task<PaginatedResult<GameDto>> SearchGamesAsync(GameQueryParams queryParams, int? userId, bool allowLiveCatalog);
        Task<Game?> GetGameBySlugOrIdAsync(string idOrSlug);
        Task<Game> GetOrCreateGameByRawgIdAsync(int rawgId);
        Task<string> TranslateGameDescriptionAsync(int gameId);
        Task<Game> EnsureGameExistsAsync(int rawgId, object? rawgDto = null);

        /// <summary>
        /// Arama katalogda oyunu bulamadiginda canli kataloglara (Steam, IGDB) sorar ve eksik oyunu
        /// ekler. Eklenen oyun sayisini doner. exactNameOnly: yalniz adi tam olarak terime esit olan
        /// oyun eklenir (serinin baska oyunlari zaten katalogdayken). Surec geneli tavana tabidir;
        /// tavan doluysa ya da kaynak erisilemezse 0 doner, arama asla bu yuzden dusmez.
        /// </summary>
        Task<int> TryLiveCatalogIngestAsync(string searchTerm, bool exactNameOnly);
    }
}
