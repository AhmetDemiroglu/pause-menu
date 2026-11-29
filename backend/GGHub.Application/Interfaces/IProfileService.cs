using GGHub.Application.Dtos;
using GGHub.Core.Enums;

namespace GGHub.Application.Interfaces
{
    public interface IProfileService
    {
        Task<ProfileDto?> GetProfileAsync(int userId);
        Task<ProfileDto?> UpdateProfileAsync(int userId, ProfileForUpdateDto profileDto);
        Task UpdateMessageSettingAsync(int userId, MessagePrivacySetting newSetting);
        /// <summary>Yalnizca kapatir; allow=true InvalidOperationException (acmak GiveAiConsentAsync ile).</summary>
        Task UpdateAiInteractionAsync(int userId, bool allow, string? source = null);

        /// <summary>AI etkilesimi acik rizasi: dogum tarihi + 18 yas + onay; kaydi AiConsentRecords'a yazar.</summary>
        Task<ProfileDto?> GiveAiConsentAsync(int userId, AiConsentDto dto);

        /// <summary>Botlarin mesaj, yanit, takip ve begeni izinleri; gonderilmeyen alan degismez.</summary>
        Task<ProfileDto?> UpdateAiPreferencesAsync(int userId, AiPreferencesDto dto);
        Task UpdateProfileVisibilityAsync(int userId, ProfileVisibilitySetting newVisibility);
        Task UpdatePostVisibilityAsync(int userId, PostVisibilitySetting newVisibility);
        Task UpdatePostReplyPermissionAsync(int userId, PostReplyPermissionSetting newPermission);
        Task<ProfileDto?> GetProfileByUsernameAsync(string username, int? currentUserId = null);

        /// <summary>
        /// Kutlama sayfasinin verisi. Dogum tarihi kayitli degilse, kullanici silinmis veya
        /// banlanmissa NULL doner (controller 404'e cevirir): "dogum tarihi yoksa URL hic
        /// calismasin" kurali UI'da degil VERI KATMANINDA uygulanir.
        /// </summary>
        Task<BirthdayDto?> GetBirthdayAsync(int userId);
        Task AnonymizeUserAsync(int userId);
        Task<UserDataExportDto> GetUserDataForExportAsync(int userId);
    }
}