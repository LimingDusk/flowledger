using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Drawing;
using System.Security.Cryptography;
using System.Windows.Forms;

namespace FlowLedger {
    internal static class Program {
        static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
        static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"FlowLedger");
        static readonly string Versions=Path.Combine(Root,"win-x64");
        static readonly string LegacyFile=Path.Combine(Root,"github-read.dpapi");
        static readonly string Pause=Path.Combine(Root,"paused");
        static readonly string Original=Path.Combine(Root,"use-packaged");
        static readonly string Status=Path.Combine(Root,"update-status.txt");
        static readonly string Shipped=Path.Combine(Home,"app");
        static readonly Color Blue=Color.FromArgb(0,102,210);
        static readonly Color Ink=Color.FromArgb(28,30,35);
        static readonly Color Gray=Color.FromArgb(86,96,112);

        static void Flag(string file,bool value) {
            if(value) File.WriteAllText(file,"1");
            else if(File.Exists(file)) File.Delete(file);
        }

        // The network and ZIP paths share a single writer and the same verified baseline.
        static string Check(string zipPath=null) {
            try {
                using(var guard=new Mutex(false,@"Local\FlowLedger_Updates_x64")) {
                    try { if(!guard.WaitOne(0))return "已有更新检查在进行，请稍后再试。"; }
                    catch(AbandonedMutexException) { }
                    try {
                        string result;
                        try {
                            var from=Updates.Select(Shipped,Versions,false);
                            if(zipPath==null) {
                                using(var source=new Provider()) result=source.Check(from,Versions);
                            } else result=Offline.Apply(from,Versions,zipPath);
                        } catch(UnauthorizedAccessException) { result="无法访问更新文件，请检查读取及写入权限。"; }
                          catch(InvalidDataException) { result="更新包格式或内容校验失败，已保留现有版本。"; }
                          catch(CryptographicException) { result="无法验证更新签名，已保留现有版本。"; }
                          catch(Exception) {
                              result=zipPath==null
                                ?"暂时无法更新。可继续离线使用，或选择离线 ZIP 更新。"
                                :"导入失败，请检查完整发行包及本地空间。现有版本仍可使用。";
                          }
                        string message=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+"　"+result;
                        try { File.WriteAllText(Status,message); }
                        catch(IOException) { }
                        catch(UnauthorizedAccessException) { }
                        return message;
                    } finally {guard.ReleaseMutex();}
                }
            } catch(Exception) {return "未能启动更新检查，请稍后重试。离线使用不受影响。";}
        }

        [STAThread]
        static int Main(string[] args) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                Directory.CreateDirectory(Root);
                if(args.Contains("--settings")) { Settings();return 0; }
                bool original=File.Exists(Original);
                var chosen=Updates.Select(Shipped,Versions,original);
                if(args.Contains("--verify"))return 0;
                bool active=!original && !File.Exists(Pause);
                string label=original?"使用随包版本":active?"已启用启动时自动更新":"已暂停自动更新";
                var start=new ProcessStartInfo(chosen.AppPath,"--status \"FlowLedger  v"+chosen.Number+"   ·   "+label+"\"") {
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
                            if(!child.HasExited && !File.Exists(Pause) && !File.Exists(Original)) Check();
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

        static string CurrentVersion() {
            // Desk passes on the running version even when a newer version has been staged.
            Version running;
            if(Version.TryParse(Environment.GetEnvironmentVariable("FLOWLEDGER_VERSION"),out running))
                return "当前版本  v"+running;
            try {return "启动版本  v"+Updates.Select(Shipped,Versions,File.Exists(Original)).Number;}
            catch(Exception) {return "版本待检查";}
        }
        static string LastResult() {
            try {if(File.Exists(Status))return File.ReadAllText(Status);}
            catch(IOException) { }
            catch(UnauthorizedAccessException) { }
            return "暂无记录。可立即检查或选择本机的完整发行包。";
        }
        static Label TextAt(string text,int x,int y,int w,int h,Color color) {
            return new Label {Text=text,Bounds=new Rectangle(x,y,w,h),ForeColor=color,UseMnemonic=false,
                TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true};
        }
        static Button ActionButton(string caption,int x,int y,int w,bool primary=false) {
            var button=new Button {Text=caption,Bounds=new Rectangle(x,y,w,40),FlatStyle=FlatStyle.Flat,
                ForeColor=primary?Color.White:Blue,BackColor=primary?Blue:Color.White,Cursor=Cursors.Hand};
            button.FlatAppearance.BorderSize=0;
            button.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(0,84,184):Color.FromArgb(230,240,255);
            return button;
        }
        static void Settings() {
            using(var regular=new Font("Microsoft YaHei UI",10))
            using(var titleFont=new Font("Microsoft YaHei UI",16,FontStyle.Bold))
            using(var form=new Form {Text="FlowLedger · 更新设置",Font=regular,ForeColor=Ink,
                ClientSize=new Size(576,470),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,
                StartPosition=FormStartPosition.CenterScreen,BackColor=Color.FromArgb(242,242,247),
                AutoScaleDimensions=new SizeF(96,96),AutoScaleMode=AutoScaleMode.Dpi})
            using(var timer=new System.Windows.Forms.Timer {Interval=1800}) {
                var title=TextAt("软件更新",24,14,220,42,Ink);
                title.Font=titleFont;
                var version=TextAt(CurrentVersion(),246,18,306,32,Gray);
                version.TextAlign=ContentAlignment.MiddleRight;
                var card=new Panel {Bounds=new Rectangle(24,68,528,150),BackColor=Color.White};
                var enabled=new CheckBox {Text="每次启动时自动检查并下载更新",Left=16,Top=14,
                    AutoSize=true,Checked=!File.Exists(Pause)};
                var detail=TextAt("只下载变更文件，下次启动时应用。离线可正常分析。",36,41,481,24,Gray);
                var rule=new Panel {Left=16,Top=75,Width=496,Height=1,BackColor=Color.FromArgb(229,229,234)};
                var original=new CheckBox {Text="回退到随包版本并暂停更新",Left=16,Top=86,
                    AutoSize=true,Checked=File.Exists(Original)};
                var note=TextAt("保存后重启生效。取消回退可恢复使用已验证的新版。",36,113,481,24,Gray);
                card.Controls.AddRange(new Control[]{enabled,detail,original,note,rule});
                var caption=TextAt("最近一次更新检查",24,226,520,26,Gray);
                var status=TextAt(LastResult(),24,255,528,58,Ink);
                status.BackColor=Color.White;
                status.Padding=new Padding(12,3,12,3);
                var check=ActionButton("立即检查",24,325,148);
                var offline=ActionButton("选择离线 ZIP 更新",184,325,205);
                var save=ActionButton("保存设置",401,325,151,true);
                var help=TextAt("在线检查访问 GitHub，不上传流水。更新启动器请完整更换便携包。",24,373,528,32,Gray);
                var forget=ActionButton("清除旧版凭据",24,414,152);
                forget.Visible=File.Exists(LegacyFile);
                forget.ForeColor=Color.FromArgb(195,42,35);
                var feedback=TextAt("",188,416,364,36,Gray);
                bool busy=false;
                Action sync=()=>{
                    enabled.Enabled=!busy&&!original.Checked;
                    check.Enabled=offline.Enabled=!busy&&!original.Checked;
                    original.Enabled=save.Enabled=forget.Enabled=!busy;
                };
                original.CheckedChanged+=(s,e)=>sync();
                sync();
                Func<bool> persist=()=>{
                    try {
                        Flag(Pause,!enabled.Checked);
                        Flag(Original,original.Checked);
                        return true;
                    } catch(Exception) {feedback.Text="保存失败，请检查当前用户的写入权限。";return false;}
                };
                forget.Click+=(s,e)=>{
                    if(MessageBox.Show(form,"移除当前用户在旧版中保存的本机凭据？此操作不会撤销远程授权。",
                        "清除旧版凭据",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                    try {
                        File.Delete(LegacyFile);
                        forget.Visible=false;
                        feedback.Text="已移除本机旧版凭据。";
                    } catch(Exception) {feedback.Text="无法移除，请检查文件权限。";}
                };
                save.Click+=(s,e)=>{if(persist())form.Close();};
                string last=LastResult();
                status.Text=last;
                timer.Tick+=(s,e)=>{
                    if(busy)return;
                    var value=LastResult();
                    if(value!=last)status.Text=last=value;
                };
                Func<string,Task> run=async zip=>{
                    if(busy||!persist())return;
                    busy=true;
                    sync();
                    feedback.Text="设置已保存。";
                    status.Text=zip==null?"正在检查并下载变更…":"正在校验并导入离线包…";
                    string msg=await Task.Run(()=>Check(zip));
                    if(form.IsDisposed)return;
                    status.Text=msg;
                    busy=false;
                    sync();
                };
                check.Click+=async (s,e)=>await run(null);
                offline.Click+=async (s,e)=>{
                    using(var dialog=new OpenFileDialog {Title="选择 FlowLedger Windows x64 完整发行包",
                        Filter="FlowLedger 发行包 (*.zip)|*.zip",CheckFileExists=true,RestoreDirectory=true})
                        if(dialog.ShowDialog(form)==DialogResult.OK)await run(dialog.FileName);
                };
                form.FormClosing+=(s,e)=>{
                    if(busy&&e.CloseReason==CloseReason.UserClosing) {
                        e.Cancel=true;
                        feedback.Text="请等待本次检查完成。";
                    }
                };
                form.Controls.AddRange(new Control[]{title,version,card,caption,status,check,offline,save,help,forget,feedback});
                form.AcceptButton=save;
                timer.Start();
                Application.Run(form);
            }
        }
    }
}
