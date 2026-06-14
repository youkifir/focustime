using FocusTime_backend.Services;
using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;

namespace FocusTime_backend.UI
{
    public class TrayAppContext : ApplicationContext
    {
        private readonly NotifyIcon _trayIcon;
        private readonly WebServerService _webServer;
        private readonly WindowTrackerService _tracker;
        private readonly string _targetUrl;

        public TrayAppContext(WebServerService webServer, WindowTrackerService tracker, string targetUrl)
        {
            _webServer = webServer;
            _tracker = tracker;
            _targetUrl = targetUrl;

            var contextMenu = new ContextMenuStrip();
            contextMenu.Items.Add(new ToolStripMenuItem("Открыть FocusTime", null, (s, e) => OpenBrowser()));
            contextMenu.Items.Add(new ToolStripSeparator());
            contextMenu.Items.Add(new ToolStripMenuItem("Выход", null, (s, e) => ExitApplication()));

            _trayIcon = new NotifyIcon
            {
                Icon = new Icon(System.Reflection.Assembly.GetExecutingAssembly()
                    .GetManifestResourceStream("FocusTime_backend.Resources.app.ico")!),
                Text = "FocusTime",
                ContextMenuStrip = contextMenu,
                Visible = true
            };

            _trayIcon.DoubleClick += (s, e) => OpenBrowser();
            OpenBrowser();
        }

        public void RequestOpenWindow()
        {
            // Вызываем OpenBrowser из UI-потока, т.к. метод вызывается из фонового потока
            _trayIcon.ContextMenuStrip?.Invoke((Action)OpenBrowser);
        }

        private void OpenBrowser()
        {
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = _targetUrl,
                    UseShellExecute = true
                });
            }
            catch (Exception ex)
            {
                LoggerService.Log($"Не удалось запустить браузер: {ex.Message}");
            }
        }

        private void ExitApplication()
        {
            LoggerService.Log("Приложение завершает работу по запросу пользователя через Трей.");

            _trayIcon.Visible = false;
            _trayIcon.Dispose();

            var stopThread = new Thread(() =>
            {
                try { _tracker.Stop(); } catch { }
                try { _webServer.Stop(); } catch { }
            });
            stopThread.IsBackground = true;
            stopThread.Start();
            stopThread.Join(TimeSpan.FromSeconds(2));

            LoggerService.Log("Принудительное завершение процесса через Environment.Exit.");
            Environment.Exit(0);
        }
    }
}