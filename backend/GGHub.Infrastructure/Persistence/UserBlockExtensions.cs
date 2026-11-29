using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;

namespace GGHub.Infrastructure.Persistence
{
    /// <summary>
    /// Engellemenin TEK kaynagi. Kural her yerde ayni: engel hangi yonde olursa olsun iki taraf
    /// birbirinin icerigini gormez, icerigine yazmaz ve birbirine bildirim uretmez.
    ///
    /// Bu kontrol eskiden her serviste elle kopyalaniyordu ve kopyasi olmayan uclar (liste yorumlari,
    /// liste kesfi, arama, takipci listeleri, liderlik, inceleme linki...) engeli hic bilmiyordu.
    ///   - Sorguda suzmek icin: WhereNotBlockedWith (her varlik icin sahibinin kimligi verilir).
    ///   - Bellekte suzmek icin (yorum agaci, onbellekten gelen satirlar): GetBlockedIdsAsync.
    ///   - Tek kisiye karsi kontrol icin: AreBlockedAsync.
    ///
    /// Girissiz ziyaretcinin engeli yoktur: viewerId null ise hicbir sey elenmez. Izleyiciler arasi
    /// ORTAK onbelleklerde suzgec onbellegin icine DEGIL, okunduktan sonrasina konur; aksi halde bir
    /// izleyicinin engeli herkesin sonucundan satir silerdi.
    /// </summary>
    public static class UserBlockExtensions
    {
        /// <summary>viewerId ile arasinda (iki yonden biriyle) engel olan kullanicilarin kimlikleri.</summary>
        public static IQueryable<int> BlockedIdsOf(this GGHubDbContext context, int viewerId) =>
            context.UserBlocks
                .Where(b => b.BlockerId == viewerId || b.BlockedId == viewerId)
                .Select(b => b.BlockerId == viewerId ? b.BlockedId : b.BlockerId);

        /// <summary>BlockedIdsOf'un bellege alinmis hali; girissiz ziyaretcide bos kume.</summary>
        public static async Task<HashSet<int>> GetBlockedIdsAsync(
            this GGHubDbContext context, int? viewerId, CancellationToken cancellationToken = default)
        {
            if (viewerId is not int viewer) return new HashSet<int>();
            return (await context.BlockedIdsOf(viewer).ToListAsync(cancellationToken)).ToHashSet();
        }

        /// <summary>Iki kullanici arasinda, hangi yonde olursa olsun, engel var mi.</summary>
        public static Task<bool> AreBlockedAsync(
            this GGHubDbContext context, int userA, int userB, CancellationToken cancellationToken = default) =>
            context.UserBlocks.AsNoTracking().AnyAsync(b =>
                (b.BlockerId == userA && b.BlockedId == userB) ||
                (b.BlockerId == userB && b.BlockedId == userA), cancellationToken);

        /// <summary>
        /// Sahibi (ownerId) ile viewerId arasinda engel olan satirlari eler. Alt sorgu izleyici basina
        /// BIR kez calisir (satira bagli degil), engel listesi kisa oldugu icin maliyeti yok denecek kadardir.
        /// </summary>
        public static IQueryable<T> WhereNotBlockedWith<T>(
            this IQueryable<T> source,
            GGHubDbContext context,
            int? viewerId,
            Expression<Func<T, int>> ownerId)
        {
            if (viewerId is not int viewer) return source;

            // row => !blockedIds.Contains(ownerId(row)); EF bunu "NOT IN (SELECT ...)" olarak cevirir.
            var isBlocked = Expression.Call(
                typeof(Queryable), nameof(Queryable.Contains), new[] { typeof(int) },
                context.BlockedIdsOf(viewer).Expression, ownerId.Body);

            return source.Where(Expression.Lambda<Func<T, bool>>(Expression.Not(isBlocked), ownerId.Parameters));
        }
    }
}
