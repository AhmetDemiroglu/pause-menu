using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Localization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace GGHub.WebAPI.Controllers
{
    /// <summary>Admin paneli "Hikayeler" ekrani: paylasim, arsiv, izlenme ve gorunurluk salteri.</summary>
    [ApiController]
    [Route("api/admin/stories")]
    [Authorize(Roles = "Admin")]
    public class StoriesAdminController : ControllerBase
    {
        private readonly IStoryService _stories;
        private readonly IPhotoService _photos;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly IConfiguration _configuration;

        public StoriesAdminController(
            IStoryService stories,
            IPhotoService photos,
            IHttpClientFactory httpClientFactory,
            IConfiguration configuration)
        {
            _stories = stories;
            _photos = photos;
            _httpClientFactory = httpClientFactory;
            _configuration = configuration;
        }

        private int AdminId => int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

        [HttpGet]
        public async Task<ActionResult<StoryAdminListDto>> List(
            [FromQuery] string? state = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 24,
            CancellationToken ct = default) =>
            Ok(await _stories.ListAsync(state, page, pageSize, ct));

        [HttpGet("{id:int}")]
        public Task<IActionResult> Get(int id, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.GetAsync(id, ct)));

        [HttpPost]
        public Task<IActionResult> Create(StorySaveDto dto, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.CreateAsync(AdminId, dto, ct)));

        [HttpPut("{id:int}")]
        public Task<IActionResult> Update(int id, StorySaveDto dto, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.UpdateAsync(id, dto, ct)));

        [HttpPost("{id:int}/publish")]
        public Task<IActionResult> Publish(int id, StoryPublishDto dto, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.PublishAsync(id, dto, ct)));

        [HttpPost("{id:int}/unpublish")]
        public Task<IActionResult> Unpublish(int id, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.UnpublishAsync(id, ct)));

        [HttpDelete("{id:int}")]
        public Task<IActionResult> Delete(int id, CancellationToken ct) =>
            Guarded(async () =>
            {
                await _stories.DeleteAsync(id, ct);
                return NoContent();
            });

        [HttpGet("{id:int}/viewers")]
        public async Task<ActionResult<StoryViewerListDto>> Viewers(
            int id,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50,
            CancellationToken ct = default) =>
            Ok(await _stories.GetViewersAsync(id, page, pageSize, ct));

        [HttpGet("settings")]
        public async Task<ActionResult<StorySettingsDto>> GetSettings(CancellationToken ct) =>
            Ok(await _stories.GetSettingsAsync(ct));

        [HttpPut("settings")]
        public Task<IActionResult> UpdateSettings(StorySettingsDto dto, CancellationToken ct) =>
            Guarded(async () => Ok(await _stories.UpdateSettingsAsync(dto, ct)));

        /// <summary>
        /// Hikaye gorseli: basilmis sahne, ozgun arka plan ya da daire gorseli. Istemci sonucu hikayeyi
        /// kaydederken adres olarak yollar; adres yalniz bu klasorden geliyorsa kabul edilir.
        /// </summary>
        [HttpPost("images")]
        [RequestSizeLimit(5 * 1024 * 1024 + 64 * 1024)]
        public Task<IActionResult> UploadImage(IFormFile file, [FromQuery] int maxEdge = 1920) =>
            Guarded(async () =>
            {
                var result = await _photos.UploadStoryImageAsync(AdminId, file, maxEdge);
                return Ok(new StoryImageUploadDto { Url = result.Url, Width = result.Width, Height = result.Height });
            });

        /// <summary>
        /// Duzenleyici icin gorsel vekili (gerekce StoryImageSource). Yalniz https, yalniz izinli alan
        /// adlari, yonlendirme izlenmez, boyut tavanli, yalniz gorsel icerik.
        /// </summary>
        [HttpGet("image-source")]
        public async Task<IActionResult> ImageSource([FromQuery] string? url, CancellationToken ct)
        {
            if (!StoryImageSource.IsAllowed(url, _configuration["R2:PublicUrl"], out var uri) || uri == null)
            {
                return BadRequest(new { message = AppText.Get("story.imageSourceNotAllowed") });
            }

            try
            {
                var client = _httpClientFactory.CreateClient("StoryImageSource");
                using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, ct);
                var contentType = response.Content.Headers.ContentType?.MediaType;
                if (!response.IsSuccessStatusCode
                    || contentType == null
                    || !contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
                    || contentType.Equals("image/svg+xml", StringComparison.OrdinalIgnoreCase)
                    || response.Content.Headers.ContentLength > StoryImageSource.MaxBytes)
                {
                    return BadRequest(new { message = AppText.Get("story.imageSourceFailed") });
                }

                // Content-Length yalan soyleyebilir ya da hic gelmeyebilir: okurken de sayilir.
                await using var source = await response.Content.ReadAsStreamAsync(ct);
                using var buffer = new MemoryStream();
                var chunk = new byte[81920];
                int read;
                while ((read = await source.ReadAsync(chunk, ct)) > 0)
                {
                    if (buffer.Length + read > StoryImageSource.MaxBytes)
                    {
                        return BadRequest(new { message = AppText.Get("story.imageSourceFailed") });
                    }

                    buffer.Write(chunk, 0, read);
                }

                Response.Headers.CacheControl = "private, max-age=600";
                Response.Headers.XContentTypeOptions = "nosniff";
                return File(buffer.ToArray(), contentType);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                return BadRequest(new { message = AppText.Get("story.imageSourceFailed") });
            }
        }

        private static async Task<IActionResult> Guarded(Func<Task<IActionResult>> work)
        {
            try
            {
                return await work();
            }
            catch (KeyNotFoundException ex)
            {
                return new NotFoundObjectResult(new { message = ex.Message });
            }
            catch (ArgumentException ex)
            {
                return new BadRequestObjectResult(new { message = ex.Message });
            }
        }
    }
}
