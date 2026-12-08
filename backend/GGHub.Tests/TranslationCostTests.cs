using System.Net;
using System.Text;
using System.Text.Json;
using GGHub.Application.Interfaces;
using GGHub.Infrastructure.Services;
using GGHub.Infrastructure.Settings;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace GGHub.Tests;

/// <summary>
/// Ceviri maliyeti korumalari: uzun aciklama parcalanir (cikti sinirina carpip token yakmaz),
/// cevrilemeyen oyun bir sure yeniden denenmez, gorsel modelinde dusunme metin fiyatindan sayilir.
/// Veritabani gerektirmez.
/// </summary>
public class TranslationCostTests
{
    private static string LongHtml(int paragraphs)
    {
        var sb = new StringBuilder();
        for (var i = 0; i < paragraphs; i++)
        {
            sb.Append("<p>Paragraph ").Append(i).Append(": ")
              .Append(string.Join(' ', Enumerable.Repeat("The colony survives another harsh winter.", 12)))
              .Append("</p>\n");
        }
        return sb.ToString();
    }

    [Fact]
    public void Short_text_stays_a_single_chunk()
    {
        var text = "<p>A short description.</p>";
        Assert.Equal(new[] { text }, TranslationChunker.Split(text));
    }

    [Fact]
    public void Empty_text_yields_no_chunks()
        => Assert.Empty(TranslationChunker.Split(""));

    [Theory]
    [InlineData(3500)]
    [InlineData(700)]
    [InlineData(120)]
    public void Chunks_rebuild_the_original_and_respect_the_limit(int maxWeight)
    {
        var text = LongHtml(40);
        var chunks = TranslationChunker.Split(text, maxWeight);

        Assert.True(chunks.Count > 1);
        Assert.Equal(text, string.Concat(chunks));
        Assert.All(chunks, c => Assert.InRange(TranslationChunker.Weight(c), 1, maxWeight));
    }

    [Fact]
    public void Chunks_break_at_paragraph_ends_and_never_inside_a_tag()
    {
        var text = LongHtml(40);
        var chunks = TranslationChunker.Split(text, 1500);

        foreach (var chunk in chunks.Take(chunks.Count - 1))
        {
            Assert.EndsWith("</p>", chunk.TrimEnd('\n'));
        }
        Assert.All(chunks, c => Assert.Equal(c.Count(ch => ch == '<'), c.Count(ch => ch == '>')));
    }

    [Fact]
    public void Text_without_break_points_still_splits_and_rebuilds()
    {
        var text = new string('a', 9000);
        var chunks = TranslationChunker.Split(text, 2000);
        Assert.Equal(5, chunks.Count);
        Assert.Equal(text, string.Concat(chunks));
    }

    [Fact]
    public void Non_ascii_text_gets_smaller_chunks_and_keeps_surrogate_pairs_whole()
    {
        var text = string.Concat(Enumerable.Repeat("战姬军团是一款策略游戏。😀", 400));
        var chunks = TranslationChunker.Split(text, 900);

        Assert.Equal(text, string.Concat(chunks));
        Assert.All(chunks, c =>
        {
            Assert.True(c.Length <= 300);
            Assert.False(char.IsLowSurrogate(c[0]));
            Assert.False(char.IsHighSurrogate(c[^1]));
        });
    }

    [Fact]
    public void Tag_longer_than_the_limit_does_not_stall_the_splitter()
    {
        var text = "<a href=\"" + new string('x', 500) + "\">link</a> tail text here";
        var chunks = TranslationChunker.Split(text, 100);
        Assert.Equal(text, string.Concat(chunks));
    }

    [Fact]
    public void Image_thinking_tokens_are_priced_at_the_text_rate()
    {
        var price = new GeminiSettings().Models["gemini-3.1-flash-lite-image"];

        // 1.120 gorsel token'i + 409 dusunme: Google faturasi gorsel basina ~0,0336 USD.
        var cost = GeminiBudgetService.CostOf(price, inputTokens: 90, outputTokens: 1529, thinkingTokens: 409);

        Assert.Equal(0.0336m + 409 / 1_000_000m * 1.50m + 90 / 1_000_000m * 0.25m, cost);
        Assert.InRange(cost, 0.0336m, 0.0345m);
    }

    [Fact]
    public void Text_model_cost_is_unchanged_by_the_thinking_split()
    {
        var price = new GeminiSettings().Models["gemini-3.1-flash-lite"];
        var expected = 1000 / 1_000_000m * 0.25m + 500 / 1_000_000m * 1.50m;

        Assert.Equal(expected, GeminiBudgetService.CostOf(price, 1000, 500, 0));
        Assert.Equal(expected, GeminiBudgetService.CostOf(price, 1000, 500, 200));
        // Dusunme ciktidan buyuk bildirilse bile maliyet eksiye dusmez.
        Assert.Equal(expected, GeminiBudgetService.CostOf(price, 1000, 500, 9999));
    }

    [Fact]
    public void Failed_translation_is_not_retried_until_the_window_passes()
    {
        var now = new DateTime(2026, 12, 9, 0, 0, 0, DateTimeKind.Utc);

        Assert.False(DescriptionTranslationJob.IsFailureFresh(null, now));
        Assert.True(DescriptionTranslationJob.IsFailureFresh(now.AddDays(-6), now));
        Assert.False(DescriptionTranslationJob.IsFailureFresh(now.AddDays(-7), now));
    }

    [Fact]
    public async Task Long_description_is_translated_in_several_calls_and_joined()
    {
        var text = LongHtml(40);
        var expectedCalls = TranslationChunker.Split(text).Count;
        Assert.True(expectedCalls > 1);

        var handler = new FakeGemini(prompt => "TR:" + ExtractSource(prompt).Trim());
        var budget = new FakeBudget();
        var service = Service(handler, budget);

        var result = await service.TranslateHtmlDescriptionAsync(text);

        Assert.Equal(expectedCalls, handler.Calls);
        Assert.Equal(expectedCalls, budget.Recorded);
        Assert.NotNull(result);
        // Her parca cevrildi ve sirasi korundu; ozgun paragraf sayisi eksilmedi.
        Assert.Equal(expectedCalls, result!.Split("TR:").Length - 1);
        Assert.Equal(40, result.Split("</p>").Length - 1);
        Assert.Contains("Paragraph 0:", result);
        Assert.Contains("Paragraph 39:", result);
    }

    [Fact]
    public async Task One_truncated_chunk_fails_the_whole_translation()
    {
        var text = LongHtml(40);
        var handler = new FakeGemini(prompt => "TR", truncateOnCall: 2);
        var service = Service(handler, new FakeBudget());

        Assert.Null(await service.TranslateHtmlDescriptionAsync(text));
        Assert.Equal(2, handler.Calls);
    }

    [Fact]
    public async Task Short_description_is_still_a_single_call()
    {
        var handler = new FakeGemini(_ => "<p>Kısa açıklama.</p>");
        var service = Service(handler, new FakeBudget());

        Assert.Equal("<p>Kısa açıklama.</p>", await service.TranslateHtmlDescriptionAsync("<p>A short description.</p>"));
        Assert.Equal(1, handler.Calls);
    }

    private static GeminiService Service(FakeGemini handler, FakeBudget budget)
        => new(new HttpClient(handler), budget,
            Options.Create(new GeminiSettings { ApiKey = "test", MaxOutputTokens = 4096 }),
            NullLogger<GeminiService>.Instance);

    private static string ExtractSource(string prompt)
    {
        var start = prompt.IndexOf('"') + 1;
        var end = prompt.LastIndexOf("\"\n\nKURALLAR", StringComparison.Ordinal);
        return prompt[start..end];
    }

    private sealed class FakeGemini(Func<string, string> translate, int truncateOnCall = 0) : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancellationToken));
            var prompt = body.RootElement.GetProperty("contents")[0].GetProperty("parts")[0].GetProperty("text").GetString()!;
            var payload = new
            {
                candidates = new[]
                {
                    new
                    {
                        content = new { parts = new[] { new { text = translate(prompt) } } },
                        finishReason = Calls == truncateOnCall ? "MAX_TOKENS" : "STOP"
                    }
                },
                usageMetadata = new { promptTokenCount = 100, candidatesTokenCount = 50, thoughtsTokenCount = 0 }
            };
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
            };
        }
    }

    private sealed class FakeBudget : IGeminiBudgetService
    {
        public int Recorded { get; private set; }

        public Task EnsureBudgetAvailableAsync(string source, string model, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task RecordUsageAsync(string source, string model, int inputTokens, int outputTokens, int thinkingTokens, CancellationToken cancellationToken = default)
        {
            Recorded++;
            return Task.CompletedTask;
        }

        public Task RecordRejectedCallAsync(string source, string model, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<GeminiBudgetStatus> GetStatusAsync(string source, CancellationToken cancellationToken = default)
            => Task.FromResult(new GeminiBudgetStatus { Source = source });

        public bool IsFreeModel(string model) => false;
    }
}
