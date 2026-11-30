using System.Collections.Generic;

namespace GGHub.Application.Dtos
{
    /// <summary>"Neler konusuluyor?" satiri. Kind: "tag" (hashtag) ya da "game" (gonderide etiketlenen oyun).</summary>
    public class TrendingTopicDto
    {
        public string Kind { get; set; } = "tag";

        /// <summary>Baglanti anahtari: hashtag anahtari ya da oyun kimligi.</summary>
        public string Key { get; set; } = string.Empty;

        /// <summary>Gorunen ad: "#konu" ya da oyun adi.</summary>
        public string Label { get; set; } = string.Empty;

        /// <summary>Pencere icinde konuyu yazan farkli insan sayisi (botlar haric).</summary>
        public int PeopleCount { get; set; }

        public int PostCount { get; set; }
    }

    public class TopicPostsDto
    {
        public string Kind { get; set; } = "tag";
        public string Key { get; set; } = string.Empty;
        public string Label { get; set; } = string.Empty;
        public List<PostDto> Posts { get; set; } = new();
    }

    public class HashtagSuggestionDto
    {
        public string Key { get; set; } = string.Empty;
        public string Display { get; set; } = string.Empty;
        public int PostCount { get; set; }
    }

    /// <summary>appsettings "Trends" bolumu. Kullanici sayisi arttikca buradan sikilastirilir.</summary>
    public class TrendOptions
    {
        public int WindowHours { get; set; } = 48;
        public int RecentHours { get; set; } = 12;
        public int MinAuthors { get; set; } = 3;
        public int MinTopics { get; set; } = 3;
        public int MaxTopics { get; set; } = 5;
        public int CacheMinutes { get; set; } = 5;
    }
}
