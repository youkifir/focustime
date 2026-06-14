using FocusTime_backend.Data;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System;
using System.Threading.Tasks;

namespace FocusTime_backend.Services
{
    public class WebServerService
    {
        private WebApplication? _webApp;
        private readonly string _targetUrl;

        public WebServerService(string targetUrl)
        {
            _targetUrl = targetUrl;
        }

        public void Start(string[] args)
        {
            try
            {
                var builder = WebApplication.CreateBuilder(args);

                // Фоновому приложению консольный/EventLog логгер ASP.NET Core не нужен —
                // это лишние циклы CPU на форматирование сообщений и небольшой оверхед памяти.
                // Свой LoggerService пишет в файл напрямую и не зависит от этого.
                builder.Logging.ClearProviders();
                builder.Logging.SetMinimumLevel(LogLevel.Warning);

                builder.Services.AddCors(options =>
                {
                    options.AddPolicy("AllowFrontendApp", policy =>
                    {
                        policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader();
                    });
                });

                _webApp = builder.Build();
                _webApp.UseCors("AllowFrontendApp");

                _webApp.UseDefaultFiles();
                _webApp.UseStaticFiles();

                // Эндпоинты API
                _webApp.MapGet("/api/stats", async () =>
                {
                    try
                    {
                        using var db = new AppDbContext();
                        var stats = await db.Sessions.ToListAsync();
                        LoggerService.Log($"API: Отдано {stats.Count} записей.");
                        return Results.Ok(stats);
                    }
                    catch (Exception ex)
                    {
                        LoggerService.Log($"API ERROR: {ex.Message}");
                        return Results.Problem(ex.Message);
                    }
                });

                _webApp.MapFallbackToFile("index.html");
                _webApp.Urls.Add(_targetUrl);

                Task.Run(async () =>
                {
                    try
                    {
                        LoggerService.Log($"Сервер Kestrel запускается на {_targetUrl}");
                        await _webApp.RunAsync();
                    }
                    catch (Exception ex)
                    {
                        LoggerService.Log($"Критическая ошибка сервера Kestrel: {ex.Message}");
                    }
                });
            }
            catch (Exception ex)
            {
                LoggerService.Log($"Ошибка конфигурации веб-сервера: {ex.Message}");
            }
        }

        public void Stop()
        {
            try
            {
                if (_webApp != null)
                {
                    var stopTask = _webApp.StopAsync(TimeSpan.FromSeconds(1));
                    stopTask.Wait(TimeSpan.FromSeconds(1.5));
                }
                LoggerService.Log("Сервер Kestrel успешно остановлен.");
            }
            catch (Exception ex)
            {
                LoggerService.Log($"Ошибка при остановке сервера: {ex.Message}");
            }
        }
    }
}