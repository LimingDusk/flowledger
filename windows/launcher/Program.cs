using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace FlowLedger {
    internal static class Program {
        static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
        [STAThread]
        static int Main(string[] args) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                var updates=new UpdateService(Home);
                if(args.Contains("--settings")) { Recovery.Show(updates);return 0; }
                bool original=updates.Rollback;
                var chosen=updates.Select();
                if(args.Contains("--verify"))return 0;
                bool active=updates.Automatic;
                string label=original?"   ·   初始版本":active?"":"   ·   自动更新已关";
                var start=new ProcessStartInfo(chosen.AppPath,"--status \"FlowLedger  v"+chosen.Number+label+"\"") {
                    WorkingDirectory=chosen.Dir, UseShellExecute=false
                };
                start.EnvironmentVariables["FLOWLEDGER_HOME"]=Home;
                start.EnvironmentVariables["FLOWLEDGER_VERSION"]=chosen.Number.ToString();
                start.EnvironmentVariables.Remove("FLOWLEDGER_READ_TOKEN");
                using(var child=Process.Start(start)) {
                    // This launcher is separate from Desk. The desktop never waits for the network.
                    if(active && child!=null) {
                        try {
                            child.WaitForInputIdle(12000);
                            if(!child.HasExited && updates.Automatic) updates.Check();
                        } catch(InvalidOperationException) { }
                          catch(System.ComponentModel.Win32Exception) { }
                    }
                }
                return 0;
            } catch(Exception ex) {
                if(!args.Contains("--verify"))
                    MessageBox.Show("无法验证或打开程序。请重新完整解压，或用 FlowLedger.exe --settings 切回随包版本。\n"+ex.GetType().Name,"FlowLedger");
                return 1;
            }
        }

    }
}
