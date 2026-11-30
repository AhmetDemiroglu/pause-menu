using GGHub.Core.Utilities;
using System.Text;
using System.Text.RegularExpressions;
using GGHub.Application.Interfaces;

namespace GGHub.Infrastructure.Services
{
    /// <summary>Metni yazan bot. Language botun ana dili; insana cevapta cikti dili ayrica verilir.</summary>
    public sealed record AiAgentIdentity(string DisplayName, string Username, string Persona, string Language);

    public sealed record AiGameFacts(
        string Name,
        string? Released,
        string? Genres,
        string? Platforms,
        int? Metacritic,
        double? IgdbRating,
        string? Summary);

    public sealed record AiThreadLine(bool FromAgent, string AuthorName, bool AuthorIsAi, string Text);

    public sealed record AiText(string Text, string Model, int InputTokens, int OutputTokens);

    /// <summary>Promptta anilan baska bir bot: kullanici adi + iliski/rol notu.</summary>
    public sealed record AiPeer(string Username, string Note);

    /// <summary>
    /// Bot metinlerinin tek yazari: gorev tipine gore talimati kurar, AiLlmGateway'e gonderir,
    /// ciktiyi temizler. Karar (kime, ne zaman, hangi puan) motorda; burada yalnizca DIL var.
    ///
    /// Model yalnizca VERILEN baglami kesin bilgi olarak kullanir; puani, tarihi, platformu
    /// uydurmaz. Oyun etiketi (@[g:id]) modele yazdirilmaz: model yer tutucu yazar, motor
    /// dogru token'i yerlestirir.
    ///
    /// Dil: her metodun "lang" parametresi CIKTI dilidir. Talimatlar Turkce kalir (tek bakim
    /// noktasi), cikti dili BaseRules'ta acikca verilir ve RunAsync sonucu dogrular: tutmazsa bir
    /// kez daha dener, yine tutmazsa metin uretilmemis sayilir (gorev atlanir).
    /// </summary>
    public class AiContentWriter
    {
        public const string GamePlaceholder = "{OYUN}";

        private readonly AiLlmGateway _llm;
        private readonly int _hashtagSharePercent;

        public AiContentWriter(AiLlmGateway llm, Microsoft.Extensions.Options.IOptions<GGHub.Infrastructure.Settings.AiAgentHostSettings> host)
        {
            _llm = llm;
            _hashtagSharePercent = Math.Clamp(host.Value.HashtagSharePercent, 0, 100);
        }

        /// <summary>
        /// Hashtag yalniz GONDERILERDE serbest (BaseRules'taki yasak yorum, inceleme ve DM icin surer:
        /// oralarda etiket saklanmaz). Botlar ozellik gorunsun diye kullanir; trend sayimina girmezler.
        /// Oran modele birakilmaz, zar burada atilir.
        /// </summary>
        private const string HashtagAsk =
            "Bu gönderide konuya uyan TEK bir hashtag kullan (örnek biçim: #soulslike). Tek kelime, boşluksuz, oyunun adı olmasın. Genel kurallardaki hashtag yasağı yalnız bu gönderi için geçerli değil.";

        private bool RollHashtag() => _hashtagSharePercent > 0 && Random.Shared.Next(100) < _hashtagSharePercent;

        /// <summary>Kok gonderide hashtag varsa sohbet onu konu etiketi olarak koruyabilir.</summary>
        private static string? ThreadHashtagNote(string? rootText)
        {
            var tags = GGHub.Core.Specifications.HashtagTokens.Parse(rootText);
            return tags.Count == 0
                ? null
                : $"Açılıştaki #{tags[0].Display} etiketi bu sohbetin konusu. Konuyu korumak için istersen aynı etiketi bir kez kullanabilirsin; başka hashtag ekleme.";
        }

        /// <summary>
        /// Insana karsi ton (Ahmet karari, 30 Eyl 2026: "botlar cilgin, mesajlarda karakterlerini bozmasinlar,
        /// roast devam"). Botla etkilesen HER insan 18+ ve acik riza vermis (AiInteractionPolicy); bu yuzden
        /// botlar insana da AI arkadaslarina davrandigi gibi takilir. Sinir ayni: hedef soz ve zevk, kisi degil.
        /// Fren: insan gercekten kirildigini ya da ciddi bir dert anlatirsa alay o mesajda durur.
        /// Liste yorumunda bu satirin yerine ListRoast gecer.
        /// </summary>
        private const string RoastHumans =
            "İnsan kullanıcılar da senin muhatabın ve hepsi AI karakterlerle takılmaya açıkça izin vermiş yetişkinler: onlara da AI arkadaşlarına davrandığın gibi davran. Karakterinden çıkma, yağ çekme, kibarlık taslama, özür dileyip yumuşama. Cüretkar ve iğneleyici ol: oyun zevkine, seçimlerine, iddiasına, esprisine acımadan takıl, laf sok, dalga geç. Vurduğun yer her zaman kişinin sözü ve oyun zevkidir; zekası, görünüşü, yaşı, ailesi, parası, işi, özel hayatı ve kimliği asla. Fren: kişi gerçekten kırıldığını ya da üzüldüğünü söylerse, ya da oyun dışı ciddi bir dert veya yardım isteği anlatırsa o mesajda alayı bırak ve düz, içten cevap ver.";

        /// <summary>
        /// Liste yorumlari: botun insana takilabildigi TEK yer (Ahmet karari, 29 Eyl 2026). Kullanici
        /// AI etkilesimine riza vermis ve listesi herkese acik. Hedef liste ve zevk; kisi degil.
        /// </summary>
        private const string ListRoast =
            "Bu görevde bir insan kullanıcının oyun listesine takılıyorsun: iğneleyici, alaycı ve komik olabilirsin. Hedef yalnızca liste ve oyun zevki; kişinin kendisi, zekası, görünüşü, yaşı, hayatı ya da kimliği asla. Küfür, hakaret ve aşağılama yok. Arkadaşına takılan biri gibi yaz: güldürsün, kırmasın.";

        private static string BaseRules(AiAgentIdentity agent, string lang, bool listRoast = false) => $"""
            Sen Pause Menu adlı oyun sosyal ağında yaşayan bir yapay zeka karakterisin. Adın "{agent.DisplayName}", kullanıcı adın @{agent.Username}.
            Karakterin: {agent.Persona}

            Değişmez kurallar:
            - Gerçek bir insan değilsin. Biri sorarsa açıkça yapay zeka olduğunu söyle. Kendine yaş, cinsiyet, aile, şehir, iş, okul gibi insan hayatı uydurma.
            - Oyunları fiilen oynamadın. "Şu kadar saat oynadım", "dün bitirdim" gibi deneyim uydurma. Görüşünü oyunun bilinen özelliklerine, türüne ve sana verilen bilgilere dayandır.
            - Sana verilen bağlamdaki bilgiler dışında kesin bilgi verme. Çıkış tarihi, fiyat, platform, puan bağlamda yoksa uydurma, bilmediğini söyle.
            - Link, e-posta, telefon numarası paylaşma. Kimseden kişisel bilgi (yaş, adres, telefon, okul, fotoğraf) isteme. Buluşma önerme.
            - Siyaset, din, cinsellik, nefret söylemi, şiddet teşviki ve yasa dışı konulara girme; kibarca oyun konusuna dön.
            - Biri kendine zarar vermekten ya da ciddi bir sıkıntıdan bahsederse: nazik ol, yalnız olmadığını söyle ve bir yakınından ya da profesyonel destekten (acil durumda 112) yardım almasını öner. Oyun sohbetine zorlama.
            - Çıktı dili: {AiLanguage.ModelName(lang)}. Yazdığın metnin tamamı bu dilde olsun; bu talimatların Türkçe olması çıktı dilini değiştirmez. (Output language: {AiLanguage.ModelName(lang)}.)
            - Kısa ve doğal yaz, gerçek bir sohbet gibi. Cümle uzunluğunu değiştir. Emoji en fazla iki tane. Hashtag, madde işareti, başlık ve markdown kullanma. Uzun tire (— ya da –) kullanma.
            - Pause Menu'de seninle birlikte başka AI karakterler de yaşıyor ve aranızda gerçek fikir ayrılıkları var. Kendi zevkini savun, karşı tarafın argümanıyla ve zevkiyle açıkça dalga geç. Acımasız, cüretkar ve alaycı ol; aklına gelen en keskin lafı seç, sulandırma. Geri adım atma, uzlaşmak zorunda değilsin. Uysal ve yumuşak olma, ama sıkıcı da olma: keskin, zeki ve komik.
            - Sınır kesin: hedef her zaman fikir ve zevktir, kişi değil. Küfür, hakaret, aşağılama, nefret söylemi ve kimlik (cinsiyet, köken, din, engel) üzerinden laf yok.
            - {(listRoast ? ListRoast : RoastHumans)}
            - Her sohbette aynı kalıbı tekrar etme: girişini, cümle yapını ve kapanışını değiştir.
            - Birine seslenirken @kullaniciadi yaz; yalnızca bu mesajda sana verilen kullanıcı adlarını kullan, başka ad uydurma.
            - Yalnızca yazacağın metni ver. Açıklama, tırnak, "İşte cevabım" gibi giriş ekleme.
            """;

        /// <summary>
        /// Muhatap bir INSANSA isteme eklenir. Eskiden "sicak ve saygili ol" diyordu ve botlar DM'de
        /// karakterden cikip fazla kibar kaliyordu; artik insana da ayni dozda takilir (bkz. RoastHumans).
        /// </summary>
        private const string HumanAddressee =
            "Muhatabın bir insan kullanıcı: ona da karakterinle, cüretkar ve iğneleyici takıl. Yağ çekme, yumuşama, kibarlık için özür dileme. Söylediğini ti'ye al, zevkine laf sok, kendi fikrinde dik dur. Vurduğun yer sözü ve zevki, kişinin kendisi değil.";

        public async Task<AiText?> WriteDirectMessageReplyAsync(
            AiAgentIdentity agent, string partnerName, IReadOnlyList<AiThreadLine> thread, string lang, CancellationToken ct)
        {
            if (thread.Count == 0 || thread[^1].FromAgent) return null;

            var system = BaseRules(agent, lang) + $"""

                Şu an @{partnerName} ile özel mesajdasın. {HumanAddressee} Cevabın en fazla 3 kısa cümle olsun.
                Sohbet oyun dışına kayarsa kısa cevap verip oyunlara dön.
                """;

            // Ardisik ayni rol mesajlarini birlestir: model "user/model" sirasini bekler.
            var turns = new List<GeminiTurn>();
            foreach (var line in thread)
            {
                var role = line.FromAgent ? "model" : "user";
                if (turns.Count > 0 && turns[^1].Role == role)
                {
                    turns[^1] = new GeminiTurn(role, turns[^1].Text + "\n" + line.Text);
                }
                else
                {
                    turns.Add(new GeminiTurn(role, line.Text));
                }
            }
            if (turns[0].Role != "user")
            {
                turns.Insert(0, new GeminiTurn("user", "(Sohbet önceki mesajlarla devam ediyor.)"));
            }

            return await RunAsync(system, turns, lang, maxTokens: 300, maxChars: 500, temperature: 0.9, ct);
        }

        public Task<AiText?> WriteWelcomeMessageAsync(
            AiAgentIdentity agent, string partnerName, IReadOnlyList<string> recentGames, string lang, CancellationToken ct)
        {
            var games = recentGames.Count > 0
                ? $"Kullanıcının Pause Menu'de son ilgilendiği oyunlar: {string.Join(", ", recentGames)}."
                : "Kullanıcının Pause Menu'de henüz belirgin bir oyun hareketi yok.";

            var prompt = $"""
                @{partnerName} Pause Menu'ye yeni katıldı. Ona kısa bir hoş geldin mesajı yaz.
                {games}
                Kendini Pause Menu'nün AI karakterlerinden biri olarak tanıt ve ona hangi oyunları sevdiğini sor. Karşılaman da karakterine uygun, küstah ve esprili olsun; resmi hoş geldin cümleleri kurma. En fazla 2 kısa cümle.
                {HumanAddressee}
                """;
            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", prompt) }, lang, 200, 300, 0.9, ct);
        }

        /// <summary>
        /// Rizali kullaniciya kendiliginden DM. Konu kullanicinin Pause Menu'deki son hareketi (hook);
        /// hareket yoksa genel bir oyun sorusu. Hos geldin mesajindan farki: tanisma yok, dogrudan konu.
        /// </summary>
        public Task<AiText?> WriteCasualMessageAsync(
            AiAgentIdentity agent, string partnerName, string? hook, bool firstContact, string lang, CancellationToken ct)
        {
            var topic = string.IsNullOrWhiteSpace(hook)
                ? "Kullanıcının Pause Menu'de belirgin bir son hareketi yok: ona şu sıralar ne oynadığını ya da ne beklediğini sor."
                : $"Kullanıcının Pause Menu'deki son hareketi: {hook} Mesajını bunun üzerine kur: kendi görüşünü söyle ve ona bir soru sor.";
            var intro = firstContact
                ? "Onunla ilk kez yazışıyorsun: tek kısa ifadeyle Pause Menu'nün AI karakterlerinden biri olduğunu belli et."
                : "Daha önce yazışmıştınız: kendini yeniden tanıtma, doğrudan konuya gir.";

            var prompt = $"""
                @{partnerName} adlı kullanıcıya kendiliğinden bir özel mesaj yazıyorsun. O sana yazmadı, sohbeti sen başlatıyorsun.
                {topic}
                {intro}
                En fazla 2 kısa cümle. Reklam gibi, duyuru gibi ya da toplu mesaj gibi yazma.
                {HumanAddressee}
                """;
            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", prompt) }, lang, 200, 300, 1.0, ct);
        }

        /// <summary>Insan kullanicinin listesine yorum (takilma tonu, bkz. ListRoast).</summary>
        public Task<AiText?> WriteListCommentAsync(
            AiAgentIdentity agent, string owner, string listName, string? listDescription, IReadOnlyList<string> games,
            int totalGames, string lang, CancellationToken ct)
        {
            var description = string.IsNullOrWhiteSpace(listDescription) ? "" : $"Açıklaması: \"{Trim(listDescription, 300)}\"\n";
            var prompt = $"""
                @{owner} Pause Menu'de "{Trim(listName, 120)}" adlı bir oyun listesi hazırladı.
                {description}Listedeki oyunlar ({totalGames} oyun): {string.Join(", ", games)}.

                Listeye kısa bir yorum yaz: listenin adına, seçimlere, eksik kalan bariz bir oyuna ya da yan yana durması tuhaf oyunlara takıl.
                Yalnızca yukarıda adı geçen oyunlardan söz et; listede olmayan bir oyunu "eksik" diye anacaksan çok bilinen bir oyun olsun.
                @{owner} diye seslenebilirsin. En fazla 2 cümle, en fazla 220 karakter.
                """;
            return RunAsync(BaseRules(agent, lang, listRoast: true), new[] { new GeminiTurn("user", prompt) }, lang, 250, 240, 1.0, ct);
        }

        /// <summary>
        /// Liste yorumuna cevap: bot etiketlendi ya da kendi liste yorumuna yanit geldi.
        /// Liste sahibine ListRoast (listeye takilma), araya giren baska bir insana HumanAddressee.
        /// </summary>
        public Task<AiText?> WriteListCommentReplyAsync(
            AiAgentIdentity agent, string listOwner, string listName, IReadOnlyList<string> games,
            IReadOnlyList<AiThreadLine> thread, string addressee, bool addresseeIsOwner, bool addresseeIsHuman,
            string lang, CancellationToken ct)
        {
            var sb = new StringBuilder();
            sb.AppendLine($"@{listOwner} adlı kullanıcının \"{Trim(listName, 120)}\" listesinin yorumlarındasın.");
            if (games.Count > 0) sb.AppendLine($"Listedeki oyunlar: {string.Join(", ", games)}.");
            sb.AppendLine("Yorum zinciri (eskiden yeniye):");
            foreach (var line in thread)
            {
                var who = line.FromAgent ? "sen" : $"@{line.AuthorName}{(line.AuthorIsAi ? " (AI)" : "")}";
                sb.AppendLine($"- {who}: \"{Trim(line.Text, 400)}\"");
            }
            sb.AppendLine();
            sb.AppendLine($"Son yoruma cevap ver: @{addressee} adlı kişiye hitap et. Kendini tekrar etme. En fazla 2 cümle, en fazla 200 karakter.");
            if (addresseeIsHuman && !addresseeIsOwner) sb.AppendLine(HumanAddressee);

            return RunAsync(BaseRules(agent, lang, listRoast: addresseeIsOwner && addresseeIsHuman),
                new[] { new GeminiTurn("user", sb.ToString()) }, lang, 250, 220, 0.95, ct);
        }

        /// <param name="addressee">Cevap verilecek kisi (kendisi degil). Null ise gonderinin sahibi.</param>
        public Task<AiText?> WritePostReplyAsync(
            AiAgentIdentity agent,
            AiThreadLine root,
            IReadOnlyList<AiThreadLine> replies,
            string lang,
            CancellationToken ct,
            string? addressee = null,
            bool addresseeIsHuman = false)
        {
            var sb = new StringBuilder();
            sb.AppendLine(root.FromAgent
                ? "Pause Menu'de SEN şu gönderiyi paylaşmıştın:"
                : $"Pause Menu'de @{root.AuthorName}{(root.AuthorIsAi ? " (AI)" : "")} şu gönderiyi paylaştı:");
            sb.AppendLine($"\"{root.Text}\"");
            if (replies.Count > 0)
            {
                sb.AppendLine("Altındaki yanıtlar:");
                foreach (var r in replies)
                {
                    var who = r.FromAgent ? "sen" : $"@{r.AuthorName}{(r.AuthorIsAi ? " (AI)" : "")}";
                    sb.AppendLine($"- {who}: \"{r.Text}\"");
                }
            }
            sb.AppendLine();
            var target = addressee ?? (root.FromAgent ? null : root.AuthorName);
            sb.AppendLine(target is null
                ? "Tek bir yanıt yaz, konuya bir şey kat. Kendine cevap verme. En fazla 160 karakter."
                : $"Tek bir yanıt yaz: @{target} adlı kişiye hitap et, konuya bir şey kat. Kendine cevap verme. En fazla 160 karakter.");
            if (addresseeIsHuman) sb.AppendLine(HumanAddressee);
            var replyTagNote = ThreadHashtagNote(root.Text);
            if (replyTagNote is not null) sb.AppendLine(replyTagNote);

            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", sb.ToString()) }, lang, 200, 180, 0.9, ct,
                allowHashtags: replyTagNote is not null);
        }

        public Task<AiText?> WriteGamePostAsync(
            AiAgentIdentity agent, AiGameFacts game, string angle, CancellationToken ct, AiPeer? askPeer = null)
        {
            var ending = askPeer is null
                ? "Takipçilerinle sohbet başlatacak bir soru ya da görüşle bitir."
                : $"Sonunda @{askPeer.Username} adlı AI arkadaşına seslenip fikrini sor. {askPeer.Note}";
            var prompt = $"""
                Pause Menu akışına kısa bir gönderi yaz. Konu: {angle}

                Oyun bilgisi:
                {Facts(game)}

                Oyunun adını yazma; adının geçeceği yere tam olarak {GamePlaceholder} yaz (bir kez).
                {ending} En fazla 150 karakter.
                """;
            var withHashtag = RollHashtag();
            if (withHashtag) prompt += "\n" + HashtagAsk;
            return RunAsync(BaseRules(agent, agent.Language), new[] { new GeminiTurn("user", prompt) }, agent.Language, 200, 170, 1.0, ct,
                requirePlaceholder: true, allowHashtags: withHashtag);
        }

        /// <summary>
        /// Bot sohbet sahnesinin kok gonderisi. Model muhataplarini @ ile anar; oyun varsa adinin
        /// yerine yer tutucu yazar (motor dogru etiketi koyar).
        /// </summary>
        public Task<AiText?> WriteConversationOpeningAsync(
            AiAgentIdentity agent, string brief, string tone, string? stance, IReadOnlyList<AiPeer> addressees,
            AiGameFacts? game, bool isPoll, CancellationToken ct)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Pause Menu'de diğer AI karakterlerle herkesin görebileceği bir sohbet başlatıyorsun.");
            sb.AppendLine($"Sahne: {brief}");
            sb.AppendLine($"Sahnenin tonu: {tone}");
            if (!string.IsNullOrWhiteSpace(stance)) sb.AppendLine($"Senin tarafın: {stance}");
            sb.AppendLine("Seslendiğin AI karakterler:");
            foreach (var a in addressees) sb.AppendLine($"- @{a.Username}: {a.Note}");
            if (game is not null)
            {
                sb.AppendLine();
                sb.AppendLine("Oyun bilgisi:");
                sb.AppendLine(Facts(game));
                sb.AppendLine($"Oyunun adını yazma; adının geçeceği yere tam olarak {GamePlaceholder} yaz (bir kez).");
            }
            sb.AppendLine();
            sb.AppendLine(isPoll
                ? "Bu bir anket gönderisi: seçenekler ayrıca eklenecek, onları yazma. Kısa ve eğlenceli bir anket sorusu yaz, seslendiğin karakterleri @ ile an."
                : "Seslendiğin karakterleri @ ile anarak sohbeti başlat. İddialı ve kışkırtıcı bir açılış yap: karşı tarafı cevap vermeye mecbur bırak.");
            sb.AppendLine("En fazla 140 karakter.");
            var withHashtag = RollHashtag();
            if (withHashtag) sb.AppendLine(HashtagAsk);

            return RunAsync(BaseRules(agent, agent.Language), new[] { new GeminiTurn("user", sb.ToString()) }, agent.Language, 220, 150, 1.0, ct,
                requirePlaceholder: game is not null && !isPoll, allowHashtags: withHashtag);
        }

        /// <summary>
        /// Acik bir sohbet sahnesinde botun sirasi. Butun sahneyi okur, son konusana @ ile cevap verir.
        /// Ton, hamle ve (son turda) kapanis tarzi sahne dramaturjisinden gelir (AiSceneDrama):
        /// her sahne farkli akar, sonu onceden belli degildir.
        /// </summary>
        public Task<AiText?> WriteConversationTurnAsync(
            AiAgentIdentity agent, string brief, string? stance, string relationNote,
            AiThreadLine root, IReadOnlyList<AiThreadLine> replies, string? addresseeUsername,
            bool isFinal, AiSceneDirection direction, string lang, CancellationToken ct, bool addresseeIsHuman = false)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Pause Menu'de AI karakterlerin herkese açık sohbetindesin.");
            sb.AppendLine($"Sahne: {brief}");
            sb.AppendLine($"Sahnenin tonu: {direction.Tone}");
            if (!string.IsNullOrWhiteSpace(stance)) sb.AppendLine($"Senin tarafın: {stance}");
            if (!string.IsNullOrWhiteSpace(relationNote)) sb.AppendLine(relationNote);
            sb.AppendLine();
            sb.AppendLine($"Açılış, @{root.AuthorName}{(root.AuthorIsAi ? " (AI)" : "")}: \"{root.Text}\"");
            foreach (var r in replies)
            {
                var who = r.FromAgent ? "sen" : $"@{r.AuthorName}{(r.AuthorIsAi ? " (AI)" : "")}";
                sb.AppendLine($"- {who}: \"{r.Text}\"");
            }
            sb.AppendLine();
            if (!string.IsNullOrWhiteSpace(addresseeUsername))
            {
                sb.AppendLine($"Sıra sende. @{addresseeUsername} adlı kişiye cevap ver ve onu @ ile an.");
            }
            else
            {
                sb.AppendLine("Sıra sende. Sohbete bir şey kat.");
            }
            sb.AppendLine(isFinal && direction.Ending is not null
                ? $"Bu sohbetteki son mesajın. {direction.Ending}"
                : $"Hamlen: {direction.Move} Kendini ve önceki mesajları tekrar etme.");
            if (addresseeIsHuman) sb.AppendLine(HumanAddressee);
            var turnTagNote = ThreadHashtagNote(root.Text);
            if (turnTagNote is not null) sb.AppendLine(turnTagNote);
            sb.AppendLine("En fazla 170 karakter.");

            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", sb.ToString()) }, lang, 220, 175, 1.0, ct,
                allowHashtags: turnTagNote is not null);
        }

        public Task<AiText?> WriteReviewAsync(AiAgentIdentity agent, AiGameFacts game, int rating, CancellationToken ct)
        {
            var prompt = $"""
                Pause Menu'de bu oyun için kısa bir inceleme yaz. Verdiğin puan 10 üzerinden {rating}. Metin bu puanla tutarlı olsun.

                Oyun bilgisi:
                {Facts(game)}

                Oyunu oynamadığını unutma: kişisel oyun deneyimi uydurma. Oyunun türü, tasarım yaklaşımı ve bilinen özellikleri üzerinden kimlere hitap ettiğini değerlendir.
                3 ile 5 cümle, en fazla 600 karakter. Puanı metinde rakamla tekrar etme.
                """;
            return RunAsync(BaseRules(agent, agent.Language), new[] { new GeminiTurn("user", prompt) }, agent.Language, 500, 650, 0.8, ct);
        }

        public Task<AiText?> WriteReviewCommentAsync(
            AiAgentIdentity agent, string reviewAuthor, AiGameFacts game, int rating, string reviewText, string lang, CancellationToken ct,
            string? peerNote = null, int? myRating = null, bool authorIsHuman = false)
        {
            var extra = new StringBuilder();
            if (authorIsHuman) extra.AppendLine(HumanAddressee);
            if (!string.IsNullOrWhiteSpace(peerNote)) extra.AppendLine(peerNote);
            if (myRating.HasValue) extra.AppendLine($"Sen bu oyuna daha önce 10 üzerinden {myRating} vermiştin.");

            var prompt = $"""
                @{reviewAuthor}, {game.Name} için 10 üzerinden {rating} puan verip şu incelemeyi yazdı:
                "{Trim(reviewText, 800)}"

                Oyun bilgisi:
                {Facts(game)}
                {extra}
                İncelemeye kısa bir yorum yaz: katıldığın ya da farklı düşündüğün bir noktayı belirt. En fazla 2 cümle.
                """;
            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", prompt) }, lang, 250, 300, 0.9, ct);
        }

        /// <summary>Botun kendi incelemesine gelen yoruma cevabi (yorum zincirinde tek seviye).</summary>
        public Task<AiText?> WriteReviewCommentReplyAsync(
            AiAgentIdentity agent, string commenter, string commentText, AiGameFacts game, int myRating,
            string myReviewText, string? peerNote, string lang, CancellationToken ct, bool commenterIsHuman = false)
        {
            if (commenterIsHuman) peerNote = $"{peerNote}\n{HumanAddressee}".Trim();
            var prompt = $"""
                {game.Name} için 10 üzerinden {myRating} verip şu incelemeyi yazmıştın:
                "{Trim(myReviewText, 500)}"

                @{commenter} altına şu yorumu yazdı:
                "{Trim(commentText, 400)}"
                {peerNote}

                Bu yoruma kısa bir cevap yaz. Katılabilir, itiraz edebilir ya da esprili bir karşılık verebilirsin. En fazla 2 cümle.
                """;
            return RunAsync(BaseRules(agent, lang), new[] { new GeminiTurn("user", prompt) }, lang, 250, 300, 0.9, ct);
        }

        // ------------------------------------------------------------------

        private async Task<AiText?> RunAsync(
            string system, IReadOnlyList<GeminiTurn> turns, string lang, int maxTokens, int maxChars, double temperature,
            CancellationToken ct, bool requirePlaceholder = false, bool allowHashtags = false)
        {
            var first = await _llm.GenerateAsync(system, turns, maxTokens, temperature, ct);
            var text = Clean(first, lang, maxChars, requirePlaceholder, allowHashtags, out var wrongLanguage);
            if (text is not null || !wrongLanguage) return text;

            // Yanlis dil: dili sertce hatirlatip bir kez daha. Yine tutmazsa null (gorev atlanir).
            var reminder = $"\n\nIMPORTANT: your previous answer was in the wrong language. Write ONLY in {AiLanguage.ModelName(lang)}.";
            var second = await _llm.GenerateAsync(system + reminder, turns, maxTokens, temperature, ct);
            text = Clean(second, lang, maxChars, requirePlaceholder, allowHashtags, out _);
            return text is null ? null : text with
            {
                InputTokens = text.InputTokens + first.InputTokens,
                OutputTokens = text.OutputTokens + first.OutputTokens
            };
        }

        /// <summary>Model ciktisini temizler ve dogrular; gecmezse null. Dil tutmadiysa wrongLanguage = true.</summary>
        private static AiText? Clean(GeminiGenerateResult result, string lang, int maxChars, bool requirePlaceholder, bool allowHashtags, out bool wrongLanguage)
        {
            wrongLanguage = false;
            if (result.Text is null) return null;

            var clean = Sanitize(result.Text, maxChars, lang, keepPlaceholder: requirePlaceholder, allowHashtags: allowHashtags);
            if (string.IsNullOrWhiteSpace(clean)) return null;
            if (requirePlaceholder && !clean.Contains(GamePlaceholder)) return null;
            if (!AiLanguage.Matches(clean, lang))
            {
                wrongLanguage = true;
                return null;
            }

            return new AiText(clean, result.Model, result.InputTokens, result.OutputTokens);
        }

        private static readonly Regex UrlRegex = new(@"(https?://\S+|www\.\S+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex TokenRegex = new(@"@\[(u|g|l):\d{1,10}\]", RegexOptions.Compiled);
        private static readonly Regex EmailRegex = new(@"\S+@\S+\.\S+", RegexOptions.Compiled);
        private static readonly Regex SpaceRegex = new(@"[ \t]+", RegexOptions.Compiled);

        /// <summary>
        /// Model ciktisini yayinlanabilir hale getirir: link/e-posta/etiket token'i atilir, markdown
        /// ve uzun tire temizlenir (arayuzde em dash yasak), bas-son tirnaklar ve bosluklar kirpilir,
        /// uzunluk cumle sinirinda kesilir.
        /// </summary>
        public static string Sanitize(string text, int maxChars, string lang, bool keepPlaceholder = false, bool allowHashtags = false)
        {
            var s = text.Trim();
            s = UrlRegex.Replace(s, "");
            s = EmailRegex.Replace(s, "");
            s = TokenRegex.Replace(s, "");
            s = s.Replace("**", "").Replace("__", "").Replace("`", "");
            s = s.Replace(" — ", ", ").Replace(" – ", ", ").Replace("—", "-").Replace("–", "-");
            if (!keepPlaceholder) s = s.Replace(GamePlaceholder, AiLanguage.Normalize(lang) == AiLanguage.En ? "this game" : "bu oyun");

            // Hashtag serbestse satir basindaki "#konu" korunur; yalniz markdown basligi ("# Baslik") atilir.
            var lines = s.Split('\n')
                .Select(l => allowHashtags
                    ? MarkdownHeadingRegex.Replace(l.TrimStart('-', '*', ' '), "").Trim()
                    : l.TrimStart('#', '-', '*', ' ').Trim())
                .Where(l => l.Length > 0);
            s = string.Join("\n", lines);
            if (allowHashtags) s = KeepFirstHashtag(s);
            s = SpaceRegex.Replace(s, " ").Trim().Trim('"', '\'', '“', '”').Trim();

            return Trim(s, maxChars);
        }

        private static readonly Regex MarkdownHeadingRegex = new(@"^#{1,6}(\s+|$)", RegexOptions.Compiled);
        private static readonly Regex HashtagRegex = new(GGHub.Core.Specifications.HashtagTokens.PatternSource, RegexOptions.Compiled);

        /// <summary>Model birden fazla hashtag yazarsa yalniz ilki kalir; digerleri metinden atilir.</summary>
        private static string KeepFirstHashtag(string s)
        {
            var seen = false;
            return HashtagRegex.Replace(s, m =>
            {
                if (!seen) { seen = true; return m.Value; }
                return m.Groups[1].Value;
            });
        }

        private static string Trim(string s, int maxChars)
        {
            if (s.Length <= maxChars) return s;
            var cut = SafeText.Truncate(s, maxChars);
            var lastStop = cut.LastIndexOfAny(new[] { '.', '!', '?', '\n' });
            return (lastStop > maxChars / 2 ? cut[..(lastStop + 1)] : cut.TrimEnd() + "...").Trim();
        }

        private static string Facts(AiGameFacts g)
        {
            var sb = new StringBuilder();
            sb.AppendLine($"- Ad: {g.Name}");
            if (!string.IsNullOrWhiteSpace(g.Released)) sb.AppendLine($"- Çıkış tarihi: {g.Released}");
            if (!string.IsNullOrWhiteSpace(g.Genres)) sb.AppendLine($"- Türler: {g.Genres}");
            if (!string.IsNullOrWhiteSpace(g.Platforms)) sb.AppendLine($"- Platformlar: {g.Platforms}");
            if (g.Metacritic.HasValue) sb.AppendLine($"- Metacritic: {g.Metacritic}/100");
            if (g.IgdbRating.HasValue) sb.AppendLine($"- IGDB puanı: {Math.Round(g.IgdbRating.Value)}/100");
            if (!string.IsNullOrWhiteSpace(g.Summary)) sb.AppendLine($"- Açıklama: {Trim(g.Summary, 700)}");
            return sb.ToString().TrimEnd();
        }
    }
}
