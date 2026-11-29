using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GGHub.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddAiInteractionPreferences : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Mevcut kullanicilarin bugunku duzeni degismesin diye takip ve begeni ACIK baslar (arac false uretiyor).
            migrationBuilder.AddColumn<bool>(
                name: "AiFollowEnabled",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<bool>(
                name: "AiLikeEnabled",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<int>(
                name: "AiMessageLevel",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "AiReplyLevel",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "IsSolicited",
                table: "AiAgentTasks",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AiFollowEnabled",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "AiLikeEnabled",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "AiMessageLevel",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "AiReplyLevel",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "IsSolicited",
                table: "AiAgentTasks");
        }
    }
}
