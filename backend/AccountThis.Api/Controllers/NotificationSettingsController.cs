using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using AccountThis.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Npgsql;

namespace AccountThis.Api.Controllers;

[ApiController]
[Route("api/notifications/settings")]
[Authorize(Roles = "Owner")]
public class NotificationSettingsController(NpgsqlDataSource dataSource, IConfiguration configuration) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<NotificationSettings>> Get(CancellationToken cancellationToken)
    {
        await using var cmd = dataSource.CreateCommand("""
            SELECT c.return_due_hours, EXISTS (SELECT 1 FROM telegram_bindings WHERE owner_id = @owner)
            FROM companies c WHERE c.id = @company
            """);
        cmd.Parameters.AddWithValue("owner", User.GetUserId());
        cmd.Parameters.AddWithValue("company", User.GetCompanyId());
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
            return NotFound();
        return new NotificationSettings(reader.IsDBNull(0) ? null : reader.GetInt32(0), reader.GetBoolean(1), BotUsername is not null);
    }

    [HttpPut]
    public async Task<IActionResult> Set(ReturnDueSettings request, CancellationToken cancellationToken)
    {
        await using var cmd = dataSource.CreateCommand(
            "UPDATE companies SET return_due_hours = @hours WHERE id = @company");
        cmd.Parameters.AddWithValue("hours", NpgsqlTypes.NpgsqlDbType.Integer, (object?)request.ReturnDueHours ?? DBNull.Value);
        cmd.Parameters.AddWithValue("company", User.GetCompanyId());
        await cmd.ExecuteNonQueryAsync(cancellationToken);
        return NoContent();
    }

    [HttpPost("telegram/link")]
    public async Task<ActionResult<TelegramLink>> Link(CancellationToken cancellationToken)
    {
        var username = BotUsername;
        if (username is null)
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "Telegram-бот не настроен.");

        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
        await using var cmd = dataSource.CreateCommand("""
            INSERT INTO telegram_link_codes (owner_id, code_hash, expires_at)
            VALUES (@owner, @hash, clock_timestamp() + INTERVAL '10 minutes')
            ON CONFLICT (owner_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at
            RETURNING expires_at
            """);
        cmd.Parameters.AddWithValue("owner", User.GetUserId());
        cmd.Parameters.AddWithValue("hash", SHA256.HashData(Encoding.ASCII.GetBytes(code)));
        var expiresAt = (DateTime)(await cmd.ExecuteScalarAsync(cancellationToken))!;
        Response.Headers.CacheControl = "no-store";
        return new TelegramLink($"https://t.me/{username}?start={code}", expiresAt);
    }

    [HttpDelete("telegram")]
    public async Task<IActionResult> Unlink(CancellationToken cancellationToken)
    {
        await using var batch = dataSource.CreateBatch();
        foreach (var table in new[] { "telegram_link_codes", "telegram_bindings" })
        {
            var cmd = new NpgsqlBatchCommand($"DELETE FROM {table} WHERE owner_id = @owner");
            cmd.Parameters.AddWithValue("owner", User.GetUserId());
            batch.BatchCommands.Add(cmd);
        }
        await batch.ExecuteNonQueryAsync(cancellationToken);
        return NoContent();
    }

    private string? BotUsername
    {
        get
        {
            var username = configuration["TELEGRAM_BOT_USERNAME"];
            return !string.IsNullOrWhiteSpace(configuration["TELEGRAM_BOT_TOKEN"])
                && username is { Length: >= 5 and <= 32 }
                && username.All(c => char.IsAsciiLetterOrDigit(c) || c == '_')
                ? username : null;
        }
    }
}

public record NotificationSettings(int? ReturnDueHours, bool TelegramLinked, bool TelegramAvailable);
public record ReturnDueSettings([Range(1, 8760)] [property: JsonRequired] int? ReturnDueHours);
public record TelegramLink(string Url, DateTime ExpiresAt);
