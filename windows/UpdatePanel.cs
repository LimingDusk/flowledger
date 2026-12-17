using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace FlowLedger.Desktop {
    // This view has its own restricted origin and never displays a bank file.
    // The statement WebView continues to have messaging disabled.
    internal sealed class UpdatePanel : Form {
        const string Host="updates.flowledger.local";
        const string Page="https://"+Host+"/settings.html";
        readonly WebView2 view=new WebView2 { Dock=DockStyle.Fill };
        readonly UpdateService service;
        readonly CoreWebView2Environment environment;
        readonly Timer timer=new Timer { Interval=1500 };
        readonly JavaScriptSerializer serializer=new JavaScriptSerializer();
        bool ready,working,closing;
        string sent,activity;
        int clientWidth;

        internal UpdatePanel(CoreWebView2Environment env,UpdateService updates) {
            service=updates;
            environment=env;
            Text="FlowLedger · 软件更新";
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.FixedDialog;
            MinimizeBox=MaximizeBox=ShowInTaskbar=false;
            StartPosition=FormStartPosition.Manual;
            BackColor=view.DefaultBackgroundColor=Color.FromArgb(242,242,247);
            Controls.Add(view);
            timer.Tick+=(s,e)=>{
                if(working || closing)return;
                try {Publish();}
                catch(Exception) {timer.Stop();Unavailable();}
            };
            Shown+=Open;
            FormClosed+=(s,e)=>{closing=true;timer.Dispose();};
        }

        protected override void OnLoad(EventArgs e) {
            base.OnLoad(e);
            using(var g=CreateGraphics()) {
                float scale=g.DpiX/96f;
                clientWidth=(int)Math.Round(436*scale);
                Fit((int)Math.Ceiling(222*scale),true);
            }
        }

        // Use rendered height in device pixels. A short screen can still scroll inside
        // the advanced section. Never position text or buttons in physical pixels.
        void Fit(int height,bool initial=false) {
            Rectangle owner=Owner==null?Screen.FromControl(this).WorkingArea:Owner.Bounds;
            var area=Screen.FromRectangle(owner).WorkingArea;
            var frame=SizeFromClientSize(Size.Empty);
            int width=Math.Min(area.Width,clientWidth+frame.Width);
            height=Math.Min(area.Height,height+frame.Height);
            int x=initial?owner.Left+(owner.Width-width)/2:Left;
            int y=initial?owner.Top+(owner.Height-height)/2:Top;
            Bounds=new Rectangle(Math.Max(area.Left,Math.Min(area.Right-width,x)),
                Math.Max(area.Top,Math.Min(area.Bottom-height,y)),width,height);
        }

        async void Open(object sender,EventArgs e) {
            try {
                var options=environment.CreateCoreWebView2ControllerOptions();
                options.IsInPrivateModeEnabled=true;
                await view.EnsureCoreWebView2Async(environment,options);
                if(closing)return;
                var core=view.CoreWebView2;
                var settings=core.Settings;
                settings.AreHostObjectsAllowed=false;
                settings.IsWebMessageEnabled=true;
                settings.AreDevToolsEnabled=false;
                settings.AreDefaultContextMenusEnabled=false;
                settings.AreBrowserAcceleratorKeysEnabled=false;
                settings.IsZoomControlEnabled=false;
                settings.IsStatusBarEnabled=false;
                core.SetVirtualHostNameToFolderMapping(Host,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"web"),
                    CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting+=(s,a)=>a.Cancel=a.Uri!=Page;
                core.FrameNavigationStarting+=(s,a)=>a.Cancel=true;
                core.NewWindowRequested+=(s,a)=>a.Handled=true;
                core.DownloadStarting+=(s,a)=>a.Cancel=true;
                core.PermissionRequested+=(s,a)=>a.State=CoreWebView2PermissionState.Deny;
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested+=(s,a)=>{
                    if(a.Request.Uri!=Page)
                        a.Response=environment.CreateWebResourceResponse(null,403,"Blocked","Content-Length: 0");
                };
                core.NavigationCompleted+=(s,a)=>{
                    if(!a.IsSuccess && !closing)BeginInvoke((Action)Unavailable);
                };
                core.WebMessageReceived+=(s,a)=>{
                    if(closing || a.Source!=Page)return;
                    string message;
                    try {message=a.TryGetWebMessageAsString();}
                    catch(ArgumentException) {return;}
                    // Leave the WebView callback before entering a file picker or confirmation.
                    BeginInvoke((Action)(()=>Dispatch(message)));
                };
                core.Navigate(Page);
            } catch(Exception) {if(!closing)Unavailable();}
        }

        void Unavailable() {
            if(closing)return;
            MessageBox.Show(this,"更新设置暂时无法打开。请重启软件后再试。","软件更新");
            Close();
        }

        void Publish() {
            if(!ready || closing)return;
            var state=service.Snapshot();
            if(working) {
                state.busy=true;
                state.status=activity;
                state.tone="busy";
            }
            string json=serializer.Serialize(state);
            if(sent!=json) {
                view.CoreWebView2.PostWebMessageAsJson(json);
                sent=json;
            }
        }

        bool Confirm(string question) {
            return MessageBox.Show(this,question,"软件更新",MessageBoxButtons.YesNo,
                MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
        }

        async void Dispatch(string message) {
            if(closing || string.IsNullOrEmpty(message))return;
            try {
                int height;
                if(message.StartsWith("height=",StringComparison.Ordinal) &&
                   int.TryParse(message.Substring(7),out height) && height>=100 && height<=5000) {
                    Fit(height);
                    return;
                }
                switch(message) {
                    case "ready":
                        ready=true;sent=null;timer.Start();break;
                    case "close": Close();return;
                    case "pause": case "enable":
                        service.SetAuto(message=="enable");break;
                    case "rollback":
                        if(working || UpdateService.Checking())break;
                        bool previous=service.Rollback;
                        if(Confirm(previous?"下次打开时恢复新版？":"下次打开时切回初始版本并暂停更新？"))
                            service.SetRollback(!previous);
                        break;
                    case "forget":
                        if(Confirm("清除本机保存的旧版凭据？"))service.Forget();
                        break;
                    case "offline": case "check":
                        if(working || service.Rollback || UpdateService.Checking())break;
                        string file=null;
                        if(message=="offline") {
                            using(var picker=new OpenFileDialog {
                                Title="选择 FlowLedger 更新包", Filter="更新包 (*.zip)|*.zip",
                                CheckFileExists=true,RestoreDirectory=true
                            }) {
                                if(picker.ShowDialog(this)!=DialogResult.OK)return;
                                file=picker.FileName;
                            }
                        }
                        activity=file==null?"正在检查更新…":"正在验证更新包…";
                        working=true;
                        try {
                            Publish();
                            await Task.Run(()=>service.Check(file));
                        }
                        finally {working=false;}
                        break;
                    default:return;
                }
                Publish();
            } catch(Exception) {
                if(!closing)MessageBox.Show(this,"操作未完成，请重试。","软件更新");
            }
        }
    }
}
