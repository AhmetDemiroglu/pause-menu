using GGHub.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using System.Security.Claims;

namespace GGHub.WebAPI.Controllers
{
    [ApiController]
    [Route("api/topics")]
    public class TopicsController : ControllerBase
    {
        private readonly ITopicService _topicService;

        public TopicsController(ITopicService topicService)
        {
            _topicService = topicService;
        }

        /// <summary>"Neler konusuluyor?" listesi. Yeterli konu yoksa bos dizi.</summary>
        [HttpGet("trending")]
        [AllowAnonymous]
        public async Task<IActionResult> GetTrending() => Ok(await _topicService.GetTrendingAsync());

        /// <summary>Yazarken hashtag onerisi.</summary>
        [HttpGet("hashtags/suggest")]
        [Authorize]
        [EnableRateLimiting("TopicSuggestPolicy")]
        public async Task<IActionResult> Suggest([FromQuery] string? q = null, [FromQuery] int limit = 8)
            => Ok(await _topicService.SuggestHashtagsAsync(q, limit));

        /// <summary>Konu gonderileri. kind: "tag" | "game".</summary>
        [HttpGet("{kind}/{key}/posts")]
        [AllowAnonymous]
        public async Task<IActionResult> GetPosts(
            string kind,
            string key,
            [FromQuery] int limit = 20,
            [FromQuery] DateTime? cursor = null)
        {
            if (kind != "tag" && kind != "game") return NotFound();

            var claim = User.FindFirst(ClaimTypes.NameIdentifier);
            int? userId = claim != null && int.TryParse(claim.Value, out var parsed) ? parsed : null;

            return Ok(await _topicService.GetTopicPostsAsync(kind, key, userId, limit, cursor));
        }
    }
}
