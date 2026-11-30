using GGHub.Application.Dtos;

namespace GGHub.Application.Interfaces
{
    public interface ITopicService
    {
        /// <summary>Trend konular. Yeterli konu yoksa BOS liste doner; istemciler o zaman hicbir sey cizmez.</summary>
        Task<List<TrendingTopicDto>> GetTrendingAsync();

        /// <summary>Bir konunun gonderileri (yanitlar dahil), yeniden eskiye. Bilinmeyen konu bos liste doner.</summary>
        Task<TopicPostsDto> GetTopicPostsAsync(string kind, string key, int? currentUserId, int limit, DateTime? cursor);

        /// <summary>Yazarken hashtag onerisi. Botlarin kullandiklari da dahil.</summary>
        Task<List<HashtagSuggestionDto>> SuggestHashtagsAsync(string? query, int limit);
    }
}
