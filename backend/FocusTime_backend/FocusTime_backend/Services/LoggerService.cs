using System;
using System.IO;

namespace FocusTime_backend.Services
{
    public static class LoggerService
    {
        private static readonly string LogFile = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "FocusTime",
            "debug_log.txt"
        );
        public static void Log(string message)
        {
            try
            {
                string logLine = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}{Environment.NewLine}";
                File.AppendAllText(LogFile, logLine);
            }
            catch { /* Игнорируем сбои самого логгера */ }
        }
    }
}