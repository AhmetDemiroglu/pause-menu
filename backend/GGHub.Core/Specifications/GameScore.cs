using System.Linq.Expressions;
using GGHub.Core.Entities;

namespace GGHub.Core.Specifications
{
    /// <summary>
    /// Bir incelemenin oyunun Pause Menu puanina (Game.AverageRating / RatingCount ve oyun
    /// sayfasindaki canli ozet) girip girmedigi. TEK kaynak: canli ozet, saklanan ortalama ve
    /// toplu yeniden hesaplama (Infrastructure/Persistence/GameRatingStats) bunu kullanir.
    ///
    /// - AI bot puani girmez: botlar gercek kullanici gorusunun yerine gecmemeli.
    /// - Banli ve silinmis hesabin puani girmez: incelemesi oyun sayfasinda listelenmiyor,
    ///   puani da ortalamayi tasimamali. Ban kalkinca puan geri girer (AdminService yeniden hesaplar).
    /// - Profili gizli (Sadece ben / Sadece takipcilerim) olanin puani GIRER: gorus gercek, yalniz
    ///   metni ve kimligi gizli. Oyun sayfasi bu farki "N inceleme gizlilik ayarlari nedeniyle
    ///   gosterilmiyor" diye yazar (web review-list, mobil game/[id]).
    /// </summary>
    public static class GameScore
    {
        public static readonly Expression<Func<Review, bool>> Counts =
            r => !r.User.IsAiAgent && !r.User.IsBanned && !r.User.IsDeleted;
    }
}
