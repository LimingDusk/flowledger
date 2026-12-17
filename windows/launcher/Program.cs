using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace FlowLedger {
    internal static class Program {
        static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
        [STAThread]
        static int Main(string[] args) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                var updates = new UpdateService(Home);
                if (args.Contains("--settings")) { Recovery.Show(updates); return 0; }
                var chosen = updates.Select();
                if (args.Contains("--verify")) return 0;
                bool launched;
                try { launched = Start(chosen, updates); }
                catch (System.ComponentModel.Win32Exception) {
                    MessageBox.Show("桌面程序无法启动，请关闭其他窗口后重试，或重新安装。","FlowLedger");
                    launched = false;
                }
                if (launched) return 0;
                // An explicit exit before the first page can be rendered. Never
                // attempt a second start after normal close or a slow launch.
                if (!updates.Rollback && chosen.Number > Updates.Load(Path.Combine(Home,"app")).Number &&
                    MessageBox.Show("新版未能启动。切回初始版本并暂停更新吗？", "FlowLedger",
                        MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes) {
                    updates.SetRollback(true);
                    return Start(updates.Select(), updates) ? 0 : 1;
                }
                return 1;
            } catch (Exception ex) {
                if (!args.Contains("--verify"))
                    MessageBox.Show("无法验证或打开程序。请重新安装或完整解压，或用 FlowLedger.exe --settings 切回初始版本。\n"+ex.GetType().Name,"FlowLedger");
                return 1;
            }
        }

        static bool Start(Build chosen, UpdateService updates) {
            string label = updates.Rollback ? "   ·   初始版本" : updates.Automatic ? "" : "   ·   自动更新已关";
            var start = new ProcessStartInfo(chosen.AppPath, "--status \"FlowLedger  v"+chosen.Number+label+"\"") {
                WorkingDirectory=chosen.Dir, UseShellExecute=false
            };
            start.EnvironmentVariables["FLOWLEDGER_HOME"]=Home;
            start.EnvironmentVariables["FLOWLEDGER_VERSION"]=chosen.Number.ToString();
            start.EnvironmentVariables.Remove("FLOWLEDGER_READ_TOKEN");
            string name = @"Local\FlowLedger_Ready_" + Guid.NewGuid().ToString("N");
            start.EnvironmentVariables["FLOWLEDGER_READY"] = name;
            using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, name))
            using (var child = Process.Start(start)) {
                if (child == null) return false;
                // Only the launcher waits. Network work never blocks the desktop.
                var clock = Stopwatch.StartNew();
                while (!ready.WaitOne(150)) {
                    if (child.HasExited) return child.ExitCode == 0;
                    if (clock.Elapsed.TotalSeconds >= 45) return true;
                }
                if (!child.HasExited && updates.Automatic) updates.Check();
                return true;
            }
        }
    }
}
