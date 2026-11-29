namespace GGHub.Application.Exceptions
{
    /// <summary>
    /// Video yukleme kurali ihlali. Code makine okur (istemci dugmeyi gizlemek/mesaj secmek icin),
    /// Message kullanicinin dilinde.
    /// </summary>
    public class PostVideoException : Exception
    {
        public const string Disabled = "video_disabled";
        public const string Quota = "video_quota_exceeded";
        public const string Invalid = "video_invalid";

        public string Code { get; }

        public PostVideoException(string code, string message) : base(message)
        {
            Code = code;
        }
    }
}
