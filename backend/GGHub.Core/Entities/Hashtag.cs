namespace GGHub.Core.Entities
{
    /// <summary>
    /// Gonderilerde kullanilan "#konu" etiketi. Key karsilastirma anahtaridir
    /// (HashtagTokens.ToKey), Display ilk yazilan bicimdir.
    /// </summary>
    public class Hashtag
    {
        public int Id { get; set; }

        public string Key { get; set; } = string.Empty;

        public string Display { get; set; } = string.Empty;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public ICollection<PostHashtag> Posts { get; set; } = new List<PostHashtag>();
    }

    /// <summary>Gonderi-etiket bagi. Gonderi silinince cascade ile gider.</summary>
    public class PostHashtag
    {
        public int PostId { get; set; }
        public Post Post { get; set; } = null!;

        public int HashtagId { get; set; }
        public Hashtag Hashtag { get; set; } = null!;
    }
}
