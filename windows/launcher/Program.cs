using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Drawing;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

namespace FlowLedger {
    internal static class Program {
        static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
        static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"FlowLedger");
        static readonly string Versions=Path.Combine(Root,"win-x64");
        static readonly string Credentials=Path.Combine(Root,"github-read.dpapi");
        static readonly string Pause=Path.Combine(Root,"paused");
        static readonly string Original=Path.Combine(Root,"use-packaged");
        static readonly string Status=Path.Combine(Root,"update-status.txt");
        static readonly string Shipped=Path.Combine(Home,"app");
        static void Flag(string file,bool value) {
            if(value) File.WriteAllText(file,"1");
            else if(File.Exists(file)) File.Delete(file);
        }
        static string Access() {
            string env=Environment.GetEnvironmentVariable("FLOWLEDGER_READ_TOKEN");
            if(!String.IsNullOrWhiteSpace(env)) return env.Trim();
            if(!File.Exists(Credentials))return "";
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Credentials),null,DataProtectionScope.CurrentUser));
        }
        static bool Configured {
            get { return File.Exists(Credentials) || !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("FLOWLEDGER_READ_TOKEN")); }
        }
        static string Check() {
            string result;
            try {
                using (var guard=new Mutex(false,@"Local\FlowLedger_Updates_x64")) {
                    try { if(!guard.WaitOne(0))return "已有更新检查在进行，请稍后再试。"; }
                    catch (AbandonedMutexException) { }
                    try {
                        string token=Access();
                        if(token.Length==0) return "未配置仓库只读令牌，离线分析不受影响。";
                        var from=Updates.Select(Shipped,Versions,false);
                        using(var source=new Provider(token)) result=source.Check(from,Versions);
                    } finally {guard.ReleaseMutex();}
                }
            } catch(UnauthorizedAccessException) { result="请检查令牌是否可读取 LimingDusk/flowledger 及已发布版本。"; }
              catch(InvalidDataException) { result="内容校验失败，已保留原版本。"; }
              catch(CryptographicException) { result="无法验证更新或读取凭据，请检查密钥和令牌。"; }
              catch(Exception) { result="更新未完成，请检查网络与本地空间。仍可使用现有版本。"; }
            try {File.WriteAllText(Status,DateTime.Now.ToString("yyyy-MM-dd HH:mm")+"　"+result);}catch(IOException){}
            return result;
        }

        [STAThread]
        static int Main(string[] args) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                Directory.CreateDirectory(Root);
                if(args.Contains("--settings")) { Settings();return 0; }
                var chosen=Updates.Select(Shipped,Versions,File.Exists(Original));
                if(args.Contains("--verify"))return 0;
                bool active=Configured && !File.Exists(Pause) && !File.Exists(Original);
                string label=File.Exists(Original)?"使用随包版本":!Configured?"在「更新设置」启用私有仓库自动更新":active?"已启用启动时增量更新":"已暂停自动更新";
                var start=new ProcessStartInfo(chosen.AppPath,"--status \"FlowLedger  v"+chosen.Number+"   ·   "+label+"\"") {
                    WorkingDirectory=chosen.Dir, UseShellExecute=false
                };
                start.EnvironmentVariables["FLOWLEDGER_HOME"]=Home;
                start.EnvironmentVariables.Remove("FLOWLEDGER_READ_TOKEN");
                using (var child=Process.Start(start)) {
                    if(active) Check(); // check only after opening the desktop and never interrupt the active session
                }
                return 0;
            } catch (Exception ex) {
                if(!args.Contains("--verify"))
                    MessageBox.Show("无法验证或打开程序。请重新完整解压，或用 FlowLedger.exe --settings 切回随包版本。\n"+ex.GetType().Name,"FlowLedger");
                return 1;
            }
        }

        static void Settings() {
            using(var form=new Form {Text="FlowLedger · 更新设置",Font=new Font("Microsoft YaHei UI",10),
                ClientSize=new Size(565,411),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,
                StartPosition=FormStartPosition.CenterScreen,BackColor=Color.FromArgb(242,242,247),AutoScaleMode=AutoScaleMode.Dpi}) {
                var info=new Label{Text="私有仓库  ·  LimingDusk/flowledger",Left=24,Top=18,AutoSize=true,Font=new Font("Microsoft YaHei UI",14,FontStyle.Bold)};
                var help=new Label{Text="仅需此仓库的 Contents 只读细粒度令牌。凭据由 Windows 为当前用户加密保存。\n分析不需要联网。更新只访问 GitHub 发布文件，不包含客户流水。",Left=24,Top=61,Width=520,Height=54};
                var caption=new Label{Text=Configured?"已配置。留空保留原凭据，输入新令牌可替换。":"GitHub 只读令牌（未设置）",Left=24,Top=118,AutoSize=true};
                var secret=new TextBox{UseSystemPasswordChar=true,Left=24,Top=143,Width=511,MaxLength=512};
                var enabled=new CheckBox{Text="每次启动时后台检查并下载变更，下次启动应用",Left=24,Top=185,AutoSize=true,Checked=!File.Exists(Pause)};
                var original=new CheckBox{Text="回退到随包版本并暂停更新",Left=24,Top=220,AutoSize=true,Checked=File.Exists(Original)};
                var status=new Label{Text=File.Exists(Status)?File.ReadAllText(Status):"尚未检查。首次使用可选择「保存并检查」。",Left=24,Top=262,Width=515,Height=60};
                var save=new Button{Text="保存并检查",Top=341,Left=390,Height=42,Width=143,FlatStyle=FlatStyle.Flat,
                    ForeColor=Color.White,BackColor=Color.FromArgb(0,113,227)};
                var close=new Button{Text="仅保存",Top=341,Left=260,Height=42,Width=115};
                var forget=new Button{Text="清除本机令牌",Top=341,Left=24,Height=42,Width=148};
                Action sync=()=>{enabled.Enabled=save.Enabled=!original.Checked;};
                original.CheckedChanged+=(s,e)=>sync();sync();
                Func<bool> persist=()=>{
                    try {
                        if(secret.Text.Trim().Length>0) {
                            var data=Encoding.UTF8.GetBytes(secret.Text.Trim());
                            File.WriteAllBytes(Credentials,ProtectedData.Protect(data,null,DataProtectionScope.CurrentUser));
                            Array.Clear(data,0,data.Length);
                            secret.Clear();caption.Text="令牌已保存，留空不更改。";
                        }
                        Flag(Pause,!enabled.Checked);
                        Flag(Original,original.Checked);
                        return true;
                    } catch(Exception) {status.Text="保存失败，请检查当前 Windows 用户的文件访问权限。";return false;}
                };
                forget.Click+=(s,e)=>{
                    try {
                        File.Delete(Credentials);secret.Clear();
                        caption.Text=Configured?"仍有环境变量凭据。":"GitHub 只读令牌（未设置）";
                        status.Text="本机保存的凭据已移除。";
                    } catch(IOException) {status.Text="无法清除保存的令牌。";}
                };
                close.Click+=(s,e)=>{if(persist())form.Close();};
                save.Click+=async (s,e)=>{
                    if(!persist())return;
                    save.Enabled=close.Enabled=forget.Enabled=original.Enabled=false;
                    status.Text="正在检查更新…";
                    string msg=await Task.Run(()=>Check());
                    if(form.IsDisposed)return;
                    status.Text=msg;save.Enabled=close.Enabled=forget.Enabled=original.Enabled=true;
                };
                form.Controls.AddRange(new Control[]{info,help,caption,secret,enabled,original,status,save,close,forget});
                Application.Run(form);
            }
        }
    }
}

