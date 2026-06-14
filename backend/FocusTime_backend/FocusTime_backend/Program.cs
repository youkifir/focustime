using FocusTime_backend.Data;
using FocusTime_backend.Services;
using FocusTime_backend.UI;
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace FocusTime_backend
{
    internal class Program
    {
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetConsoleWindow();

        private const int SW_HIDE = 0;
        private static readonly string TargetUrl = "http://localhost:5155";

        // Имена для проверки единственного экземпляра приложения.
        // Mutex — узнать, запущен ли процесс уже.
        // EventWaitHandle — сигнал уже запущенному процессу: "открой окно".
        private const string SingleInstanceMutexName = "FocusTime_backend_SingleInstance_Mutex";
        private const string OpenWindowEventName = "FocusTime_backend_OpenWindow_Event";

        [STAThread]
        static void Main(string[] args)
        {
            // 1. Мгновенно тушим консоль на случай сбоев компилятора
            IntPtr handle = GetConsoleWindow();
            if (handle != IntPtr.Zero) ShowWindow(handle, SW_HIDE);

            Console.OutputEncoding = Encoding.UTF8;

            // 3. Проверка единственного экземпляра.
            // createdNew = true  -> это первый и единственный процесс, продолжаем как обычно.
            // createdNew = false -> приложение уже запущено: сигналим ему открыть окно и выходим.
            using var singleInstanceMutex = new Mutex(true, SingleInstanceMutexName, out bool createdNew);

            if (!createdNew)
            {
                LoggerService.Log("Обнаружен уже запущенный экземпляр FocusTime. Сигналим открыть окно и выходим.");

                try
                {
                    using var openWindowEvent = EventWaitHandle.OpenExisting(OpenWindowEventName);
                    openWindowEvent.Set();
                }
                catch (Exception ex)
                {
                    LoggerService.Log($"Не удалось сигналить запущенному экземпляру: {ex.Message}");
                }

                return;
            }

            LoggerService.Log("=== Инициализация FocusTime (Чистая архитектура) ===");

            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                // Инициализация БД
                using (var db = new AppDbContext())
                {
                    db.Database.EnsureCreated();
                }

                // Запуск сервера
                // Находим строчку запуска в Program.cs и меняем её на эту:
                var webServer = new WebServerService(TargetUrl);
                webServer.Start(args);

                var tracker = new WindowTrackerService();
                tracker.Start();

                LoggerService.Log("Все сервисы инициализированы. Передаем управление TrayAppContext.");

                // ПЕРЕДАЕМ ТРЕКЕР СЮДА
                var trayContext = new TrayAppContext(webServer, tracker, TargetUrl);

                // Слушаем сигналы от повторных запусков ("открой окно") в фоновом потоке.
                using var openWindowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, OpenWindowEventName);
                var listenerThread = new Thread(() =>
                {
                    while (true)
                    {
                        openWindowEvent.WaitOne();
                        trayContext.RequestOpenWindow();
                    }
                });
                listenerThread.IsBackground = true;
                listenerThread.Start();

                Application.Run(trayContext);
            }
            catch (Exception ex)
            {
                LoggerService.Log($"Критический сбой ядра: {ex.Message}\n{ex.StackTrace}");
                MessageBox.Show($"Ошибка запуска: {ex.Message}", "FocusTime Critical Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}