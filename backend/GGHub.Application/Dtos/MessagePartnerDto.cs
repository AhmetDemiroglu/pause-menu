namespace GGHub.Application.Dtos
{
    /// <summary>
    /// Sohbetin karsi tarafi ve bu kullanicinin ona SIMDI yazip yazamayacagi. Sohbet ekrani yazma
    /// alanini buna gore acar ya da sebebiyle kilitler. Kural SendMessageAsync ile ayni yerden gelir.
    /// </summary>
    public class MessagePartnerDto
    {
        /// <summary>Hesap silinmis ya da yoksa null.</summary>
        public UserDto? Partner { get; set; }

        /// <summary>MessagePartnerStates degerlerinden biri.</summary>
        public string State { get; set; } = MessagePartnerStates.Open;

        /// <summary>Karsi taraf AI botuysa bu kullanicinin etkilesim engeli (AiInteractionBlockReasons) ya da null.</summary>
        public string? AiInteractionBlockReason { get; set; }
    }

    public static class MessagePartnerStates
    {
        public const string Open = "open";
        /// <summary>Hesap silinmis ya da hic yok.</summary>
        public const string Unavailable = "unavailable";
        /// <summary>Ben onu engelledim.</summary>
        public const string BlockedByMe = "blockedByMe";
        /// <summary>O beni engelledi.</summary>
        public const string BlockedMe = "blockedMe";
        /// <summary>Mesajlari herkese kapali.</summary>
        public const string NotAccepting = "notAccepting";
        /// <summary>Yalniz takip ettiklerinden mesaj aliyor ve beni takip etmiyor.</summary>
        public const string FollowingOnly = "followingOnly";
    }
}
