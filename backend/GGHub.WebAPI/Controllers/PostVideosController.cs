using System.Security.Claims;
using GGHub.Application.Dtos;
using GGHub.Application.Exceptions;
using GGHub.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace GGHub.WebAPI.Controllers
{
    /// <summary>Gonderi videosu yukleme akisi. Dosya bu sunucudan gecmez; istemci dogrudan R2'ye yazar.</summary>
    [ApiController]
    [Authorize]
    public class PostVideosController : ControllerBase
    {
        private readonly IPostVideoService _videos;

        public PostVideosController(IPostVideoService videos)
        {
            _videos = videos;
        }

        [HttpGet("api/media/video-config")]
        [AllowAnonymous]
        [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
        public async Task<ActionResult<VideoConfigDto>> GetConfig(CancellationToken ct)
        {
            int? userId = int.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var id) ? id : null;
            return Ok(await _videos.GetConfigAsync(userId, ct));
        }

        [HttpPost("api/posts/videos")]
        [EnableRateLimiting("VideoUploadPolicy")]
        public Task<IActionResult> Create([FromBody] VideoUploadRequestDto dto, CancellationToken ct) =>
            RunAsync(async userId => Ok(await _videos.CreateUploadAsync(userId, dto, ct)));

        [HttpPost("api/posts/videos/{videoId:int}/complete")]
        public Task<IActionResult> Complete(int videoId, [FromBody] VideoCompleteDto dto, CancellationToken ct) =>
            RunAsync(async userId => Ok(await _videos.CompleteAsync(userId, videoId, dto, ct)));

        [HttpDelete("api/posts/videos/{videoId:int}")]
        public Task<IActionResult> Cancel(int videoId, CancellationToken ct) =>
            RunAsync(async userId =>
            {
                await _videos.CancelAsync(userId, videoId, ct);
                return NoContent();
            });

        private async Task<IActionResult> RunAsync(Func<int, Task<IActionResult>> action)
        {
            try
            {
                return await action(int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value));
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { message = ex.Message });
            }
            catch (PostVideoException ex)
            {
                var status = ex.Code == PostVideoException.Invalid ? StatusCodes.Status400BadRequest : StatusCodes.Status409Conflict;
                return StatusCode(status, new { code = ex.Code, message = ex.Message });
            }
        }
    }
}
