using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace FlowLedger.Desktop
{
    internal sealed class Desk : Form
    {
        const string Host = "flowledger.local";
        const string Origin = "https://" + Host + "/";
        const string Index = Origin + "index.html";
        const string BlobOrigin = "blob:" + Origin;
        const string RuntimePage = "https://developer.microsoft.com/microsoft-edge/webview2/";
        static readonly string LogName = Path.GetFullPath("desk-smoke.log");

        readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
        readonly bool testing;
        readonly ToolStripStatusLabel status = new ToolStripStatusLabel {
            Spring = true, TextAlign = ContentAlignment.MiddleLeft, AutoToolTip = false
        };
        readonly Timer watchdog = new Timer { Interval = 90000 };
        bool finishing, ready;
        UpdateService updatesService;
        readonly string home = Environment.GetEnvironmentVariable("FLOWLEDGER_HOME");
        int exitCode;

        [STAThread]
        public static int Main(string[] args)
        {
            bool smoke = Array.IndexOf(args, "--smoke-test") >= 0;
            int k = Array.IndexOf(args, "--status");
            string message = k >= 0 && k + 1 < args.Length ? args[k + 1] : "本地流水复核";
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                string basePath = Environment.GetEnvironmentVariable("FLOWLEDGER_HOME");
                if (!smoke && (string.IsNullOrWhiteSpace(basePath) || !Path.IsPathRooted(basePath) ||
                    basePath.StartsWith(@"\\", StringComparison.Ordinal) ||
                    !File.Exists(Path.Combine(basePath,"FlowLedger.exe"))))
                {
                    MessageBox.Show("请从桌面快捷方式或 FlowLedger.exe 打开。","FlowLedger");
                    return 1;
                }
                // Protect both the active cache entry and the installed baseline
                // while a statement is open. Maintenance does not close the app.
                using (var lease = File.Open(Application.ExecutablePath, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var origin = smoke ? null : File.Open(Path.Combine(basePath,"FlowLedger.exe"), FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var desk = new Desk(smoke, message))
                {
                    Application.Run(desk);
                    return desk.exitCode;
                }
            }
            catch (Exception ex)
            {
                if (smoke) Log(ex.ToString());
                else MessageBox.Show("无法启动桌面应用，请确认已完整解压发行包，并安装 Microsoft Edge WebView2 运行时。\n"
                    + RuntimePage + "\n" + ex.GetType().Name, "流水复核", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        static void Log(string message)
        {
            try { File.AppendAllText(LogName, DateTime.UtcNow.ToString("O") + " " + message + Environment.NewLine); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Console.WriteLine(message);
        }

        Desk(bool smoke, string message)
        {
            testing = smoke;
            exitCode = smoke ? 1 : 0;
            Text = smoke ? "FlowLedger · 模拟账单自检" : "FlowLedger · 贷前流水复核";
            Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.Manual;
            Location = Screen.FromPoint(Cursor.Position).WorkingArea.Location;
            status.Text = message;
            status.ToolTipText = message;
            status.ForeColor = Color.FromArgb(86, 96, 112);
            var strip = new StatusStrip {
                SizingGrip = false, ShowItemToolTips = true, BackColor = Color.FromArgb(245, 246, 250),
                Renderer = new StatusRenderer(), Padding = new Padding(17, 4, 12, 4)
            };
            var options = new ToolStripButton("更新设置") {
                DisplayStyle = ToolStripItemDisplayStyle.Text, ForeColor = Color.FromArgb(0, 102, 210),
                Padding = new Padding(8, 3, 8, 3)
            };
            options.Enabled = false;
            Version running;
            if (!smoke)
            {
                if (!Version.TryParse(Environment.GetEnvironmentVariable("FLOWLEDGER_VERSION"), out running))
                    running = Updates.Load(AppDomain.CurrentDomain.BaseDirectory).Number;
                // Keep the settings UI in the signed desktop payload. Older launchers can
                // receive layout fixes without the user having to replace the portable app.
                var service = updatesService = new UpdateService(home, running);
                UpdatePanel panel = null;
                browser.CoreWebView2InitializationCompleted += (s,e) => options.Enabled = e.IsSuccess;
                options.Click += (s,e) =>
                {
                    if (panel != null && !panel.IsDisposed) { panel.Activate(); return; }
                    try
                    {
                        panel = new UpdatePanel(browser.CoreWebView2.Environment,service);
                        panel.Show(this);
                    }
                    catch (Exception)
                    {
                        panel?.Dispose();
                        MessageBox.Show(this,"请重启软件后再试。","更新设置");
                    }
                };
                var updates = new Timer { Interval = 1800 };
                string lastMessage = message;
                Action refresh = () =>
                {
                    var state = service.Snapshot();
                    string text = state.version + (state.rollback ? "   ·   " + state.status :
                        state.autoEnabled ? "" : "   ·   自动更新已关");
                    if (status.Text == lastMessage && lastMessage != text)
                        status.Text = status.ToolTipText = lastMessage = text;
                    bool ready = state.tone == "ready";
                    string button = ready ? "新版已就绪 · 更新设置" : "更新设置";
                    if (options.Text != button)
                    {
                        options.Text = button;
                        options.ToolTipText = ready ? "请先导出当前结果，下次打开时启用新版。" : "更新设置";
                    }
                };
                updates.Tick += (s, e) => refresh();
                FormClosed += (s, e) => updates.Dispose();
                refresh();
                updates.Start();
            }
            strip.Items.Add(status);
            strip.Items.Add(options);
            Controls.Add(browser);
            Controls.Add(strip);
            Shown += Initialize;
            watchdog.Tick += (s, e) => Fail("桌面界面自检超时。");
            FormClosed += (s, e) => { finishing = true; watchdog.Dispose(); };
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            // WinForms window bounds are device pixels. Size the window after the initial
            // DPI pass, leaving WebView2 and the text at the user's preferred scale.
            var area = Screen.FromControl(this).WorkingArea;
            float scale;
            using (var g = CreateGraphics()) scale = g.DpiX / 96f;
            int width = Math.Min(area.Width, (int)Math.Round(1360 * scale));
            int height = Math.Min(area.Height, (int)Math.Round(940 * scale));
            MinimumSize = new Size(Math.Min(800, width), Math.Min(540, height));
            bool maximize = width == area.Width && height == area.Height;
            if (maximize)
            {
                // Keep a smaller restore rectangle for the title bar's Restore button.
                width = Math.Max(MinimumSize.Width, width * 9 / 10);
                height = Math.Max(MinimumSize.Height, height * 9 / 10);
            }
            Bounds = new Rectangle(area.Left + (area.Width - width) / 2,
                area.Top + (area.Height - height) / 2, width, height);
            if (maximize) WindowState = FormWindowState.Maximized;
        }

        sealed class StatusRenderer : ToolStripProfessionalRenderer
        {
            protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
            {
                e.Graphics.Clear(e.ToolStrip.BackColor);
            }

            protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
            {
                using (var edge = new Pen(Color.FromArgb(226, 229, 236)))
                    e.Graphics.DrawLine(edge, 0, 0, e.ToolStrip.Width, 0);
            }

            protected override void OnRenderButtonBackground(ToolStripItemRenderEventArgs e)
            {
                if (!e.Item.Selected && !e.Item.Pressed) return;
                var blue = e.Item.Pressed ? Color.FromArgb(208, 227, 253) : Color.FromArgb(226, 238, 255);
                using (var fill = new SolidBrush(blue))
                    e.Graphics.FillRectangle(fill, 0, 0, e.Item.Width, e.Item.Height);
            }
        }

        async void Initialize(object sender, EventArgs args)
        {
            try
            {
                if (testing)
                {
                    Log("Starting isolated WebView2 test.");
                    watchdog.Start();
                }
                string assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
                if (!File.Exists(Path.Combine(assets, "index.html")))
                {
                    Fail("缺少 web\\index.html。请重新解压完整发行包。");
                    return;
                }
                string profile = testing
                    ? Path.Combine(Path.GetTempPath(), "FlowLedger-test-" + Guid.NewGuid().ToString("N"))
                    : Path.Combine(Locations.Storage(home), "WebView2");
                var env = await CoreWebView2Environment.CreateAsync(null, profile);
                if (finishing) return;
                var controller = env.CreateCoreWebView2ControllerOptions();
                controller.IsInPrivateModeEnabled = true;
                await browser.EnsureCoreWebView2Async(env, controller);
                if (finishing) return;
                var core = browser.CoreWebView2;
                var settings = core.Settings;
                settings.AreHostObjectsAllowed = false;
                settings.IsWebMessageEnabled = false;
                settings.IsGeneralAutofillEnabled = false;
                settings.IsPasswordAutosaveEnabled = false;
                settings.AreDevToolsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.AreDefaultContextMenusEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;
                settings.IsZoomControlEnabled = true;
                core.SetVirtualHostNameToFolderMapping(Host, assets, CoreWebView2HostResourceAccessKind.Deny);
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
                core.NavigationStarting += (s, e) => e.Cancel = !String.Equals(Index, e.Uri, StringComparison.Ordinal);
                core.FrameNavigationStarting += (s, e) => e.Cancel = true;
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += (s, e) =>
                {
                    string uri = e.Request.Uri;
                    if (uri.StartsWith(Origin, StringComparison.Ordinal) ||
                        uri.StartsWith(BlobOrigin, StringComparison.Ordinal) ||
                        uri.StartsWith("data:", StringComparison.Ordinal)) return;
                    e.Response = env.CreateWebResourceResponse(null, 403, "Blocked", "Content-Length: 0");
                };
                core.DownloadStarting += SaveExport;
                core.NavigationCompleted += async (s, e) =>
                {
                    if (finishing) return;
                    if (!e.IsSuccess)
                    {
                        if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                            Fail("页面加载失败，错误代码 " + e.WebErrorStatus);
                        return;
                    }
                    if (!testing)
                    {
                        if (ready) return;
                        try
                        {
                            var loaded = await core.ExecuteScriptAsync(
                                "!!(document.getElementById('choose')?.onclick && document.getElementById('demo')?.onclick)");
                            if (finishing) return;
                            if (loaded != "true") { Fail("未能加载分析页面，请重新打开或切回初始版本。"); return; }
                        }
                        catch (Exception ex) { Fail("分析页面初始化失败。", ex); return; }
                        ready = true;
                        // Let history maintenance take the writer lock before the new
                        // launcher starts its update check. Older launchers need no signal.
                        await Task.Run(() => updatesService.TrimHistory());
                        string signal = Environment.GetEnvironmentVariable("FLOWLEDGER_READY");
                        if (signal != null && signal.StartsWith(@"Local\FlowLedger_Ready_", StringComparison.Ordinal))
                        {
                            try { using (var ev = System.Threading.EventWaitHandle.OpenExisting(signal)) ev.Set(); }
                            catch (System.Threading.WaitHandleCannotBeOpenedException) { }
                            catch (UnauthorizedAccessException) { }
                        }
                        return;
                    }
                    try { await SmokeTest(core); }
                    catch (Exception ex) { Fail(ex.ToString()); }
                };
                if (testing) Log("Runtime " + env.BrowserVersionString + ". Loading packaged app.");
                core.Navigate(Index);
            }
            catch (WebView2RuntimeNotFoundException ex)
            {
                Fail("需要 Microsoft Edge WebView2 Evergreen 运行时。请从微软官网下载并安装。\n"
                    + RuntimePage + "\n选择 Evergreen Standalone Installer（x64）。", ex);
            }
            catch (Exception ex)
            {
                Fail("界面初始化失败，请检查发行文件并更新 Microsoft Edge WebView2 运行时。\n"
                    + RuntimePage + "\n" + ex.GetType().Name, ex);
            }
        }

        // Only consented exports from the app's own in-memory URLs can write to disk.
        void SaveExport(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            if (finishing || testing || !e.DownloadOperation.Uri.StartsWith(BlobOrigin, StringComparison.Ordinal))
            {
                e.Cancel = true;
                return;
            }
            string ext = Path.GetExtension(e.ResultFilePath).ToLowerInvariant();
            if (ext != ".html" && ext != ".csv") { e.Cancel = true; return; }
            e.Handled = true;
            var deferral = e.GetDeferral();
            // Return from the WebView callback before entering a modal WinForms loop.
            BeginInvoke((Action)(() =>
            {
                try
                {
                    using (var dialog = new SaveFileDialog {
                        FileName = Path.GetFileName(e.ResultFilePath),
                        AddExtension = true, DefaultExt = ext.Substring(1),
                        Filter = ext == ".csv" ? "CSV 表格 (*.csv)|*.csv" : "HTML 汇总报告 (*.html)|*.html",
                        Title = "将流水分析结果保存到本机",
                        OverwritePrompt = true, RestoreDirectory = true
                    })
                    {
                        if (dialog.ShowDialog(this) != DialogResult.OK ||
                            !String.Equals(Path.GetExtension(dialog.FileName), ext, StringComparison.OrdinalIgnoreCase))
                        {
                            e.Cancel = true;
                            return;
                        }
                        e.ResultFilePath = dialog.FileName;
                        e.DownloadOperation.StateChanged += (s, a) =>
                        {
                            var op = (CoreWebView2DownloadOperation)s;
                            if (!finishing && op.State == CoreWebView2DownloadState.Interrupted)
                                status.Text = "导出未完成，请检查目标位置并重试。";
                        };
                    }
                }
                catch (Exception)
                {
                    e.Cancel = true;
                    status.Text = "无法保存文件，请更换目标位置并重试。";
                }
                finally { deferral.Complete(); }
            }));
        }

        async Task CaptureSmokePage(CoreWebView2 core, string name)
        {
            if (!testing || finishing) return;
            // ExecuteScriptAsync does not await page promises. Poll a paint checkpoint
            // after layout, font loading, finite transitions and two animation frames.
            await core.ExecuteScriptAsync(@"window.__flowPainted=false;
                document.fonts.ready.then(() => Promise.allSettled(document.getAnimations()
                    .filter(a=>a.effect && Number.isFinite(a.effect.getComputedTiming().endTime))
                    .map(a=>a.finished)))
                .then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>window.__flowPainted=true)));");
            for (int i = 0; i < 120 && !finishing; ++i)
            {
                await Task.Delay(70);
                if (finishing) return;
                if (await core.ExecuteScriptAsync("window.__flowPainted") != "true") continue;
                using (var output = File.Create(Path.GetFullPath(name)))
                {
                    await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, output);
                    if (output.Length == 0) throw new InvalidDataException("Empty screenshot: " + name);
                }
                Log("Captured " + name);
                return;
            }
            if (!finishing) throw new TimeoutException("Page paint timed out: " + name);
        }

        async Task SmokeTest(CoreWebView2 core)
        {
            const string visible = "const visible=s=>{const el=document.querySelector(s);return !!(el&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')};";
            string ready = await core.ExecuteScriptAsync("(()=>{" + visible +
                "return visible('#start')&&visible('#demo')})()");
            if (ready != "true") throw new InvalidOperationException("Start screen or demo button missing.");
            string fits = await core.ExecuteScriptAsync(@"(()=> {
                if (innerHeight < 350 || innerWidth < 520) return true;
                return ['#choose','#demo','#template','#formatHelp','#banksHelp'].every(s=>{
                    const r = document.querySelector(s).getBoundingClientRect();
                    return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
                });
            })()");
            if (fits != "true") throw new InvalidOperationException("Import actions do not fit the first screen.");
            await CaptureSmokePage(core, "start.png");
            if (finishing) return;
            await core.ExecuteScriptAsync("document.querySelector('#demo').click()");
            Log("Clicked demo button.");
            for (int i = 0; i < 200 && !finishing; i++)
            {
                await Task.Delay(200);
                if (finishing) return;
                string result = await core.ExecuteScriptAsync("(()=>{" + visible +
                    @"if(visible('#error'))return document.querySelector('#error').innerText.slice(0,350);
                    if(!visible('#app')||!visible('#cards')||!visible('#clear'))return false;
                    const cards=document.querySelector('#cards').innerText;
                    if(!cards.replace(/,/g,'').includes('19600.00'))return 'Unexpected demo net amount: '+cards.slice(0,280);
                    return true})()");
                if (result == "true")
                {
                    await CaptureSmokePage(core, "result.png");
                    if (finishing) return;
                    string moved = await core.ExecuteScriptAsync("(()=>{" + visible +
                        @"for(const b of document.querySelectorAll('#views button')) {
                            b.click();
                            if (!visible('#'+b.dataset.viewId) || scrollY !== 0) return false;
                        }
                        return visible('#table') && document.querySelectorAll('#table tbody tr').length===6;
                        })()");
                    if (moved != "true") throw new InvalidOperationException("Navigation or detail table failed.");
                    string cleared = await core.ExecuteScriptAsync("(()=>{" + visible +
                        @"document.querySelector('#clear').click();
                        return visible('#start')&&!visible('#app')&&document.querySelector('#cards').textContent===''})()");
                    if (cleared != "true") throw new InvalidOperationException("Clear did not reset the demo.");
                    Log("PASS: demo rendered 19,600.00; clear returned to the empty start screen.");
                    exitCode = 0;
                    finishing = true;
                    BeginInvoke((Action)Close);
                    return;
                }
                if (result != "false") throw new InvalidOperationException("Demo error: " + result);
            }
            if (!finishing) throw new TimeoutException("Demo did not render in 40 seconds.");
        }

        void Fail(string detail, Exception ex = null)
        {
            if (finishing) return;
            finishing = true;
            exitCode = 1;
            if (testing) Log(detail + (ex == null ? "" : Environment.NewLine + ex));
            BeginInvoke((Action)(() =>
            {
                if (!testing) MessageBox.Show(this, detail, "流水复核", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }));
        }
    }
}
