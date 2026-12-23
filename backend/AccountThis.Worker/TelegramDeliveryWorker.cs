using System.Net;
using System.Text.Json;
using Npgsql;

namespace AccountThis.Worker;

internal sealed class TelegramDeliveryWorker(
    NpgsqlDataSource dataSource, TelegramBot bot, ILogger<TelegramDeliveryWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await DeliverNextAsync(stoppingToken))
                    continue;
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Telegram delivery failed ({ErrorType}). Retrying in 15 seconds.", ex.GetType().Name);
            }
            await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
        }
    }

    internal async Task<bool> DeliverNextAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        // Keep delivery and unlink ordered, and avoid sending the same alert concurrently.
        await using var select = new NpgsqlCommand("""
            WITH owners AS (
                SELECT b.id AS binding_id, b.linked_at, b.linked_after_notification_id,
                       c.id AS company_id, c.return_due_hours
                FROM telegram_bindings b
                JOIN users u ON u.id = b.owner_id
                JOIN companies c ON c.id = u.company_id
                WHERE u.role = 'Owner' AND u.is_active AND u.is_approved
            ), candidates AS (
                SELECT o.binding_id, CASE n.type WHEN 'SessionReuseDetected' THEN 'session' ELSE 'suspicious_sync' END AS kind,
                       n.id AS source_id, n.flags::text AS details,
                       n.occurred_at AS event_time
                FROM owners o
                JOIN notifications n ON n.company_id = o.company_id
                WHERE n.type IN ('SessionReuseDetected', 'SuspiciousSync')
                  AND n.id > o.linked_after_notification_id
                  AND n.occurred_at >= floor(extract(epoch FROM o.linked_at))::bigint
                UNION ALL
                SELECT o.binding_id, 'overdue', h.rental_id::bigint, t.name,
                       h.qr_timestamp + o.return_due_hours::bigint * 3600
                FROM owners o
                JOIN tools t ON t.company_id = o.company_id AND t.is_active
                JOIN tool_current_holders h ON h.tool_id = t.id
                WHERE h.action = 'TAKE' AND o.return_due_hours IS NOT NULL
                  AND h.qr_timestamp <= floor(extract(epoch FROM now()))::bigint - o.return_due_hours::bigint * 3600
            )
            SELECT b.id, b.chat_id, c.kind, c.source_id, c.details
            FROM candidates c
            JOIN telegram_bindings b ON b.id = c.binding_id
            LEFT JOIN telegram_deliveries d
              ON (d.binding_id, d.kind, d.source_id) = (c.binding_id, c.kind, c.source_id)
            WHERE d.binding_id IS NULL OR (NOT d.finished AND d.retry_at <= now())
            ORDER BY c.event_time, c.source_id, b.id
            LIMIT 1
            FOR UPDATE OF b SKIP LOCKED
            """, connection, transaction);

        Guid bindingId;
        long chatId;
        string kind;
        long sourceId;
        string text;
        await using (var reader = await select.ExecuteReaderAsync(cancellationToken))
        {
            if (!await reader.ReadAsync(cancellationToken))
                return false;

            bindingId = reader.GetGuid(0);
            chatId = reader.GetInt64(1);
            kind = reader.GetString(2);
            sourceId = reader.GetInt64(3);
            text = kind switch
            {
                "session" => "AccountThis: возможна кража сессии. Подробности доступны в уведомлениях компании.",
                "suspicious_sync" => SuspiciousSyncText(reader.GetString(4)),
                _ => $"AccountThis: инструмент «{reader.GetString(4)}» не вернули в срок."
            };
        }

        // Check for a delivery that committed while the candidate query acquired its row lock.
        await using var check = new NpgsqlCommand("""
            SELECT 1 FROM telegram_deliveries
            WHERE binding_id = @binding AND kind = @kind AND source_id = @source
              AND (finished OR retry_at > clock_timestamp())
            """, connection, transaction);
        check.Parameters.AddWithValue("binding", bindingId);
        check.Parameters.AddWithValue("kind", kind);
        check.Parameters.AddWithValue("source", sourceId);
        if (await check.ExecuteScalarAsync(cancellationToken) is not null)
            return true;

        HttpStatusCode? status = null;
        try
        {
            status = await bot.SendAsync(chatId, text, cancellationToken);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Telegram request failed ({ErrorType}).", ex.GetType().Name);
        }

        var finished = status is HttpStatusCode.OK or HttpStatusCode.BadRequest or HttpStatusCode.Forbidden;
        if (status is not null and not HttpStatusCode.OK)
            logger.LogWarning("Telegram rejected a {Kind} notification with HTTP {Status}.", kind, (int)status);

        await using var save = new NpgsqlCommand("""
            INSERT INTO telegram_deliveries (binding_id, kind, source_id, retry_at, finished)
            VALUES (@binding, @kind, @source, clock_timestamp() + INTERVAL '1 minute', @finished)
            ON CONFLICT (binding_id, kind, source_id) DO UPDATE
            SET retry_at = EXCLUDED.retry_at, finished = EXCLUDED.finished
            """, connection, transaction);
        save.Parameters.AddWithValue("binding", bindingId);
        save.Parameters.AddWithValue("kind", kind);
        save.Parameters.AddWithValue("source", sourceId);
        save.Parameters.AddWithValue("finished", finished);
        await save.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private static string SuspiciousSyncText(string flagsJson)
    {
        var flags = JsonSerializer.Deserialize<Dictionary<string, int>>(flagsJson)!;
        var details = string.Join(", ", flags.Select(flag => $"{flag.Key} — {flag.Value}"));
        return $"AccountThis: при синхронизации обнаружены подозрительные записи журнала.\nФлаги: {details}.\nПодробности доступны в уведомлениях компании.";
    }
}
