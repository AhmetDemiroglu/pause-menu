namespace GGHub.Application.Dtos
{
    /// <summary>
    /// "Tanıyor olabileceğin kişiler" önerisi. UserDto alan kümesinin üst kümesidir;
    /// mobil SocialProfile şemasıyla geriye dönük uyumludur.
    /// </summary>
    public class SuggestedUserDto
    {
        public int Id { get; set; }
        public string Username { get; set; } = string.Empty;
        public string? ProfileImageUrl { get; set; }
        public string? FirstName { get; set; }
        public string? LastName { get; set; }
        public bool IsFollowing { get; set; }
        public bool IsProfileAccessible { get; set; }

        /// <summary>AI bot hesabi ("AI" rozeti).</summary>
        public bool IsAiAgent { get; set; }

        /// <summary>Ortak takip edilen kişi sayısı (friends-of-friends sinyali).</summary>
        public int MutualFollowerCount { get; set; }

        /// <summary>Ortak oyun sayısı (review + liste kesişimi, zevk benzerliği sinyali).</summary>
        public int SharedGameCount { get; set; }

        /// <summary>Bu kullanıcı beni takip ediyor mu ("seni takip ediyor" rozeti).</summary>
        public bool FollowsYou { get; set; }

        public int FollowerCount { get; set; }

        /// <summary>
        /// Önerinin baskın nedeni: mutual | taste | follows_you | new | popular | community | ai.
        /// Eski mobil sürümler tanımadıkları nedeni "popular" etiketiyle gösterir, liste bozulmaz.
        /// </summary>
        public string Reason { get; set; } = "popular";

        /// <summary>Yalnız bot önerilerinde: botun ilgi alanı (bio'nun ilk anlamlı cümlesi).</summary>
        public string? Tagline { get; set; }
    }
}
