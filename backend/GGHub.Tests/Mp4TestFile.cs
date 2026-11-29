using System.Buffers.Binary;
using System.Text;

namespace GGHub.Tests;

/// <summary>Mp4Probe'un okudugu alanlari dolduran en kucuk MP4. Gercek goruntu icermez.</summary>
public static class Mp4TestFile
{
    public static byte[] Create(
        int durationMs = 12_000, int width = 1280, int height = 720, string video = "avc1", string? audio = "mp4a",
        bool rotated = false, bool moovFirst = true, bool fragmented = false, byte[]? extraInMoov = null, int mdatSize = 200_000,
        bool version1 = false)
    {
        var ftyp = Box("ftyp", "isom\0\0\u0002\0isomavc1mp41"u8.ToArray());
        var parts = new List<byte[]> { Header("mvhd", durationMs, version1), Track("vide", video, durationMs, width, height, rotated, version1) };
        if (audio != null) parts.Add(Track("soun", audio, durationMs, 0, 0, false, version1));
        if (fragmented) parts.Add(Box("mvex", new byte[16]));
        if (extraInMoov != null) parts.Add(Box("udta", extraInMoov));
        var moov = Box("moov", Concat(parts));
        var mdat = Box("mdat", new byte[mdatSize]);
        return moovFirst ? Concat([ftyp, moov, mdat]) : Concat([ftyp, mdat, moov]);
    }

    private static byte[] Track(string handler, string codec, int durationMs, int width, int height, bool rotated, bool v1)
    {
        var head = v1 ? 4 + 32 + 16 : 4 + 20 + 16;
        var tkhd = new byte[head + 44];
        tkhd[0] = v1 ? (byte)1 : (byte)0;
        var m = tkhd.AsSpan(head);
        // Birim matris ya da 90 derece donme.
        BinaryPrimitives.WriteInt32BigEndian(m, rotated ? 0 : 0x10000);
        BinaryPrimitives.WriteInt32BigEndian(m[4..], rotated ? 0x10000 : 0);
        BinaryPrimitives.WriteUInt32BigEndian(m[36..], (uint)width << 16);
        BinaryPrimitives.WriteUInt32BigEndian(m[40..], (uint)height << 16);

        var hdlr = new byte[24];
        Encoding.ASCII.GetBytes(handler).CopyTo(hdlr, 8);

        var entry = new byte[86];
        BinaryPrimitives.WriteUInt32BigEndian(entry, 86);
        Encoding.ASCII.GetBytes(codec).CopyTo(entry, 4);
        BinaryPrimitives.WriteUInt16BigEndian(entry.AsSpan(32), (ushort)width);
        BinaryPrimitives.WriteUInt16BigEndian(entry.AsSpan(34), (ushort)height);
        var stsd = Box("stsd", Concat([new byte[8], entry]));

        return Box("trak", Concat([
            Box("tkhd", tkhd),
            Box("mdia", Concat([Header("mdhd", durationMs, v1), Box("hdlr", hdlr), Box("minf", Box("stbl", stsd))])),
        ]));
    }

    private static byte[] Header(string type, int durationMs, bool v1)
    {
        var body = new byte[v1 ? 112 : 100];
        if (v1)
        {
            body[0] = 1;
            BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(20), 1000);
            BinaryPrimitives.WriteUInt64BigEndian(body.AsSpan(24), (ulong)durationMs);
        }
        else
        {
            BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(12), 1000);
            BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(16), (uint)durationMs);
        }
        return Box(type, body);
    }

    public static byte[] Box(string type, byte[] body)
    {
        var box = new byte[8 + body.Length];
        BinaryPrimitives.WriteUInt32BigEndian(box, (uint)box.Length);
        Encoding.ASCII.GetBytes(type).CopyTo(box, 4);
        body.CopyTo(box, 8);
        return box;
    }

    private static byte[] Concat(IEnumerable<byte[]> parts) => parts.SelectMany(p => p).ToArray();
}
