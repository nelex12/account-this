using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace AccountThis.Worker;

internal sealed class TelegramBot(HttpClient client) : IDisposable
{
    public async Task<JsonElement> GetUpdatesAsync(long? offset, CancellationToken cancellationToken)
    {
        using var response = await client.PostAsJsonAsync("getUpdates",
            new { offset, timeout = 25, allowed_updates = new[] { "message" } }, cancellationToken);
        response.EnsureSuccessStatusCode();
        using var json = await JsonDocument.ParseAsync(
            await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        return json.RootElement.GetProperty("result").Clone();
    }

    public async Task<HttpStatusCode> SendAsync(long chatId, string text, CancellationToken cancellationToken)
    {
        using var response = await client.PostAsJsonAsync("sendMessage", new { chat_id = chatId, text }, cancellationToken);
        return response.StatusCode;
    }

    public void Dispose() => client.Dispose();
}
