using System.Net;
using System.Text.Json;
using AccountThis.Api.Models;
using AccountThis.Api.Tests.Infrastructure;
using AccountThis.Worker;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace AccountThis.Api.Tests.Api;

[Collection("Api")]
public class TelegramNotificationsTests(ApiFactory factory)
{
    private const string Settings = "/api/notifications/settings";
    private readonly HttpClient _client = factory.CreateClient();

    [Fact]
    public async Task OwnerLinksChatAndReceivesOnlyCurrentCompanyAlerts()
    {
        var owner = await factory.CreateOwnerAsync(_client);
        var issuer = await factory.CreateEmployeeAsync(_client, owner, UserRole.Issuer);
        var employee = await factory.CreateEmployeeAsync(_client, owner, UserRole.Worker);
        var otherOwner = await factory.CreateOwnerAsync(_client);
        Assert.Equal(HttpStatusCode.Forbidden, (await _client.SendAs(issuer, HttpMethod.Put, Settings, new { returnDueHours = 2 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _client.SendAs(owner, HttpMethod.Put, Settings, new { returnDueHours = 0 })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await _client.SendAs(owner, HttpMethod.Put, Settings, new { returnDueHours = 2 })).StatusCode);

        var link = await _client.SendAs(owner, HttpMethod.Post, Settings + "/telegram/link");
        Assert.Equal(HttpStatusCode.OK, link.StatusCode);
        Assert.True(link.Headers.CacheControl?.NoStore);
        var url = new Uri((await link.ReadJsonAsync()).GetProperty("url").GetString()!);
        Assert.Equal("/AccountThisTestBot", url.AbsolutePath);
        var command = "/start " + url.Query["?start=".Length..];

        await using var db = NpgsqlDataSource.Create(factory.ConnectionStringFor("accountthis_test"));
        var telegram = new TelegramMessages();
        using var bot = new TelegramBot(new HttpClient(telegram) { BaseAddress = new Uri("https://telegram.test/") });
        using var linking = new TelegramLinkWorker(db, bot, NullLogger<TelegramLinkWorker>.Instance);
        await linking.HandleMessageAsync(Message(command, "group", -42), default);
        Assert.Empty(telegram.Sent);
        await linking.HandleMessageAsync(Message(command, "private", 42), default);
        await linking.HandleMessageAsync(Message(command, "private", 43), default);
        Assert.Contains("Telegram подключён", telegram.Sent[0].Text);
        Assert.Contains("Ссылка недействительна", telegram.Sent[1].Text);

        var settings = await (await _client.SendAs(owner, HttpMethod.Get, Settings)).ReadJsonAsync();
        Assert.True(settings.GetProperty("telegramLinked").GetBoolean());
        Assert.Equal(2, settings.GetProperty("returnDueHours").GetInt32());
        var otherSettings = await (await _client.SendAs(otherOwner, HttpMethod.Get, Settings)).ReadJsonAsync();
        Assert.False(otherSettings.GetProperty("telegramLinked").GetBoolean());
        Assert.Equal(JsonValueKind.Null, otherSettings.GetProperty("returnDueHours").ValueKind);

        var overdueTool = await _client.CreateToolAsync(owner, "Перфоратор");
        var returnedTool = await _client.CreateToolAsync(owner, "Шуруповёрт");
        await using (var seed = db.CreateCommand("""
            UPDATE telegram_bindings SET linked_at = now() - INTERVAL '1 minute' WHERE owner_id = @owner;
            INSERT INTO notifications (event_id, company_id, type, user_id, occurred_at) VALUES
                (gen_random_uuid(), @company, 'SessionReuseDetected', @employee, @now),
                (gen_random_uuid(), @company, 'SessionReuseDetected', @employee, @now - 600),
                (gen_random_uuid(), @other, 'SessionReuseDetected', @other_owner, @now);
            INSERT INTO notifications (event_id, company_id, type, user_id, flags, occurred_at) VALUES
                (gen_random_uuid(), @company, 'SuspiciousSync', @issuer, '{"INVALID_WORKER_SIG": 2, "TIME_DRIFT": 1}', @now),
                (gen_random_uuid(), @company, 'SuspiciousSync', @issuer, '{"UNKNOWN_TOOL": 1}', @now - 600),
                (gen_random_uuid(), @other, 'SuspiciousSync', @other_owner, '{"UNKNOWN_TOOL": 1}', @now);
            INSERT INTO rental_logs (company_id, issuer_id, tool_id, worker_id, action, tool_condition,
                                     qr_timestamp, worker_signature, signed_payload, scanned_at, validation_flag)
            SELECT @company, @issuer, tool, @employee, operation::rental_action, 'Good',
                   @now - age, gen_random_uuid()::text, gen_random_uuid()::text, @now, 'VALID'
            FROM (VALUES (@overdue, 'TAKE', 10800), (@returned, 'TAKE', 10800), (@returned, 'GIVE', 9000))
                AS rental(tool, operation, age)
            """))
        {
            seed.Parameters.AddWithValue("company", owner.CompanyId);
            seed.Parameters.AddWithValue("owner", owner.Id);
            seed.Parameters.AddWithValue("other", otherOwner.CompanyId);
            seed.Parameters.AddWithValue("other_owner", otherOwner.Id);
            seed.Parameters.AddWithValue("issuer", issuer.Id);
            seed.Parameters.AddWithValue("employee", employee.Id);
            seed.Parameters.AddWithValue("overdue", overdueTool);
            seed.Parameters.AddWithValue("returned", returnedTool);
            seed.Parameters.AddWithValue("now", DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            await seed.ExecuteNonQueryAsync();
        }

        telegram.Sent.Clear();
        using var delivery = new TelegramDeliveryWorker(db, bot, NullLogger<TelegramDeliveryWorker>.Instance);
        Assert.True(await delivery.DeliverNextAsync(default));
        Assert.True(await delivery.DeliverNextAsync(default));
        Assert.True(await delivery.DeliverNextAsync(default));
        Assert.False(await delivery.DeliverNextAsync(default));
        Assert.Collection(telegram.Sent,
            alert => { Assert.Equal(42, alert.Chat); Assert.Contains("Перфоратор", alert.Text); },
            alert => { Assert.Equal(42, alert.Chat); Assert.Contains("возможна кража сессии", alert.Text); },
            alert =>
            {
                Assert.Equal(42, alert.Chat);
                Assert.Contains("подозрительные записи журнала", alert.Text);
                Assert.Contains("INVALID_WORKER_SIG — 2", alert.Text);
                Assert.Contains("TIME_DRIFT — 1", alert.Text);
            });

        Assert.Equal(HttpStatusCode.NoContent, (await _client.SendAs(owner, HttpMethod.Delete, Settings + "/telegram")).StatusCode);
        settings = await (await _client.SendAs(owner, HttpMethod.Get, Settings)).ReadJsonAsync();
        Assert.False(settings.GetProperty("telegramLinked").GetBoolean());
    }

    private static JsonElement Message(string text, string type, long id) =>
        JsonSerializer.SerializeToElement(new { text, chat = new { type, id } });

    private sealed class TelegramMessages : HttpMessageHandler
    {
        public List<(long Chat, string Text)> Sent { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Assert.Equal("/sendMessage", request.RequestUri!.AbsolutePath);
            using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancellationToken));
            Sent.Add((json.RootElement.GetProperty("chat_id").GetInt64(), json.RootElement.GetProperty("text").GetString()!));
            return new HttpResponseMessage(HttpStatusCode.OK);
        }
    }
}
