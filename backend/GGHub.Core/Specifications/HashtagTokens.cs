using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace GGHub.Core.Specifications
{
    /// <summary>
    /// Gonderi metnindeki "#konu" etiketinin tek kaynagi.
    ///
    /// Istemci kopyalari (web core/lib/hashtags.ts, mobil src/utils/hashtags.ts) desenin ve
    /// anahtar kuralinin AYNISI olmali; ui/tests/hashtags.test.mjs ikisini karsilastirir.
    ///
    /// Lookbehind BILEREK yok: mobil (Hermes) desteklemeyebilir, uc taraf ayni deseni kullaniyor.
    /// Onceki karakter yakalama grubuyla tuketiliyor; "#" oncesinde harf, rakam, "_", "#", "&amp;" ya da
    /// "/" varsa etiket sayilmaz (ornek: "C#", "a#b", URL parcasi "/#bolum", "&amp;#39;").
    /// </summary>
    public static class HashtagTokens
    {
        public const string PatternSource = @"(^|[^\p{L}\p{N}_#&/])#([\p{L}\p{N}_]{2,30})";

        private static readonly Regex TagRegex = new(PatternSource, RegexOptions.Compiled);

        /// <summary>Sinir yalniz isi kirpar; fazlasi yok sayilir, gonderi reddedilmez.</summary>
        public const int MaxHashtagsPerPost = 5;

        public const int MaxLength = 30;

        public readonly record struct ParsedHashtag(string Key, string Display);

        /// <summary>
        /// Karsilastirma anahtari. Turkce buyuk/kucuk harf tuzagi: "İ" ve "I" kulture gore farkli
        /// kuculur, bu yuzden uc biçim de ("İ", "I", "ı") once "i" yapilir. "#İstanbul", "#istanbul"
        /// ve "#ISTANBUL" tek konu olur. Bedeli: "ısı" ile "isi" ayni anahtara duser, kabul.
        /// </summary>
        public static string ToKey(string? raw)
        {
            if (string.IsNullOrEmpty(raw)) return string.Empty;

            var s = raw.Trim().TrimStart('#').Normalize(NormalizationForm.FormC);
            var sb = new StringBuilder(s.Length);
            foreach (var ch in s)
            {
                if (ch == 'İ' || ch == 'I' || ch == 'ı') sb.Append('i');
                // "i̇" (i + birlesen nokta): bazi klavyeler ve kucultme islemleri uretir.
                else if (ch == '̇') continue;
                else sb.Append(char.ToLowerInvariant(ch));
            }
            return sb.ToString();
        }

        /// <summary>Gecerli bir etiket govdesi mi: 2-30 karakter, harf/rakam/"_", en az bir harf.</summary>
        public static bool IsValidBody(string? body)
        {
            if (string.IsNullOrEmpty(body) || body.Length < 2 || body.Length > MaxLength) return false;
            var hasLetter = false;
            foreach (var ch in body)
            {
                if (char.IsLetter(ch)) hasLetter = true;
                else if (!char.IsDigit(ch) && ch != '_') return false;
            }
            return hasLetter;
        }

        /// <summary>
        /// Metindeki etiketleri sirayla, anahtara gore TEKIL cikarir. Tamami rakam olan ("#2026")
        /// etiket sayilmaz. Tipli mention token'lari ("@[g:12]") "#" icermedigi icin karismaz.
        /// </summary>
        public static IReadOnlyList<ParsedHashtag> Parse(string? content)
        {
            if (string.IsNullOrEmpty(content)) return Array.Empty<ParsedHashtag>();

            var result = new List<ParsedHashtag>();
            var seen = new HashSet<string>(StringComparer.Ordinal);

            foreach (Match match in TagRegex.Matches(content))
            {
                var body = match.Groups[2].Value;
                if (!IsValidBody(body)) continue;

                var key = ToKey(body);
                if (key.Length < 2 || !seen.Add(key)) continue;

                result.Add(new ParsedHashtag(key, body));
                if (result.Count >= MaxHashtagsPerPost) break;
            }

            return result;
        }
    }
}
