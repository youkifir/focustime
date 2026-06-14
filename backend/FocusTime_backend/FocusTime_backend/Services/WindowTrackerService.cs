using FocusTime_backend.Data;
using FocusTime_backend.Models;
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace FocusTime_backend.Services
{
    public class WindowTrackerService
    {
        private CancellationTokenSource? _cts;

        public void Start()
        {
            _cts = new CancellationTokenSource();
            var token = _cts.Token;

            _ = Task.Run(async () =>
            {
                LoggerService.Log("Фоновый трекер окон запущен.");
                using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));

                string lastProcessName = "";
                string lastWindowTitle = "";
                DateTime sessionStartTime = DateTime.UtcNow;

                // Цикл работает только пока не вызван токен отмены
                while (!token.IsCancellationRequested && await timer.WaitForNextTickAsync(token).ConfigureAwait(false))
                {
                    try
                    {
                        int pid = GetProcessId();
                        if (pid <= 0) continue;

                        using var process = Process.GetProcessById(pid);
                        string currentProcessName = process.ProcessName;
                        string currentWindowTitle = GetWindowTitle();

                        if (currentProcessName != lastProcessName || currentWindowTitle != lastWindowTitle)
                        {
                            if (!string.IsNullOrEmpty(lastProcessName))
                            {
                                TimeSpan sessionDuration = DateTime.UtcNow - sessionStartTime;

                                if (sessionDuration.TotalSeconds >= 1)
                                {
                                    using (var contextForSave = new AppDbContext())
                                    {
                                        FocusSession focusSession = new FocusSession
                                        {
                                            ProcessName = lastProcessName,
                                            WindowTitle = lastWindowTitle,
                                            StartTime = sessionStartTime,
                                            DurationInSeconds = sessionDuration.TotalSeconds
                                        };
                                        contextForSave.Sessions.Add(focusSession);
                                        await contextForSave.SaveChangesAsync(token);
                                    }
                                    LoggerService.Log($"[Сохранено]: {lastProcessName} | {lastWindowTitle} | {sessionDuration.TotalSeconds:F1} сек.");
                                }
                            }
                            lastProcessName = currentProcessName;
                            lastWindowTitle = currentWindowTitle;
                            sessionStartTime = DateTime.UtcNow;
                        }
                    }
                    catch (OperationCanceledException)
                    {
                        // Нормальная ситуация при остановке трекера
                        break;
                    }
                    catch (Exception ex)
                    {
                        LoggerService.Log($"Ошибка трекера окон: {ex.Message}");
                    }
                }
                LoggerService.Log("Поток трекера окон полностью остановлен.");
            });
        }

        public void Stop()
        {
            try
            {
                _cts?.Cancel();
                _cts?.Dispose();
                LoggerService.Log("Запрошена остановка трекера окон.");
            }
            catch (Exception ex)
            {
                LoggerService.Log($"Ошибка при остановке трекера: {ex.Message}");
            }
        }

        #region Win32 API
        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        private string GetWindowTitle()
        {
            IntPtr windowId = GetForegroundWindow();
            int length = GetWindowTextLength(windowId);
            if (length == 0) return string.Empty;

            StringBuilder sb = new StringBuilder(length + 1);
            GetWindowText(windowId, sb, sb.Capacity);
            return sb.ToString();
        }

        private int GetProcessId()
        {
            IntPtr ptrActiveWindow = GetForegroundWindow();
            if (ptrActiveWindow == IntPtr.Zero) return 0;

            uint processId = 0;
            GetWindowThreadProcessId(ptrActiveWindow, out processId);
            return (int)processId;
        }
        #endregion
    }
}