using GGHub.Core.Specifications;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Persistence
{
    /// <summary>
    /// Saklanan oyun puanini (Game.AverageRating / RatingCount) verilen oyunlar icin bastan hesaplar.
    /// Hangi incelemenin sayildigi GameScore.Counts'ta. Inceleme yazilip silinince ReviewService kendi
    /// hesabini yapar; burasi incelemenin kendisi degismeden sayilip sayilmamasi degisen durumlar icin:
    /// ban, ban kaldirma, hesap silme temizligi.
    /// </summary>
    public static class GameRatingStats
    {
        public static async Task RecalculateAsync(GGHubDbContext db, IReadOnlyCollection<int> gameIds, CancellationToken ct = default)
        {
            if (gameIds.Count == 0) return;

            await db.Games.Where(g => gameIds.Contains(g.Id))
                .ExecuteUpdateAsync(s => s
                    .SetProperty(g => g.RatingCount, g => db.Reviews.Where(GameScore.Counts).Count(r => r.GameId == g.Id))
                    .SetProperty(g => g.AverageRating, g => db.Reviews
                        .Where(GameScore.Counts)
                        .Where(r => r.GameId == g.Id)
                        .Average(r => (double?)r.Rating) ?? 0), ct);
        }

        /// <summary>Kullanicinin inceleme yazdigi butun oyunlar.</summary>
        public static async Task RecalculateForUserAsync(GGHubDbContext db, int userId, CancellationToken ct = default)
        {
            var gameIds = await db.Reviews
                .Where(r => r.UserId == userId)
                .Select(r => r.GameId)
                .Distinct()
                .ToListAsync(ct);

            await RecalculateAsync(db, gameIds, ct);
        }
    }
}
