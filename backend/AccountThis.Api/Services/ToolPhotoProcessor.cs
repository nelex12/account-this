using SkiaSharp;

namespace AccountThis.Api.Services;

public sealed class ToolPhotoProcessor : IDisposable
{
    public const int MaxUploadBytes = 10 * 1024 * 1024;
    public const int MaxRequestBytes = MaxUploadBytes + 64 * 1024;
    private const long MaxPixels = 40_000_000;
    private const int MaxSide = 1600;
    private const int MaxStoredBytes = 512 * 1024;
    private static readonly int[] WebpQualities = [82, 62, 42];

    // PNG can require decoding at full resolution. Limit peak pixel memory across requests.
    private readonly SemaphoreSlim _decoder = new(1, 1);

    public void Dispose() => _decoder.Dispose();

    public async Task<byte[]> ProcessAsync(IFormFile photo, CancellationToken cancellationToken)
    {
        if (photo.Length == 0)
            throw new ToolPhotoException(StatusCodes.Status400BadRequest, "Файл пуст.");
        if (photo.Length > MaxUploadBytes)
            throw new ToolPhotoException(StatusCodes.Status413PayloadTooLarge, "Размер файла превышает 10 МиБ.");

        await using var stream = photo.OpenReadStream();
        var header = new byte[12];
        var bytesRead = await stream.ReadAtLeastAsync(header, header.Length, false, cancellationToken);
        var format = DetectFormat(header.AsSpan(0, bytesRead));
        if (format is null)
            throw new ToolPhotoException(StatusCodes.Status415UnsupportedMediaType, "Поддерживаются только JPEG, PNG и WebP.");
        stream.Position = 0;

        await _decoder.WaitAsync(cancellationToken);
        try
        {
            return ConvertPhoto(stream, format.Value, cancellationToken);
        }
        finally
        {
            _decoder.Release();
        }
    }

    private static SKEncodedImageFormat? DetectFormat(ReadOnlySpan<byte> header)
    {
        if (header.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]))
            return SKEncodedImageFormat.Jpeg;
        if (header.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
            return SKEncodedImageFormat.Png;
        if (header.Length >= 12 && header.StartsWith("RIFF"u8) && header[8..12].SequenceEqual("WEBP"u8))
            return SKEncodedImageFormat.Webp;
        return null;
    }

    private static byte[] ConvertPhoto(Stream stream, SKEncodedImageFormat format, CancellationToken cancellationToken)
    {
        using var codec = SKCodec.Create(stream);
        if (codec is null || codec.EncodedFormat != format || codec.Info.Width <= 0 || codec.Info.Height <= 0)
            throw InvalidPhoto();

        var size = codec.Info.Size;
        if ((long)size.Width * size.Height > MaxPixels)
            throw new ToolPhotoException(StatusCodes.Status413PayloadTooLarge, "Разрешение фото превышает 40 Мп.");

        var scale = Math.Min(1f, (float)MaxSide / Math.Max(size.Width, size.Height));
        var decoded = scale < 1 ? codec.GetScaledDimensions(scale) : size;
        using var srgb = SKColorSpace.CreateSrgb();
        using var bitmap = new SKBitmap(new SKImageInfo(decoded.Width, decoded.Height, SKColorType.Rgba8888, SKAlphaType.Premul, srgb));
        if (codec.GetPixels(bitmap.Info, bitmap.GetPixels(), bitmap.RowBytes, SKCodecOptions.Default) != SKCodecResult.Success)
            throw InvalidPhoto();

        bitmap.SetImmutable();
        using var source = SKImage.FromBitmap(bitmap);
        var origin = codec.EncodedOrigin;
        var rotate = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.LeftBottom
            or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom;
        var width = Math.Max(1, (int)Math.Round((rotate ? size.Height : size.Width) * scale));
        var height = Math.Max(1, (int)Math.Round((rotate ? size.Width : size.Height) * scale));
        var orientedWidth = rotate ? bitmap.Height : bitmap.Width;
        var orientedHeight = rotate ? bitmap.Width : bitmap.Height;
        var orientation = OrientationMatrix(origin, bitmap.Width, bitmap.Height);

        while (true)
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var raster = new SKBitmap(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul, srgb));
            using (var canvas = new SKCanvas(raster))
            {
                canvas.Clear(SKColors.Transparent);
                canvas.Scale((float)width / orientedWidth, (float)height / orientedHeight);
                canvas.Concat(orientation);
                canvas.DrawImage(source, 0, 0, new SKSamplingOptions(SKFilterMode.Linear));
            }

            raster.SetImmutable();
            using var image = SKImage.FromBitmap(raster);
            foreach (var quality in WebpQualities)
            {
                using var output = image.Encode(SKEncodedImageFormat.Webp, quality);
                if (output is not null && output.Size <= MaxStoredBytes)
                    return output.ToArray();
            }

            if (width == 1 && height == 1)
                throw new InvalidOperationException("Не удалось закодировать фото в WebP.");
            width = Math.Max(1, width * 3 / 4);
            height = Math.Max(1, height * 3 / 4);
        }
    }

    private static SKMatrix OrientationMatrix(SKEncodedOrigin origin, int width, int height) => origin switch
    {
        SKEncodedOrigin.TopRight => new(-1, 0, width, 0, 1, 0, 0, 0, 1),
        SKEncodedOrigin.BottomRight => new(-1, 0, width, 0, -1, height, 0, 0, 1),
        SKEncodedOrigin.BottomLeft => new(1, 0, 0, 0, -1, height, 0, 0, 1),
        SKEncodedOrigin.LeftTop => new(0, 1, 0, 1, 0, 0, 0, 0, 1),
        SKEncodedOrigin.RightTop => new(0, -1, height, 1, 0, 0, 0, 0, 1),
        SKEncodedOrigin.RightBottom => new(0, -1, height, -1, 0, width, 0, 0, 1),
        SKEncodedOrigin.LeftBottom => new(0, 1, 0, -1, 0, width, 0, 0, 1),
        _ => SKMatrix.Identity,
    };

    private static ToolPhotoException InvalidPhoto() =>
        new(StatusCodes.Status400BadRequest, "Файл повреждён или не является изображением.");
}

public sealed class ToolPhotoException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}
