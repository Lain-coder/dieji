using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Dieji;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new Workspace());
    }
}

internal sealed class Workspace : Form
{
    private const string Origin = "https://workspace.dieji.invalid/";
    private const string Page = Origin + "index.html";
    private const string Headers =
        "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" +
        "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
    private static readonly Assembly App = typeof(Workspace).Assembly;
    private readonly WebView2 browser;
    private readonly Label status;
    private bool ready, mayClose, checkingClose;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    public Workspace()
    {
        Text = "迭记";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(34, 35, 38);
        ForeColor = Color.FromArgb(245, 245, 247);
        MinimumSize = new Size(420, 520);
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1400, screen.Width - 48), Math.Min(920, screen.Height - 48));
        status = new Label
        {
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Microsoft YaHei UI", 11),
            Text = "正在打开迭记…"
        };
        browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(status);
        Controls.Add(browser);
        status.BringToFront();
        FormClosing += ClosingWorkspace;
        Shown += Start;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1;
        if (OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041))
            DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
    }

    private async void Start(object? sender, EventArgs args)
    {
        try
        {
            string storage = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Dieji", "Preview", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: storage);
            if (IsDisposed) return;
            await browser.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = browser.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsSwipeNavigationEnabled = false;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, request) => Respond(env, request);
            core.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (e.IsUserInitiated) OpenExternal(e.Uri);
            };
            core.NavigationStarting += (_, e) =>
            {
                if (e.Uri == Page) return;
                e.Cancel = true;
                if (e.IsUserInitiated) OpenExternal(e.Uri);
            };
            core.DownloadStarting += Download;
            core.NavigationCompleted += (_, e) =>
            {
                if (e.IsSuccess && core.Source == Page)
                {
                    ready = true;
                    status.Hide();
                    browser.Focus();
                }
                else if (!ready) status.Text = "无法读取内置应用文件，请检查程序是否完整。";
            };
            core.ProcessFailed += (_, e) =>
            {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                {
                    ready = false;
                    status.Text = "界面进程已停止。请关闭后重新启动迭记。";
                    status.Show();
                    status.BringToFront();
                }
            };
            core.Navigate(Page);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            status.Text = "未检测到 Microsoft Edge WebView2 运行时。\n请从微软官网安装后重新打开迭记。";
        }
        catch (Exception ex)
        {
            if (!IsDisposed) status.Text = "迭记无法启动。请检查系统 WebView2 和本机存储权限。\n" + ex.Message;
        }
    }

    // Serve only exact, embedded asset names. No listener, file:// page or remote fallback.
    private static void Respond(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        string uri = e.Request.Uri;
        if (uri.StartsWith("blob:" + Origin, StringComparison.Ordinal) ||
            uri.StartsWith("data:application/octet-stream;base64,", StringComparison.Ordinal)) return;
        string file = uri.StartsWith(Origin, StringComparison.Ordinal) ? uri[Origin.Length..] : "";
        string? mime = file switch
        {
            "index.html" => "text/html; charset=utf-8",
            "app.js" => "application/javascript; charset=utf-8",
            "app.css" => "text/css; charset=utf-8",
            "192.png" => "image/png",
            "notices.txt" => "text/plain; charset=utf-8",
            _ => null
        };
        if (e.Request.Method == "GET" && mime != null && App.GetManifestResourceStream("Web." + file) is Stream data)
            e.Response = env.CreateWebResourceResponse(data, 200, "OK", "Content-Type: " + mime + "\r\n" + Headers);
        else
            e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", Headers);
    }

    private void OpenExternal(string target)
    {
        if (!Uri.TryCreate(target, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || string.IsNullOrEmpty(uri.Host) || uri.Host == "workspace.dieji.invalid" || uri.UserInfo.Length != 0) return;
        BeginInvoke(() =>
        {
            if (MessageBox.Show(this, $"使用系统浏览器访问 {uri.IdnHost}？", "打开外部链接",
                MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
            catch { MessageBox.Show(this, "系统无法打开此链接。", "迭记"); }
        });
    }

    private void Download(object? sender, CoreWebView2DownloadStartingEventArgs e)
    {
        var op = e.DownloadOperation;
        if (!op.Uri.StartsWith("blob:" + Origin, StringComparison.Ordinal) &&
            !op.Uri.StartsWith("data:application/octet-stream;base64,", StringComparison.Ordinal))
        {
            e.Cancel = true;
            return;
        }
        var deferral = e.GetDeferral();
        e.Handled = true;
        BeginInvoke(() =>
        {
            try
            {
                string name = Path.GetFileName(e.ResultFilePath);
                using var save = new SaveFileDialog
                {
                    Title = "保存迭记文件",
                    FileName = name,
                    Filter = name.EndsWith(".json", StringComparison.OrdinalIgnoreCase)
                        ? "JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*" : "所有文件 (*.*)|*.*",
                    CheckPathExists = true,
                    OverwritePrompt = true,
                    RestoreDirectory = true
                };
                if (save.ShowDialog(this) != DialogResult.OK) { e.Cancel = true; return; }
                e.ResultFilePath = save.FileName;
                op.StateChanged += (_, _) =>
                {
                    if (!IsDisposed && op.State == CoreWebView2DownloadState.Interrupted)
                        BeginInvoke(() => MessageBox.Show(this, "文件未保存。请检查目录权限和磁盘空间。", "迭记"));
                };
            }
            catch
            {
                e.Cancel = true;
                MessageBox.Show(this, "无法保存文件。请更换位置后重试。", "迭记");
            }
            finally { deferral.Complete(); }
        });
    }

    private async void ClosingWorkspace(object? sender, FormClosingEventArgs e)
    {
        if (mayClose || !ready || e.CloseReason is not (CloseReason.UserClosing or CloseReason.TaskManagerClosing)) return;
        e.Cancel = true;
        if (checkingClose) return;
        checkingClose = true;
        try
        {
            var dirty = await browser.CoreWebView2.ExecuteScriptAsync("document.documentElement.hasAttribute('data-draft')");
            if (dirty == "true" && MessageBox.Show(this, "有尚未保存的编辑，确定放弃并退出？", "迭记",
                MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.OK)
                return;
        }
        catch (Exception)
        {
            if (!IsDisposed && MessageBox.Show(this, "未能确认保存状态，仍要退出吗？", "迭记",
                MessageBoxButtons.OKCancel) != DialogResult.OK) return;
        }
        finally { checkingClose = false; }
        mayClose = true;
        if (!IsDisposed) BeginInvoke(Close);
    }
}
