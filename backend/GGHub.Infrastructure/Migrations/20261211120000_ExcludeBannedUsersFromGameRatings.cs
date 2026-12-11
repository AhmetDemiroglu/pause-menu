using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GGHub.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class ExcludeBannedUsersFromGameRatings : Migration
    {
        /// <summary>Testler de ayni SQL'i calistirir (GameRatingTests).</summary>
        public const string RecalculateSql = @"
UPDATE ""Games"" AS g
SET ""RatingCount"" = s.""Cnt"",
    ""AverageRating"" = s.""Avg""
FROM (
    SELECT t.""GameId"",
           COUNT(r.""Id"")::int AS ""Cnt"",
           COALESCE(AVG(r.""Rating""), 0)::double precision AS ""Avg""
    FROM (
        SELECT DISTINCT r0.""GameId""
        FROM ""Reviews"" r0
        JOIN ""Users"" u0 ON u0.""Id"" = r0.""UserId""
        WHERE u0.""IsBanned"" OR u0.""IsDeleted""
    ) AS t
    LEFT JOIN ""Reviews"" r ON r.""GameId"" = t.""GameId""
        AND EXISTS (
            SELECT 1 FROM ""Users"" u
            WHERE u.""Id"" = r.""UserId""
              AND NOT u.""IsAiAgent"" AND NOT u.""IsBanned"" AND NOT u.""IsDeleted"")
    GROUP BY t.""GameId""
) AS s
WHERE g.""Id"" = s.""GameId"";";

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Saklanan oyun puani (Games.AverageRating / RatingCount) banli ve silinmis hesaplarin
            // puanini da sayiyordu; incelemeleri oyun sayfasinda listelenmedigi icin "puan var, inceleme
            // yok" gorunuyordu. Kural artik GameScore.Counts: bot, banli ve silinmis hesap disarida.
            // Yalniz boyle bir incelemesi olan oyunlar yeniden hesaplanir. Tekrar calistirilabilir.
            migrationBuilder.Sql(RecalculateSql);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Veri duzeltmesi; geri alinmaz.
        }
    }
}
