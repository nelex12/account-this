using System.Net;
using AccountThis.Shared.Configuration;
using Npgsql;

namespace AccountThis.Worker;

public static class WorkerServices
{
    public static IServiceCollection AddAccountThisWorker(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = DatabaseConfiguration.BuildConnectionString(configuration);
        services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));

        services.AddHostedService<AuditConsumer>();
        services.AddHostedService<NotificationsConsumer>();
        var telegramToken = configuration["TELEGRAM_BOT_TOKEN"];
        if (!string.IsNullOrWhiteSpace(telegramToken))
        {
            var telegramProxy = configuration["TELEGRAM_HTTPS_PROXY"];
            services.AddSingleton(_ => new TelegramBot(new HttpClient(new HttpClientHandler
            {
                Proxy = string.IsNullOrWhiteSpace(telegramProxy) ? null : new WebProxy(telegramProxy),
            })
            {
                BaseAddress = new Uri($"https://api.telegram.org/bot{telegramToken}/"),
                Timeout = TimeSpan.FromSeconds(35),
            }));
            services.AddHostedService<TelegramLinkWorker>();
            services.AddHostedService<TelegramDeliveryWorker>();
        }
        return services;
    }
}
