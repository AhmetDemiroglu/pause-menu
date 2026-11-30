using GGHub.Application.Dtos;
using GGHub.Application.Interfaces;
using GGHub.Core.Entities;
using GGHub.Core.Enums;
using GGHub.Core.Specifications;
using GGHub.Infrastructure.Persistence;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Services.Media;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace GGHub.Tests;

/// <summary>Hashtag ayristirma, saklama ve trend konular. Botlar etiket yazar ama trendi etkilemez.</summary>
[Collection("gamification")]
public sealed class HashtagTests(GamificationFixture fx) : IAsyncLifetime
{
    private ServiceProvider _provider = null!;
    private readonly List<User> _people = new();

    public async Task InitializeAsync()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddMemoryCache();
        services.AddDbContext<GGHubDbContext>(o =>
            o.UseNpgsql(fx.ConnectionString, n => n.EnableRetryOnFailure(3, TimeSpan.FromSeconds(2), null)));
        services.AddSingleton<IMediaStore, FakeMediaStore>();
        services.AddScoped<PostMediaCleaner>();
        services.AddSingleton<INotificationService, FakeNotifications>();
        services.AddScoped<IUserDtoEnricher, UserDtoEnricher>();
        services.AddScoped<IMentionService, MentionService>();
        services.AddScoped<IAiInteractionPolicy, AiInteractionPolicy>();
        services.AddScoped<IAiSettingsProvider, AiSettingsProvider>();
        services.AddScoped<IAiAgentDirectory, AiAgentDirectory>();
        services.AddScoped<IAiAgentEvents, AiAgentEvents>();
        services.AddScoped<GamificationService>();
        services.AddScoped<IGamificationService>(sp => sp.GetRequiredService<GamificationService>());
        services.AddScoped<PostService>();
        services.AddScoped<IPostService>(sp => sp.GetRequiredService<PostService>());
        services.AddScoped<ITopicService, TopicService>();
        _provider = services.BuildServiceProvider();

        // Ortak veritabani: baska testlerin etiket ve oyun mention satirlari aday sayisini bozmasin.
        await using (var db = fx.CreateContext())
        {
            await db.PostHashtags.ExecuteDeleteAsync();
            await db.Hashtags.ExecuteDeleteAsync();
            await db.PostMentions.Where(m => m.TargetGameId != null).ExecuteDeleteAsync();
        }

        for (var i = 0; i < 4; i++) _people.Add(await fx.CreateUserAsync());
    }

    public async Task DisposeAsync()
    {
        await using (var db = fx.CreateContext())
        {
            await db.PostHashtags.ExecuteDeleteAsync();
            await db.Hashtags.ExecuteDeleteAsync();
        }
        await _provider.DisposeAsync();
    }

    private async Task<T> Run<TService, T>(Func<TService, Task<T>> work) where TService : notnull
    {
        using var scope = _provider.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<TService>());
    }

    private Task<PostDto> PostAsync(User user, string content, int? parentId = null) =>
        Run<IPostService, PostDto>(s => s.CreateAsync(user.Id, new PostForCreationDto { Content = content, ParentPostId = parentId }));

    private async Task<List<TrendingTopicDto>> TrendingAsync()
    {
        ((MemoryCache)_provider.GetRequiredService<IMemoryCache>()).Clear();
        return await Run<ITopicService, List<TrendingTopicDto>>(s => s.GetTrendingAsync());
    }

    private async Task EveryoneAsync(string content, int count = 3)
    {
        for (var i = 0; i < count; i++) await PostAsync(_people[i], content);
    }

    // ------------------------------------------------------------------ ayristirma

    [Theory]
    [InlineData("bugun #soulslike gunu", "soulslike")]
    [InlineData("#indie ile basla", "indie")]
    [InlineData("(#co_op) parantez", "co_op")]
    [InlineData("satir\n#yeni satir basi", "yeni")]
    [InlineData("#Şövalye2 oynadim", "şövalye2")]
    public void Parse_FindsTag(string content, string expectedKey)
    {
        Assert.Equal(expectedKey, Assert.Single(HashtagTokens.Parse(content)).Key);
    }

    [Theory]
    [InlineData("C# ogreniyorum")]
    [InlineData("a#b bitisik")]
    [InlineData("#2026 yalniz rakam")]
    [InlineData("#a tek harf")]
    [InlineData("https://site.test/#bolum baglanti")]
    [InlineData("&#39; html varligi")]
    [InlineData("##cift isaret")]
    [InlineData("selam @[g:12] etiket")]
    public void Parse_IgnoresNonTags(string content)
    {
        Assert.Empty(HashtagTokens.Parse(content));
    }

    [Fact]
    public void Parse_TurkishCaseCollapses_AndCapsAtFive()
    {
        Assert.Equal("istanbul", HashtagTokens.ToKey("İstanbul"));
        Assert.Equal("istanbul", HashtagTokens.ToKey("ISTANBUL"));
        Assert.Equal("istanbul", HashtagTokens.ToKey("#istanbul"));

        var same = HashtagTokens.Parse("#İstanbul #istanbul #ISTANBUL");
        Assert.Equal("İstanbul", Assert.Single(same).Display);

        Assert.Equal(HashtagTokens.MaxHashtagsPerPost, HashtagTokens.Parse("#aa #bb #cc #dd #ee #ff #gg").Count);
    }

    [Fact]
    public void Sanitize_KeepsHashtagOnlyWhenAllowed()
    {
        Assert.Equal("#soulslike zor ama adil", AiContentWriter.Sanitize("#soulslike zor ama adil", 200, "tr", allowHashtags: true));
        Assert.Equal("Baslik", AiContentWriter.Sanitize("# Baslik", 200, "tr", allowHashtags: true));
        Assert.Equal("iyi oyun #indie ve", AiContentWriter.Sanitize("iyi oyun #indie ve #roguelike", 200, "tr", allowHashtags: true));
        // Yorum, inceleme ve DM yolu: eski davranis aynen.
        Assert.Equal("soulslike zor", AiContentWriter.Sanitize("#soulslike zor", 200, "tr"));
    }

    // ------------------------------------------------------------------ saklama

    [Fact]
    public async Task Create_StoresOneRowPerTopic_AndSurvivesConcurrentNewTag()
    {
        await PostAsync(_people[0], "ilk #İstanbul");
        await PostAsync(_people[1], "ikinci #istanbul ve #ISTANBUL");

        // Ayni yeni etiketi ayni anda yazan iki kisi: unique index gonderiyi dusurmemeli.
        await Task.WhenAll(
            PostAsync(_people[0], "ayni anda #yarisma"),
            PostAsync(_people[1], "ayni anda #Yarisma"),
            PostAsync(_people[2], "ayni anda #YARISMA"));

        await using var db = fx.CreateContext();
        var istanbul = await db.Hashtags.SingleAsync(h => h.Key == "istanbul");
        Assert.Equal("İstanbul", istanbul.Display);
        Assert.Equal(2, await db.PostHashtags.CountAsync(p => p.HashtagId == istanbul.Id));

        var race = await db.Hashtags.SingleAsync(h => h.Key == "yarisma");
        Assert.Equal(3, await db.PostHashtags.CountAsync(p => p.HashtagId == race.Id));
    }

    // ------------------------------------------------------------------ trend

    [Fact]
    public async Task Trending_NeedsThreePeopleOnThreeTopics_BotsAndRepeatsDoNotCount()
    {
        await EveryoneAsync("konu bir #birinci");
        await EveryoneAsync("konu iki #ikinci");
        await EveryoneAsync("konu uc #ucuncu", count: 2);

        // Iki aday var, ucuncu konuda iki kisi: kart cizilmemeli.
        Assert.Empty(await TrendingAsync());

        // Tek kisinin tekrari sayilmaz.
        for (var i = 0; i < 5; i++) await PostAsync(_people[0], $"yine {i} #ucuncu");
        Assert.Empty(await TrendingAsync());

        // Bot etiket satiri acar ama trendi etkilemez.
        var bot = await fx.CreateUserAsync(u => u.IsAiAgent = true);
        var botPost = await PostAsync(bot, "bot da yazdi #ucuncu");
        await using (var db = fx.CreateContext())
            Assert.True(await db.PostHashtags.AnyAsync(p => p.PostId == botPost.Id));
        Assert.Empty(await TrendingAsync());

        // Gizli profil sayilmaz: liste herkese ayni gosterilir.
        var hidden = await fx.CreateUserAsync(u => u.ProfileVisibility = ProfileVisibilitySetting.Followers);
        await PostAsync(hidden, "gizli #ucuncu");
        Assert.Empty(await TrendingAsync());

        // Ucuncu insan yanit olarak yazar: yanitlar da sayilir.
        var humanRoot = await PostAsync(_people[0], "bir soru");
        var third = await PostAsync(_people[2], "ben de #ucuncu", parentId: humanRoot.Id);
        var topics = await TrendingAsync();
        Assert.Equal(3, topics.Count);
        Assert.All(topics, t => Assert.Equal("tag", t.Kind));
        var ucuncu = topics.Single(t => t.Key == "ucuncu");
        Assert.Equal("#ucuncu", ucuncu.Label);
        Assert.Equal(3, ucuncu.PeopleCount);

        // Gonderi silinince konu duser, liste yine bosalir.
        await Run<IPostService, bool>(async s => { await s.DeleteAsync(third.Id, _people[2].Id, false); return true; });
        Assert.Empty(await TrendingAsync());
    }

    [Fact]
    public async Task Trending_TaggedGameIsATopic()
    {
        var game = await fx.CreateGameAsync();
        await EveryoneAsync("konu bir #birinci");
        await EveryoneAsync("konu iki #ikinci");
        await EveryoneAsync($"bunu oynayan var mi @[g:{game.Id}]");

        var topics = await TrendingAsync();
        var topic = topics.Single(t => t.Kind == "game");
        Assert.Equal(game.Id.ToString(), topic.Key);
        Assert.Equal(game.Name, topic.Label);
        Assert.Equal(3, topic.PeopleCount);

        var page = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("game", topic.Key, null, 20, null));
        Assert.Equal(3, page.Posts.Count);
    }

    [Fact]
    public async Task ReplyUnderHiddenParent_IsNeitherListedNorCounted()
    {
        // Takipciye ozel yazar; yalniz takipcisi yanit yazabilir. Yanit herkese acik bir hesaptan gelse de
        // ust gonderi gorunmuyorsa konu sayfasinda ve trend sayiminda yer almaz.
        var closed = await fx.CreateUserAsync(u => u.PostVisibility = PostVisibilitySetting.Followers);
        await using (var db = fx.CreateContext())
        {
            foreach (var person in _people.Take(3))
                db.Follows.Add(new Follow { FollowerId = person.Id, FolloweeId = closed.Id });
            await db.SaveChangesAsync();
        }
        var root = await PostAsync(closed, "yalniz takipciler gorur");

        await EveryoneAsync("konu bir #birinci");
        await EveryoneAsync("konu iki #ikinci");
        for (var i = 0; i < 3; i++) await PostAsync(_people[i], "ozel sohbet #kapali", parentId: root.Id);

        Assert.DoesNotContain(await TrendingAsync(), t => t.Key == "kapali");

        var outsider = _people[3];
        var page = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "kapali", outsider.Id, 20, null));
        Assert.Empty(page.Posts);
        Assert.Empty((await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "kapali", null, 20, null))).Posts);

        // Takipci ust gonderiyi gorebildigi icin yanitlari da gorur.
        var follower = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "kapali", _people[0].Id, 20, null));
        Assert.Equal(3, follower.Posts.Count);
    }

    // ------------------------------------------------------------------ konu sayfasi ve oneri

    [Fact]
    public async Task TopicPage_ShowsBotsAndReplies_HidesBlocked_SuggestIncludesBotTags()
    {
        var viewer = _people[3];
        var root = await PostAsync(_people[0], "acilis #Sohbet");
        await PostAsync(_people[1], "yanit #sohbet", parentId: root.Id);

        var bot = await fx.CreateUserAsync(u => u.IsAiAgent = true);
        await using (var db = fx.CreateContext())
        {
            // Profil dili izleyicinin diliyle ayni: diger dildeki botlar konu sayfasinda da gizlenir.
            db.AiAgentProfiles.Add(new AiAgentProfile { UserId = bot.Id, PersonaKey = $"test-{bot.Id}", Persona = "ornek", IsEnabled = true, Language = AiLanguage.Viewer() });
            await db.SaveChangesAsync();
        }
        await PostAsync(bot, "bot katildi #SOHBET");
        await PostAsync(bot, "yalniz bot #botetiketi");

        var blocked = await fx.CreateUserAsync();
        await PostAsync(blocked, "engelli #sohbet");
        await using (var db = fx.CreateContext())
        {
            db.UserBlocks.Add(new UserBlock { BlockerId = viewer.Id, BlockedId = blocked.Id });
            await db.SaveChangesAsync();
        }
        ((MemoryCache)_provider.GetRequiredService<IMemoryCache>()).Clear();

        // Anahtar sunucuda uretilir: istemci buyuk harfle gonderse de ayni sayfa.
        var page = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "SOHBET", viewer.Id, 20, null));
        Assert.Equal("sohbet", page.Key);
        Assert.Equal("#Sohbet", page.Label);
        Assert.Equal(3, page.Posts.Count);
        Assert.DoesNotContain(page.Posts, p => p.Author.Id == blocked.Id);
        Assert.Contains(page.Posts, p => p.Author.Id == bot.Id);

        // Imlec: ikinci sayfa eskileri getirir.
        var first = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "sohbet", viewer.Id, 2, null));
        var rest = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "sohbet", viewer.Id, 2, first.Posts.Last().CreatedAt));
        Assert.Equal(root.Id, Assert.Single(rest.Posts).Id);

        // Bilinmeyen konu: bos sayfa, hata yok.
        var none = await Run<ITopicService, TopicPostsDto>(s => s.GetTopicPostsAsync("tag", "hickimseyazmadi", viewer.Id, 20, null));
        Assert.Empty(none.Posts);
        Assert.Equal("#hickimseyazmadi", none.Label);

        var suggestions = await Run<ITopicService, List<HashtagSuggestionDto>>(s => s.SuggestHashtagsAsync("bot", 8));
        Assert.Equal("botetiketi", Assert.Single(suggestions).Key);

        var top = await Run<ITopicService, List<HashtagSuggestionDto>>(s => s.SuggestHashtagsAsync(null, 8));
        Assert.Equal("sohbet", top.First().Key);
    }
}
