using System.Net;
using System.Net.Http.Headers;
using AccountThis.Api.Models;
using AccountThis.Api.Tests.Infrastructure;
using SkiaSharp;

namespace AccountThis.Api.Tests.Api;

[Collection("Api")]
public class ToolPhotosTests(ApiFactory factory)
{
    private readonly HttpClient _client = factory.CreateClient();

    [Fact]
    public async Task Photo_Lifecycle_IsScopedToCompanyAndKeepsOneNormalizedImage()
    {
        var owner = await factory.CreateOwnerAsync(_client);
        var issuer = await factory.CreateEmployeeAsync(_client, owner, UserRole.Issuer);
        var worker = await factory.CreateEmployeeAsync(_client, owner, UserRole.Worker);
        var stranger = await factory.CreateOwnerAsync(_client);
        var id = await _client.CreateToolAsync(owner);
        var toolPath = $"/api/tools/{id}";
        var photoPath = toolPath + "/photo";
        var original = MakePhoto(2200, 1100, SKEncodedImageFormat.Png);

        Assert.Equal(HttpStatusCode.Unauthorized, (await _client.GetAsync(photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.SendAs(owner, HttpMethod.Get, photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Upload(worker, photoPath, original)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Upload(stranger, photoPath, original)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Upload(issuer, photoPath, original)).StatusCode);

        var card = await (await _client.SendAs(owner, HttpMethod.Get, toolPath)).ReadJsonAsync();
        Assert.True(card.GetProperty("hasPhoto").GetBoolean());
        var list = await (await _client.SendAs(issuer, HttpMethod.Get, "/api/tools")).ReadJsonAsync();
        Assert.True(Assert.Single(list.EnumerateArray()).GetProperty("hasPhoto").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await _client.SendAs(worker, HttpMethod.Get, photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.SendAs(stranger, HttpMethod.Get, photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.SendAs(stranger, HttpMethod.Delete, photoPath)).StatusCode);
        using var normalized = await Download(owner, photoPath);
        Assert.Equal((1600, 800), (normalized.Width, normalized.Height));

        Assert.Equal(HttpStatusCode.NoContent, (await Upload(owner, photoPath, MakePhoto(40, 20, SKEncodedImageFormat.Webp))).StatusCode);
        using var replaced = await Download(issuer, photoPath);
        Assert.Equal((40, 20), (replaced.Width, replaced.Height));

        Assert.Equal(HttpStatusCode.NoContent, (await _client.SendAs(issuer, HttpMethod.Delete, photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await _client.SendAs(owner, HttpMethod.Delete, photoPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.SendAs(owner, HttpMethod.Get, photoPath)).StatusCode);
        card = await (await _client.SendAs(owner, HttpMethod.Get, toolPath)).ReadJsonAsync();
        Assert.False(card.GetProperty("hasPhoto").GetBoolean());
    }

    [Fact]
    public async Task Upload_RotatesJpegByExifAndKeepsInvalidReplacementFromChangingIt()
    {
        var owner = await factory.CreateOwnerAsync(_client);
        var photoPath = $"/api/tools/{await _client.CreateToolAsync(owner)}/photo";
        var jpeg = MakePhoto(80, 40, SKEncodedImageFormat.Jpeg);
        // APP1 containing TIFF orientation 6 (90 degrees clockwise).
        byte[] orientation = [
            0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0,
            73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 18, 1,
            3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
        ];
        byte[] rotated = [.. jpeg[..2], .. orientation, .. jpeg[2..]];
        Assert.Equal(HttpStatusCode.NoContent, (await Upload(owner, photoPath, rotated)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Upload(owner, photoPath, [0xff, 0xd8, 0xff, 0xe0])).StatusCode);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, (await Upload(owner, photoPath, "<svg/>"u8.ToArray())).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Upload(owner, photoPath, new byte[10 * 1024 * 1024 + 1])).StatusCode);
        // A 10,000 × 4,001 IHDR is enough to hit the pixel limit before the decoder reads IDAT.
        var pngHeader = Convert.FromHexString("89504e470d0a1a0a0000000d494844520000271000000fa10806000000978ad50c");
        byte[] oversized = [.. pngHeader, .. MakePhoto(10, 10, SKEncodedImageFormat.Png)[33..]];
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Upload(owner, photoPath, oversized)).StatusCode);

        using var actual = await Download(owner, photoPath);
        Assert.Equal((40, 80), (actual.Width, actual.Height));
        var point = actual.GetPixel(20, 10);
        Assert.True(point.Red > point.Blue);
        point = actual.GetPixel(20, 65);
        Assert.True(point.Blue > point.Red);
    }

    private async Task<HttpResponseMessage> Upload(TestUser user, string path, byte[] bytes)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", user.Jwt);
        using var form = new MultipartFormDataContent
        {
            { new ByteArrayContent(bytes), "photo", "test.bin" },
        };
        request.Content = form;
        return await _client.SendAsync(request);
    }

    private async Task<SKBitmap> Download(TestUser user, string path)
    {
        using var response = await _client.SendAs(user, HttpMethod.Get, path);
        response.EnsureSuccessStatusCode();
        Assert.Equal("image/webp", response.Content.Headers.ContentType?.MediaType);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var bytes = await response.Content.ReadAsByteArrayAsync();
        Assert.InRange(bytes.Length, 1, 512 * 1024);
        using var codec = SKCodec.Create(new SKMemoryStream(bytes));
        Assert.Equal(SKEncodedImageFormat.Webp, codec.EncodedFormat);
        return SKBitmap.Decode(codec);
    }

    private static byte[] MakePhoto(int width, int height, SKEncodedImageFormat format)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        using (var paint = new SKPaint { Color = SKColors.Red })
        {
            canvas.Clear(SKColors.Blue);
            canvas.DrawRect(0, 0, width / 2f, height, paint);
        }
        using var image = SKImage.FromBitmap(bitmap);
        using var encoded = image.Encode(format, 90);
        return encoded.ToArray();
    }
}
