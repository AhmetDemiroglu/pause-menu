using GGHub.Core.Media;

namespace GGHub.Tests;

public sealed class Mp4ProbeTests
{
    private static async Task<(Mp4ProbeResult Result, int Reads)> Probe(byte[] file)
    {
        var reads = 0;
        var result = await Mp4Probe.ProbeAsync(file.Length, (offset, length) =>
        {
            reads++;
            return Task.FromResult(file.AsSpan((int)offset, Math.Min(length, file.Length - (int)offset)).ToArray());
        });
        return (result, reads);
    }

    [Theory, InlineData(true, false), InlineData(false, false), InlineData(true, true)]
    public async Task Reads_duration_size_and_codecs(bool moovFirst, bool version1)
    {
        var (result, reads) = await Probe(Mp4TestFile.Create(durationMs: 29_970, moovFirst: moovFirst, version1: version1));
        Assert.Equal(Mp4ProbeError.None, result.Error);
        Assert.Equal(new Mp4Info(29_970, 1280, 720, "avc1", "mp4a"), result.Info);
        Assert.InRange(reads, 1, 3);
    }

    [Fact]
    public async Task Rotated_phone_video_reports_display_size()
    {
        var (result, _) = await Probe(Mp4TestFile.Create(width: 1280, height: 720, rotated: true));
        Assert.Equal((720, 1280), (result.Info!.Width, result.Info.Height));
    }

    [Fact]
    public async Task Silent_video_is_accepted()
    {
        var (result, _) = await Probe(Mp4TestFile.Create(audio: null));
        Assert.Null(result.Info!.AudioCodec);
    }

    [Theory]
    [InlineData("hvc1", "mp4a")]
    [InlineData("av01", "mp4a")]
    [InlineData("avc1", "Opus")]
    public async Task Codecs_that_do_not_play_everywhere_are_rejected(string video, string audio)
    {
        var (result, _) = await Probe(Mp4TestFile.Create(video: video, audio: audio));
        Assert.Equal(Mp4ProbeError.UnsupportedCodec, result.Error);
    }

    [Fact]
    public async Task Location_metadata_is_rejected()
    {
        var gps = new byte[] { 0, 0, 0, 20, 0xA9, (byte)'x', (byte)'y', (byte)'z', 0, 8, 0, 0, (byte)'+', (byte)'4', (byte)'1', 0, 0, 0, 0, 0 };
        var (result, _) = await Probe(Mp4TestFile.Create(extraInMoov: gps));
        Assert.Equal(Mp4ProbeError.ContainsLocation, result.Error);
    }

    [Fact]
    public async Task Fragmented_truncated_and_foreign_files_are_rejected()
    {
        Assert.Equal(Mp4ProbeError.NotMp4, (await Probe(Mp4TestFile.Create(fragmented: true))).Result.Error);
        Assert.Equal(Mp4ProbeError.NotMp4, (await Probe(new byte[5000])).Result.Error);
        Assert.Equal(Mp4ProbeError.NotMp4, (await Probe("RIFF....WEBPVP8 "u8.ToArray().Concat(new byte[500]).ToArray())).Result.Error);
        // Sonu kesik dosya: moov sonda, indirme yarim.
        var cut = Mp4TestFile.Create(moovFirst: false);
        Assert.Equal(Mp4ProbeError.NotMp4, (await Probe(cut[..(cut.Length - 40)])).Result.Error);
    }

    [Fact]
    public async Task Random_bytes_never_throw()
    {
        var random = new Random(7);
        for (var i = 0; i < 300; i++)
        {
            var file = Mp4TestFile.Create(mdatSize: 500);
            for (var n = 0; n < 12; n++) file[random.Next(file.Length)] = (byte)random.Next(256);
            await Probe(file);
        }
    }
}
