using System.Net;
using Amazon.S3;
using Amazon.S3.Model;
using GGHub.Application.Interfaces;
using Microsoft.Extensions.Configuration;

namespace GGHub.Infrastructure.Services.Media
{
    /// <inheritdoc />
    public class R2MediaStore : IMediaStore
    {
        private readonly Func<IAmazonS3> _clientFactory;
        private readonly string? _bucket;
        private readonly string? _publicUrl;
        private readonly bool _signContentLength;
        private IAmazonS3? _client;

        public R2MediaStore(Func<IAmazonS3> clientFactory, IConfiguration configuration)
        {
            _clientFactory = clientFactory;
            _bucket = configuration["R2:BucketName"];
            _publicUrl = configuration["R2:PublicUrl"]?.TrimEnd('/');
            _signContentLength = configuration.GetValue<bool?>("Media:SignContentLength") ?? true;
        }

        private IAmazonS3 Client => _client ??= _clientFactory();
        private string Bucket => _bucket ?? throw new InvalidOperationException("R2:BucketName");

        public bool IsConfigured => !string.IsNullOrEmpty(_bucket) && !string.IsNullOrEmpty(_publicUrl);

        public string PublicUrl(string key) => $"{_publicUrl}/{key}";

        public string? KeyFromPublicUrl(string? url, string requiredKeyPrefix)
        {
            if (string.IsNullOrEmpty(url) || string.IsNullOrEmpty(_publicUrl)) return null;
            if (!url.StartsWith($"{_publicUrl}/{requiredKeyPrefix}", StringComparison.Ordinal)) return null;

            var key = url[(_publicUrl.Length + 1)..];
            return key.Contains("..") || key.Contains('?') || key.Contains('#') ? null : key;
        }

        public string CreateUploadUrl(string key, string contentType, long sizeBytes, TimeSpan lifetime)
        {
            var request = new GetPreSignedUrlRequest
            {
                BucketName = Bucket,
                Key = key,
                Verb = HttpVerb.PUT,
                Expires = DateTime.UtcNow.Add(lifetime),
                ContentType = contentType,
            };
            // Imzaya giren Content-Length: istemci bildirdiginden buyuk dosya yazamaz. Yine de complete'te olculur.
            if (_signContentLength) request.Headers.ContentLength = sizeBytes;

            return Client.GetPreSignedURL(request);
        }

        public async Task<MediaObjectInfo?> HeadAsync(string key, CancellationToken ct = default)
        {
            try
            {
                var head = await Client.GetObjectMetadataAsync(Bucket, key, ct);
                return new MediaObjectInfo(head.ContentLength, head.ETag, head.Headers.ContentType);
            }
            catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.NotFound)
            {
                return null;
            }
        }

        public async Task<byte[]> ReadRangeAsync(string key, long offset, int length, CancellationToken ct = default)
        {
            using var response = await Client.GetObjectAsync(new GetObjectRequest
            {
                BucketName = Bucket,
                Key = key,
                ByteRange = new ByteRange(offset, offset + length - 1),
            }, ct);

            using var buffer = new MemoryStream(length);
            await response.ResponseStream.CopyToAsync(buffer, ct);
            return buffer.ToArray();
        }

        public async Task<bool> CopyAsync(string sourceKey, string sourceETag, string targetKey, string contentType, string cacheControl, CancellationToken ct = default)
        {
            var request = new CopyObjectRequest
            {
                SourceBucket = Bucket,
                SourceKey = sourceKey,
                ETagToMatch = sourceETag,
                DestinationBucket = Bucket,
                DestinationKey = targetKey,
                MetadataDirective = S3MetadataDirective.REPLACE,
                ContentType = contentType,
            };
            request.Headers.CacheControl = cacheControl;

            try
            {
                await Client.CopyObjectAsync(request, ct);
                return true;
            }
            catch (AmazonS3Exception ex) when (ex.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.NotFound)
            {
                return false;
            }
        }

        public Task DeleteAsync(string key, CancellationToken ct = default) =>
            Client.DeleteObjectAsync(Bucket, key, ct);

        public async Task<long> MeasureBucketAsync(CancellationToken ct = default)
        {
            long total = 0;
            string? token = null;
            do
            {
                var page = await Client.ListObjectsV2Async(new ListObjectsV2Request
                {
                    BucketName = Bucket,
                    ContinuationToken = token,
                }, ct);
                total += page.S3Objects?.Sum(o => o.Size ?? 0) ?? 0;
                token = page.IsTruncated == true ? page.NextContinuationToken : null;
            } while (token != null);

            return total;
        }
    }
}
