using System;
using System.Buffers.Binary;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;

namespace GGHub.Core.Media
{
    public sealed record Mp4Info(int DurationMs, int Width, int Height, string VideoCodec, string? AudioCodec);

    public enum Mp4ProbeError
    {
        None,
        NotMp4,
        UnsupportedCodec,
        /// <summary>Dosyada konum bilgisi var; herkese acik bir adreste yayinlanamaz.</summary>
        ContainsLocation,
    }

    public sealed record Mp4ProbeResult(Mp4Info? Info, Mp4ProbeError Error)
    {
        public static Mp4ProbeResult Fail(Mp4ProbeError error) => new(null, error);
    }

    /// <summary>
    /// MP4 basligini (ftyp + moov) okuyup sure, olcu ve codec'i cikarir. Sunucuda ffmpeg yok ve istemcinin
    /// bildirdigi sure/olcuye guvenilmez; bu yuzden dosyanin kendisinden, yalniz birkac aralik okumasiyla
    /// ogrenilir. Her tarayicida ve telefonda oynayan tek bilesim kabul edilir: H.264 + (varsa) AAC.
    /// </summary>
    public static class Mp4Probe
    {
        private const int Window = 64 * 1024;
        private const int MaxMoov = 4 * 1024 * 1024;
        private const int MaxTopLevelBoxes = 64;

        public static async Task<Mp4ProbeResult> ProbeAsync(long size, Func<long, int, Task<byte[]>> readRange)
        {
            if (size < 32) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);

            var reader = new WindowReader(size, readRange);
            byte[]? moov = null;
            long position = 0;

            for (var i = 0; i < MaxTopLevelBoxes && position + 8 <= size; i++)
            {
                var head = await reader.ReadAsync(position, (int)Math.Min(16, size - position));
                if (head.Length < 8) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);

                long boxSize = BinaryPrimitives.ReadUInt32BigEndian(head);
                var type = Encoding.ASCII.GetString(head, 4, 4);
                var headerSize = 8;
                if (boxSize == 1)
                {
                    if (head.Length < 16) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);
                    boxSize = (long)Math.Min(BinaryPrimitives.ReadUInt64BigEndian(head.AsSpan(8)), long.MaxValue);
                    headerSize = 16;
                }
                else if (boxSize == 0)
                {
                    boxSize = size - position;
                }

                if (boxSize < headerSize || boxSize > size - position) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);
                if (i == 0 && type != "ftyp") return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);

                // Parcali MP4: sure ve ornekler moov'da degil, parcalarda. Uretilen dosyalarda yok, kabul edilmez.
                if (type is "moof" or "sidx") return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);

                if (type == "moov")
                {
                    if (boxSize > MaxMoov) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);
                    moov = await reader.ReadAsync(position + headerSize, (int)(boxSize - headerSize));
                    if (moov.Length != boxSize - headerSize) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);
                }

                position += boxSize;
            }

            return moov == null ? Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4) : ParseMoov(moov);
        }

        private static Mp4ProbeResult ParseMoov(byte[] moov)
        {
            if (ContainsLocation(moov)) return Mp4ProbeResult.Fail(Mp4ProbeError.ContainsLocation);

            double movieMs = 0;
            string? videoCodec = null;
            string? audioCodec = null;
            int width = 0, height = 0;
            double trackMs = 0;

            foreach (var box in Boxes(moov, 0, moov.Length))
            {
                if (box.Type == "mvex") return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);
                if (box.Type == "mvhd") movieMs = ReadDurationMs(moov.AsSpan(box.Start, box.Length));
                if (box.Type != "trak") continue;

                var track = ParseTrack(moov, box.Start, box.Length);
                if (track.Handler == "vide")
                {
                    // Ikinci goruntu izi (kapak karesi gibi) beklenmez: hangisinin oynayacagi belirsiz olurdu.
                    if (videoCodec != null) return Mp4ProbeResult.Fail(Mp4ProbeError.UnsupportedCodec);
                    videoCodec = track.Codec;
                    width = track.Width;
                    height = track.Height;
                    trackMs = track.DurationMs;
                }
                else if (track.Handler == "soun")
                {
                    if (track.Codec != "mp4a") return Mp4ProbeResult.Fail(Mp4ProbeError.UnsupportedCodec);
                    audioCodec = track.Codec;
                }
            }

            if (videoCodec is not ("avc1" or "avc3") || width <= 0 || height <= 0)
                return Mp4ProbeResult.Fail(videoCodec == null ? Mp4ProbeError.NotMp4 : Mp4ProbeError.UnsupportedCodec);

            var duration = Math.Max(movieMs, trackMs);
            if (duration <= 0 || duration > 24 * 3600 * 1000.0) return Mp4ProbeResult.Fail(Mp4ProbeError.NotMp4);

            return new Mp4ProbeResult(new Mp4Info((int)Math.Round(duration), width, height, videoCodec, audioCodec), Mp4ProbeError.None);
        }

        private readonly record struct Track(string? Handler, string? Codec, int Width, int Height, double DurationMs);

        private static Track ParseTrack(byte[] data, int start, int length)
        {
            string? handler = null, codec = null;
            int width = 0, height = 0, codedWidth = 0, codedHeight = 0;
            double durationMs = 0;
            var rotated = false;

            foreach (var box in Boxes(data, start, length))
            {
                if (box.Type == "tkhd")
                {
                    var span = data.AsSpan(box.Start, box.Length);
                    // version/flags(4) + zaman alanlari + reserved(8) + layer/group/volume/reserved(8) + matrix(36) + w(4) + h(4)
                    var matrixAt = span.Length > 0 && span[0] == 1 ? 4 + 32 + 16 : 4 + 20 + 16;
                    if (span.Length < matrixAt + 44) continue;
                    var a = BinaryPrimitives.ReadInt32BigEndian(span[matrixAt..]);
                    var b = BinaryPrimitives.ReadInt32BigEndian(span[(matrixAt + 4)..]);
                    rotated = Math.Abs((long)b) > Math.Abs((long)a);
                    width = (int)(BinaryPrimitives.ReadUInt32BigEndian(span[(matrixAt + 36)..]) >> 16);
                    height = (int)(BinaryPrimitives.ReadUInt32BigEndian(span[(matrixAt + 40)..]) >> 16);
                }
                else if (box.Type == "mdia")
                {
                    foreach (var child in Boxes(data, box.Start, box.Length))
                    {
                        if (child.Type == "mdhd") durationMs = ReadDurationMs(data.AsSpan(child.Start, child.Length));
                        else if (child.Type == "hdlr" && child.Length >= 12) handler = Encoding.ASCII.GetString(data, child.Start + 8, 4);
                        else if (child.Type == "minf")
                        {
                            foreach (var inner in Boxes(data, child.Start, child.Length))
                            {
                                if (inner.Type != "stbl") continue;
                                foreach (var table in Boxes(data, inner.Start, inner.Length))
                                {
                                    if (table.Type != "stsd" || table.Length < 16) continue;
                                    codec = Encoding.ASCII.GetString(data, table.Start + 12, 4);
                                    // Goruntu girisi: 8 (kutu) + 6 + 2 + 16 = giris basindan 32 bayt sonra genislik/yukseklik.
                                    if (table.Length >= 8 + 36)
                                    {
                                        codedWidth = BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(table.Start + 8 + 32));
                                        codedHeight = BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(table.Start + 8 + 34));
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (width <= 0 || height <= 0) (width, height) = (codedWidth, codedHeight);
            if (rotated) (width, height) = (height, width);
            return new Track(handler, codec, width, height, durationMs);
        }

        /// <summary>mvhd ve mdhd ayni dizilim: surum, zamanlar, timescale, sure.</summary>
        private static double ReadDurationMs(ReadOnlySpan<byte> span)
        {
            if (span.Length < 20) return 0;
            if (span[0] == 1)
            {
                if (span.Length < 32) return 0;
                var scale = BinaryPrimitives.ReadUInt32BigEndian(span[20..]);
                var value = BinaryPrimitives.ReadUInt64BigEndian(span[24..]);
                return scale == 0 || value == ulong.MaxValue ? 0 : value * 1000.0 / scale;
            }

            var timescale = BinaryPrimitives.ReadUInt32BigEndian(span[12..]);
            var duration = BinaryPrimitives.ReadUInt32BigEndian(span[16..]);
            return timescale == 0 || duration == uint.MaxValue ? 0 : duration * 1000.0 / timescale;
        }

        // iPhone "com.apple.quicktime.location.ISO6709" anahtari ve klasik "©xyz" / "loci" kutulari.
        private static bool ContainsLocation(byte[] moov) =>
            moov.AsSpan().IndexOf("com.apple.quicktime.location"u8) >= 0 ||
            moov.AsSpan().IndexOf(new byte[] { 0xA9, (byte)'x', (byte)'y', (byte)'z' }) >= 0 ||
            moov.AsSpan().IndexOf("loci"u8) >= 0;

        private readonly record struct Box(string Type, int Start, int Length);

        private static IEnumerable<Box> Boxes(byte[] data, int start, int length)
        {
            var position = start;
            var end = start + length;
            while (position + 8 <= end)
            {
                long size = BinaryPrimitives.ReadUInt32BigEndian(data.AsSpan(position));
                var type = Encoding.ASCII.GetString(data, position + 4, 4);
                var header = 8;
                if (size == 1)
                {
                    if (position + 16 > end) yield break;
                    size = (long)Math.Min(BinaryPrimitives.ReadUInt64BigEndian(data.AsSpan(position + 8)), int.MaxValue);
                    header = 16;
                }
                else if (size == 0)
                {
                    size = end - position;
                }

                if (size < header || size > end - position) yield break;
                yield return new Box(type, position + header, (int)size - header);
                position += (int)size;
            }
        }

        /// <summary>Kucuk okumalari tek aralik isteginde toplar (R2'de her okuma bir islemdir).</summary>
        private sealed class WindowReader(long size, Func<long, int, Task<byte[]>> readRange)
        {
            private long _start;
            private byte[] _buffer = Array.Empty<byte>();

            public async Task<byte[]> ReadAsync(long offset, int length)
            {
                if (offset < _start || offset + length > _start + _buffer.Length)
                {
                    var want = (int)Math.Min(Math.Max(length, Window), size - offset);
                    _buffer = await readRange(offset, want);
                    _start = offset;
                }

                var available = (int)Math.Min(length, _start + _buffer.Length - offset);
                return available <= 0 ? Array.Empty<byte>() : _buffer.AsSpan((int)(offset - _start), available).ToArray();
            }
        }
    }
}
