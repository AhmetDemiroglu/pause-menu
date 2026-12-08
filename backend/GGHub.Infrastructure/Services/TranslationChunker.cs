namespace GGHub.Infrastructure.Services
{
    /// <summary>
    /// Uzun aciklamayi ceviri icin parcalara boler.
    ///
    /// Neden: cikti siniri sabit (Gemini:MaxOutputTokens) ama aciklamalarin bir kismi 13-22 bin karakter.
    /// Tek cagride cevrilince cikti sinira carpiyor, yarim ceviri atiliyor ve yakilan token bosa gidiyordu
    /// (olculdu, 8 Ara 2026: gunluk ceviri cikti token'inin ~%75'i bu yarim cevirilerdi).
    ///
    /// Parcalar birlestirildiginde ozgun metni BIREBIR verir: ayraclar parcanin sonunda kalir, hicbir
    /// karakter eklenmez ya da silinmez. Sinira sigan metin tek parca doner, yani kisa aciklamalarin
    /// cevirisi eskisiyle ayni tek cagridir.
    /// </summary>
    public static class TranslationChunker
    {
        /// <summary>
        /// Parca basina agirlik siniri. ASCII karakter 1, digerleri 3 sayilir (CJK ve benzeri yazilarda
        /// karakter basina token cok daha fazla). 3500 ASCII karakter ~900 girdi token'i, Turkce ciktisi
        /// ~1.300 token: 4096'lik sinirin cok altinda.
        /// </summary>
        public const int DefaultMaxWeight = 3500;

        // Oncelik sirasiyla bolme noktalari: paragraf sonu, satir sonu, cumle sonu, bosluk.
        private static readonly string[][] BreakLevels =
        {
            new[] { "</p>", "</ul>", "</ol>", "</h1>", "</h2>", "</h3>", "</h4>", "</div>", "\n\n" },
            new[] { "<br />", "<br/>", "<br>", "</li>", "\n" },
            new[] { ". ", "! ", "? " },
            new[] { " " },
        };

        public static int Weight(string text)
        {
            var weight = 0;
            foreach (var c in text) weight += c <= 0x7F ? 1 : 3;
            return weight;
        }

        public static IReadOnlyList<string> Split(string text, int maxWeight = DefaultMaxWeight)
        {
            if (string.IsNullOrEmpty(text)) return Array.Empty<string>();
            if (maxWeight < 1) maxWeight = 1;

            var chunks = new List<string>();
            var start = 0;
            while (start < text.Length)
            {
                var end = FitEnd(text, start, maxWeight);
                if (end < text.Length) end = BestBreak(text, start, end);
                chunks.Add(text[start..end]);
                start = end;
            }
            return chunks;
        }

        /// <summary>start'tan baslayip agirlik sinirina sigan en uzak konum (en az 1 karakter ilerler).</summary>
        private static int FitEnd(string text, int start, int maxWeight)
        {
            var weight = 0;
            var i = start;
            while (i < text.Length)
            {
                weight += text[i] <= 0x7F ? 1 : 3;
                if (weight > maxWeight && i > start) break;
                i++;
            }
            // Vekil cift (surrogate pair) ortadan bolunmesin.
            if (i < text.Length && i > start + 1 && char.IsHighSurrogate(text[i - 1])) i--;
            return i;
        }

        /// <summary>
        /// [start, hardEnd) icinde en iyi bolme noktasi. Parcanin ilk yarisindaki noktalar sayilmaz:
        /// aksi halde tek bir erken paragraf sonu gereksiz kucuk parcalar uretirdi.
        /// </summary>
        private static int BestBreak(string text, int start, int hardEnd)
        {
            var minEnd = start + (hardEnd - start) / 2;
            foreach (var level in BreakLevels)
            {
                var best = -1;
                foreach (var token in level)
                {
                    var idx = text.LastIndexOf(token, hardEnd - 1, hardEnd - start, StringComparison.OrdinalIgnoreCase);
                    if (idx < 0) continue;
                    var end = idx + token.Length;
                    if (end > hardEnd || end <= minEnd) continue;
                    if (end > best) best = end;
                }
                if (best > 0) return InsideTag(text, start, best) ? BeforeTag(text, start, best) : best;
            }
            return InsideTag(text, start, hardEnd) ? BeforeTag(text, start, hardEnd) : hardEnd;
        }

        /// <summary>Konum bir HTML etiketinin icinde mi (son '<' kapanmamis)?</summary>
        private static bool InsideTag(string text, int start, int end)
        {
            var open = text.LastIndexOf('<', end - 1, end - start);
            if (open < 0) return false;
            var close = text.IndexOf('>', open, end - open);
            return close < 0;
        }

        /// <summary>Etiketin ortasina denk gelen bolmeyi etiketin basina ceker (ilerleme garantili).</summary>
        private static int BeforeTag(string text, int start, int end)
        {
            var open = text.LastIndexOf('<', end - 1, end - start);
            return open > start ? open : end;
        }
    }
}
