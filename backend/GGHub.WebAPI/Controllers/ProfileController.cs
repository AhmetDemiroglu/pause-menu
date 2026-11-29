using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Text;
using System.Text.Json;

namespace GGHub.WebAPI.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class ProfileController : ControllerBase
    {
        private readonly IProfileService _profileService;
        private readonly GGHubDbContext _context;
        private readonly INotificationService _notificationService;

        public ProfileController(
            IProfileService profileService,
            GGHubDbContext context,
            INotificationService notificationService)
        {
            _profileService = profileService;
            _context = context;
            _notificationService = notificationService;
        }

        [HttpGet("me")]
        public async Task<IActionResult> GetMyProfile()
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var profile = await _profileService.GetProfileAsync(userId);

            return profile == null ? NotFound() : Ok(profile);
        }

        [HttpPut("me")]
        public async Task<IActionResult> UpdateMyProfile(ProfileForUpdateDto profileDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var updatedProfile = await _profileService.UpdateProfileAsync(userId, profileDto);

            return updatedProfile == null ? NotFound() : Ok(updatedProfile);
        }
        /// <summary>
        /// Bildirimler. Eskiden ham Notification entity'si donuyordu ve bu uc
        /// NotificationService'i tamamen baypas ediyordu: metin okuyucunun
        /// dilinde YENIDEN URETILMIYOR (aktorun dilinde kalmis Message kolonu
        /// donuyordu), aktor bilgisi ve IsProfileAccessible bayragi hic yoktu.
        /// Artik /api/notifications ile AYNI servisten besleniyor.
        /// </summary>
        [HttpGet("me/notifications")]
        public async Task<IActionResult> GetMyNotifications()
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var notifications = await _notificationService.GetUserNotificationsAsync(userId);
            return Ok(notifications);
        }
        /// <summary>
        /// Kutlama sayfasinin verisi.
        ///
        /// URL'de VE govdede kullanici kimligi YOKTUR; kaynak yalnizca token'daki id.
        /// Boylece baskasinin verisine erisim yapisal olarak imkansiz: "sahiplik kontrolunu
        /// unutmak" diye bir risk kalmaz, cunku kontrol edilecek bir parametre yoktur.
        /// Dogum tarihi kayitli degilse 404.
        /// </summary>
        [HttpGet("me/birthday")]
        // Yanit kullanicinin gercek adini tasiyor. Bugun API onunde bir onbellek katmani
        // yok ama ileride bir CDN/proxy girerse bir kullanicinin adi baskasina servis
        // edilmesin diye acikca kapatiliyor.
        [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
        public async Task<IActionResult> GetMyBirthday()
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var birthday = await _profileService.GetBirthdayAsync(userId);

            return birthday == null ? NotFound() : Ok(birthday);
        }

        [HttpPut("me/message-setting")]
        public async Task<IActionResult> UpdateMyMessageSetting(UpdateMessageSettingDto settingDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _profileService.UpdateMessageSettingAsync(userId, settingDto.NewSetting);
            return NoContent();
        }
        /// <summary>
        /// "AI hesaplarla etkilesim" ayarini KAPATIR (riza geri alma). Acmak icin me/ai-consent.
        /// </summary>
        [HttpPut("me/ai-interaction")]
        public async Task<IActionResult> UpdateMyAiInteraction(UpdateAiInteractionDto dto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            try
            {
                await _profileService.UpdateAiInteractionAsync(userId, dto.Allow, dto.Source);
                return NoContent();
            }
            catch (InvalidOperationException ex) { return BadRequest(ex.Message); }
        }

        /// <summary>Acik AI etkilesiminin sinirlari (mesaj, yanit, takip, begeni). Guncel profil doner.</summary>
        [HttpPut("me/ai-preferences")]
        public async Task<IActionResult> UpdateMyAiPreferences(AiPreferencesDto dto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            try
            {
                var profile = await _profileService.UpdateAiPreferencesAsync(userId, dto);
                return profile == null ? NotFound() : Ok(profile);
            }
            catch (InvalidOperationException ex) { return BadRequest(ex.Message); }
        }

        /// <summary>
        /// AI etkilesimi acik riza onayi. Dogum tarihi profilde yoksa istekle gelir; 18 yas alti
        /// reddedilir. Basarili olursa guncel profil doner (istemci onbellegi bununla tazelenir).
        /// </summary>
        [HttpPost("me/ai-consent")]
        public async Task<IActionResult> GiveMyAiConsent(AiConsentDto dto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            try
            {
                var profile = await _profileService.GiveAiConsentAsync(userId, dto);
                return profile == null ? NotFound() : Ok(profile);
            }
            catch (InvalidOperationException ex) { return BadRequest(ex.Message); }
        }
        [HttpPut("me/visibility")]
        public async Task<IActionResult> UpdateMyProfileVisibility(UpdateProfileVisibilityDto visibilityDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _profileService.UpdateProfileVisibilityAsync(userId, visibilityDto.NewVisibility);
            return NoContent();
        }
        [HttpPut("me/post-visibility")]
        public async Task<IActionResult> UpdateMyPostVisibility(UpdatePostVisibilityDto dto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _profileService.UpdatePostVisibilityAsync(userId, dto.NewVisibility);
            return NoContent();
        }
        [HttpPut("me/post-reply-permission")]
        public async Task<IActionResult> UpdateMyPostReplyPermission(UpdatePostReplyPermissionDto dto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _profileService.UpdatePostReplyPermissionAsync(userId, dto.NewPermission);
            return NoContent();
        }
        [HttpDelete("me")]
        public async Task<IActionResult> DeleteMyAccount()
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            await _profileService.AnonymizeUserAsync(userId);

            return NoContent();
        }
        [HttpGet("me/export-data")]
        public async Task<IActionResult> ExportMyData()
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var data = await _profileService.GetUserDataForExportAsync(userId);

            var fileName = $"gghub_data_{userId}_{DateTime.UtcNow:yyyyMMdd}.json";
            var jsonString = JsonSerializer.Serialize(data, new JsonSerializerOptions { WriteIndented = true });
            var bytes = Encoding.UTF8.GetBytes(jsonString);

            return File(bytes, "application/json", fileName);
        }
    }
}