using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;

namespace AccountThis.Worker;

internal sealed class TelegramLinkWorker(
    NpgsqlDataSource dataSource, TelegramBot bot, ILogger<TelegramLinkWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        long? offset = null;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var updates = await bot.GetUpdatesAsync(offset, stoppingToken);
                foreach (var update in updates.EnumerateArray())
                {
                    if (update.TryGetProperty("message", out var message))
                        await HandleMessageAsync(message, stoppingToken);
                    offset = update.GetProperty("update_id").GetInt64() + 1;
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                // HTTP diagnostics may include the bot token from the URL.
                logger.LogWarning("Telegram polling failed ({ErrorType}). Retrying in 15 seconds.", ex.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
            }
        }
    }

    internal async Task HandleMessageAsync(JsonElement message, CancellationToken cancellationToken)
    {
        var chat = message.GetProperty("chat");
        if (chat.GetProperty("type").GetString() != "private" || !message.TryGetProperty("text", out var text))
            return;

        var parts = text.GetString()!.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length == 0 || parts[0] != "/start")
            return;

        var chatId = chat.GetProperty("id").GetInt64();
        if (parts.Length == 1)
        {
            await bot.SendAsync(chatId, "Откройте ссылку для привязки Telegram из настроек уведомлений AccountThis.", cancellationToken);
            return;
        }

        var code = parts[1];
        var linked = code.Length == 48 && code.All(char.IsAsciiHexDigit)
            && await RedeemAsync(code, chatId, cancellationToken);
        try
        {
            await bot.SendAsync(chatId, linked
                ? "Telegram подключён. Сюда будут приходить уведомления AccountThis."
                : "Ссылка недействительна или уже использована. Проверьте статус в AccountThis или запросите новую.",
                cancellationToken);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Telegram did not confirm delivery of the link result.");
        }
    }

    private async Task<bool> RedeemAsync(string code, long chatId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var consume = new NpgsqlCommand("""
            DELETE FROM telegram_link_codes c USING users u
            WHERE c.code_hash = @hash AND c.expires_at > clock_timestamp()
              AND c.owner_id = u.id AND u.role = 'Owner' AND u.is_active AND u.is_approved
            RETURNING c.owner_id
            """, connection, transaction);
        consume.Parameters.AddWithValue("hash", SHA256.HashData(Encoding.ASCII.GetBytes(code)));
        if (await consume.ExecuteScalarAsync(cancellationToken) is not Guid ownerId)
            return false;

        await using var replace = new NpgsqlBatch(connection, transaction);
        replace.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM telegram_bindings WHERE owner_id = @owner")
        {
            Parameters = { new NpgsqlParameter<Guid>("owner", ownerId) }
        });
        replace.BatchCommands.Add(new NpgsqlBatchCommand("""
            INSERT INTO telegram_bindings (owner_id, chat_id, linked_after_notification_id)
            VALUES (@owner, @chat, COALESCE((SELECT max(id) FROM notifications), 0))
            """)
        {
            Parameters = { new NpgsqlParameter<Guid>("owner", ownerId), new NpgsqlParameter<long>("chat", chatId) }
        });
        await replace.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }
}
