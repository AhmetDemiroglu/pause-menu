using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GGHub.WebAPI.Controllers
{
    /// <summary>Admin paneli "Medya" ekrani: video anahtari, sinirlar ve depolama dolulugu.</summary>
    [ApiController]
    [Route("api/admin/media")]
    [Authorize(Roles = "Admin")]
    public class MediaAdminController : ControllerBase
    {
        private readonly IPostVideoService _videos;

        public MediaAdminController(IPostVideoService videos)
        {
            _videos = videos;
        }

        [HttpGet("settings")]
        public async Task<ActionResult<MediaSettingsDto>> Get(CancellationToken ct) =>
            Ok(await _videos.GetSettingsAsync(ct));

        [HttpPut("settings")]
        public async Task<ActionResult<MediaSettingsDto>> Update(MediaSettingsDto dto, CancellationToken ct)
        {
            try
            {
                return Ok(await _videos.UpdateSettingsAsync(dto, ct));
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        /// <summary>Bucket toplamini simdi olcer (gunluk olcum beklenmeden).</summary>
        [HttpPost("measure")]
        public async Task<ActionResult<MediaSettingsDto>> Measure(CancellationToken ct) =>
            Ok(await _videos.MeasureAsync(ct));
    }
}
