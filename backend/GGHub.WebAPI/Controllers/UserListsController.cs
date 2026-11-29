using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Localization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace GGHub.WebAPI.Controllers
{
    [Route("api/user-lists")]
    [ApiController]
    [Authorize]
    public class UserListsController : ControllerBase
    {
        private readonly IUserListService _userListService;
        private readonly ISocialService _socialService;
        private readonly IProfileService _profileService;

        public UserListsController(
            IUserListService userListService,
            INotificationService notificationService,
            IGameService gameService,
            ISocialService socialService,
            IProfileService profileService)
        {
            _userListService = userListService;
            _socialService = socialService;
            _profileService = profileService;
        }

        [HttpPost("/api/user-lists")]
        public async Task<IActionResult> CreateList(UserListForCreationDto listDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

            try
            {
                var createdList = await _userListService.CreateListAsync(listDto, userId);
                return StatusCode(201, createdList);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpPost("/api/user-lists/{listId}/games")]
        public async Task<IActionResult> AddGameToList(int listId, AddGameToListDto addGameDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

            try
            {
                await _userListService.AddGameToListAsync(listId, addGameDto.GameId, userId);
                return Ok();
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(ex.Message);
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpGet("/api/user-lists")]
        public async Task<IActionResult> GetMyLists([FromQuery] int? gameId = null)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var lists = await _userListService.GetListsForUserAsync(userId, gameId);
            return Ok(lists);
        }

        [HttpGet("{listId}/my-detail")]
        public async Task<IActionResult> GetMyListDetail(int listId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var list = await _userListService.GetMyListDetailAsync(listId, userId);

            if (list == null)
            {
                return NotFound(AppText.Get("lists.notFoundOrUnauthorized"));
            }

            return Ok(list);
        }

        [HttpGet("{listId}")]
        [AllowAnonymous]
        public async Task<IActionResult> GetListDetail(int listId)
        {
            int? currentUserId = null;
            var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
            if (userIdClaim != null)
            {
                currentUserId = int.Parse(userIdClaim.Value);
            }

            try
            {
                var listDetail = await _userListService.GetListDetailAsync(listId, currentUserId);
                return Ok(listDetail);
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(ex.Message);
            }
            catch (UnauthorizedAccessException ex)
            {
                if (currentUserId == null)
                {
                    return Unauthorized(new { message = ex.Message });
                }

                return StatusCode(StatusCodes.Status403Forbidden, new { message = ex.Message });
            }
        }

        [HttpGet("public")]
        [AllowAnonymous]
        public async Task<IActionResult> GetPublicLists([FromQuery] ListQueryParams query)
        {
            int? currentUserId = null;
            var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
            if (userIdClaim != null)
            {
                currentUserId = int.Parse(userIdClaim.Value);
            }

            var result = await _userListService.GetPublicListsAsync(query, currentUserId);
            return Ok(result);
        }

        [HttpGet("followed-by/{username}")]
        public async Task<IActionResult> GetFollowedLists(string username, [FromQuery] ListQueryParams queryParams)
        {
            var currentUserIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
            if (currentUserIdClaim == null)
            {
                return Unauthorized();
            }

            var currentUserId = int.Parse(currentUserIdClaim.Value);

            // Profil izleyiciyle birlikte cozulur: kimliksiz cagri engeli hic gormuyordu. Engelde profil
            // kabugu doner, icerigi (bu sekme) servis bos verir.
            var targetUserProfile = await _profileService.GetProfileByUsernameAsync(username, currentUserId);
            if (targetUserProfile == null)
            {
                return NotFound(AppText.Get("common.userNotFound"));
            }

            var targetUserId = targetUserProfile.Id;
            var result = await _userListService.GetFollowedListsByUserAsync(targetUserId, currentUserId, queryParams);
            return Ok(result);
        }

        [HttpGet("followed-by-me")]
        public async Task<IActionResult> GetMyFollowedLists([FromQuery] ListQueryParams queryParams)
        {
            var currentUserIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
            if (currentUserIdClaim == null)
            {
                return Unauthorized();
            }

            var currentUserId = int.Parse(currentUserIdClaim.Value);
            var result = await _userListService.GetFollowedListsByUserAsync(currentUserId, currentUserId, queryParams);
            return Ok(result);
        }

        [HttpDelete("{listId}/games/{gameId}")]
        public async Task<IActionResult> RemoveGameFromList(int listId, int gameId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var success = await _userListService.RemoveGameFromListAsync(listId, gameId, userId);

            if (!success)
            {
                return NotFound();
            }

            return NoContent();
        }

        [HttpPost("{listId}/follow")]
        public async Task<IActionResult> FollowList(int listId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var success = await _socialService.FollowListAsync(userId, listId);
            return success ? Ok() : BadRequest(AppText.Get("common.invalidAction"));
        }

        [HttpDelete("{listId}/follow")]
        public async Task<IActionResult> UnfollowList(int listId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var success = await _socialService.UnfollowListAsync(userId, listId);
            return success ? NoContent() : BadRequest(AppText.Get("common.invalidAction"));
        }

        [HttpPut("{listId}")]
        public async Task<IActionResult> UpdateList(int listId, [FromBody] UserListForUpdateDto listDto)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

            try
            {
                var success = await _userListService.UpdateListAsync(listId, listDto, userId);
                if (success)
                {
                    return NoContent();
                }

                return BadRequest(AppText.Get("lists.updateFailed"));
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(ex.Message);
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [HttpDelete("{listId}")]
        public async Task<IActionResult> DeleteList(int listId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

            try
            {
                var success = await _userListService.DeleteListAsync(listId, userId);
                if (success)
                {
                    return NoContent();
                }

                return BadRequest(AppText.Get("lists.deleteFailed"));
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(ex.Message);
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { message = ex.Message });
            }
        }

        [HttpPost("wishlist/{gameId}")]
        [Authorize]
        public async Task<IActionResult> ToggleWishlist(int gameId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var isAdded = await _userListService.ToggleWishlistAsync(userId, gameId);

            return Ok(new
            {
                IsAdded = isAdded,
                Message = AppText.Get(isAdded ? "lists.wishlistAdded" : "lists.wishlistRemoved"),
            });
        }

        [HttpGet("wishlist/{gameId}/status")]
        [Authorize]
        public async Task<IActionResult> GetWishlistStatus(int gameId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var exists = await _userListService.CheckWishlistStatusAsync(userId, gameId);

            return Ok(new { isInWishlist = exists });
        }

        [HttpGet("wishlist")]
        [Authorize]
        public async Task<IActionResult> GetMyWishlist()
        {
            int? currentUserId = null;
            var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
            if (userIdClaim != null)
            {
                currentUserId = int.Parse(userIdClaim.Value);
            }

            if (currentUserId == null)
            {
                return Unauthorized(new { message = AppText.Get("lists.loginRequired") });
            }

            var wishlist = await _userListService.GetWishlistForUserAsync(currentUserId.Value);
            return Ok(wishlist);
        }

        [HttpGet("user/{username}")]
        [AllowAnonymous]
        public async Task<IActionResult> GetListsByUsername(string username)
        {
            int? currentUserId = null;
            if (User.Identity != null && User.Identity.IsAuthenticated)
            {
                var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
                if (userIdClaim != null && int.TryParse(userIdClaim.Value, out var parsedId))
                {
                    currentUserId = parsedId;
                }
            }

            var lists = await _userListService.GetListsByUsernameAsync(username, currentUserId);
            return Ok(lists);
        }

        [HttpPost("favorites/{gameId}")]
        [Authorize]
        public async Task<IActionResult> ToggleFavorite(int gameId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);

            try
            {
                var isAdded = await _userListService.ToggleFavoriteAsync(userId, gameId);
                return Ok(new
                {
                    IsAdded = isAdded,
                    Message = AppText.Get(isAdded ? "lists.favoriteAdded" : "lists.favoriteRemoved"),
                });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpGet("favorites/{gameId}/status")]
        [Authorize]
        public async Task<IActionResult> GetFavoriteStatus(int gameId)
        {
            var userId = int.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
            var exists = await _userListService.CheckFavoriteStatusAsync(userId, gameId);
            return Ok(new { isFavorite = exists });
        }

        [HttpGet("user/{username}/favorites")]
        [AllowAnonymous]
        public async Task<IActionResult> GetUserFavorites(string username)
        {
            int? currentUserId = null;
            if (User.Identity != null && User.Identity.IsAuthenticated)
            {
                var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier);
                if (userIdClaim != null && int.TryParse(userIdClaim.Value, out var parsedId))
                {
                    currentUserId = parsedId;
                }
            }

            var list = await _userListService.GetFavoritesListByUsernameAsync(username, currentUserId);
            return Ok(list);
        }
    }
}
