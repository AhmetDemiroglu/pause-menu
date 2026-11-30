using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using System.Security.Claims;

namespace GGHub.WebAPI.Controllers
{
    /// <summary>Ana sayfa hikaye sirasi ve izlenme kaydi.</summary>
    [ApiController]
    [Route("api/stories")]
    public class StoriesController : ControllerBase
    {
        private readonly IStoryService _stories;

        public StoriesController(IStoryService stories)
        {
            _stories = stories;
        }

        /// <summary>
        /// Hikaye sirasi. Anonim de cagirir; giris yapmis izleyicide izlenenler de doner. Gorunurluk
        /// kapaliysa ya da izleyici kapsam disindaysa daire listesi BOS gelir.
        /// </summary>
        [HttpGet]
        [AllowAnonymous]
        [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
        public async Task<ActionResult<StoryFeedDto>> Get(CancellationToken ct)
        {
            var claim = User.FindFirst(ClaimTypes.NameIdentifier);
            int? userId = claim != null && int.TryParse(claim.Value, out var parsed) ? parsed : null;

            return Ok(await _stories.GetFeedAsync(userId, User.IsInRole("Admin"), Request.Headers.AcceptLanguage.ToString(), ct));
        }

        /// <summary>Izlenen hikayeler. Istemci daire degistikce ve izleyici kapanirken toplu yollar.</summary>
        [HttpPost("views")]
        [Authorize]
        [EnableRateLimiting("StoryViewPolicy")]
        public async Task<IActionResult> RecordViews(StoryViewsRequest request, CancellationToken ct)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _stories.RecordViewsAsync(userId, User.IsInRole("Admin"), request.Ids ?? new List<int>(), ct);
            return NoContent();
        }
    }
}
