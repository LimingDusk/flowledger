using System;
using System.IO;
using System.Security.Cryptography;
using System.Threading;

namespace FlowLedger {
    // Only these short fields are sent to the isolated settings window.
    internal sealed class UpdateState {
        public string version {get;set;}
        public string status {get;set;}
        public string tone {get;set;}
        public bool autoEnabled {get;set;}
        public bool rollback {get;set;}
        public bool legacy {get;set;}
        public bool busy {get;set;}
    }

    // Both the original launcher and the updatable desktop use the same files,
    // selection rules and writer lock. No account or statement data enters this class.
    internal sealed class UpdateService {
        internal const string Writer = @"Local\FlowLedger_Updates_x64";
        readonly string root, shipped, versions, pause, original, legacy, status, marker;
        readonly Version running;
        string lastMarker;
        Version selected, packaged;

        internal UpdateService(string home,Version current=null,string storage=null) {
            root=storage ?? Locations.Storage(home);
            Directory.CreateDirectory(root);
            shipped=Path.Combine(home,"app");
            versions=Path.Combine(root,"win-x64");
            marker=Path.Combine(versions,"ready-version");
            pause=Path.Combine(root,"paused");
            original=Path.Combine(root,"use-packaged");
            legacy=Path.Combine(root,"github-read.dpapi");
            status=Path.Combine(root,"update-status.txt");
            running=current;
        }

        internal void TrimHistory() { VersionHistory.Clean(versions,running); }
        internal bool Rollback { get { return File.Exists(original); } }
        internal bool Automatic { get { return !Rollback && !File.Exists(pause); } }
        internal Build Select() { return Updates.Select(shipped,versions,Rollback); }
        static void Flag(string path,bool on) {
            if(on) File.WriteAllText(path,"1");
            else if(File.Exists(path)) File.Delete(path);
        }
        internal void SetAuto(bool value) { if(!Rollback) Flag(pause,!value); }
        internal void SetRollback(bool value) { Flag(original,value); }
        internal void Forget() { File.Delete(legacy); }

        static string Read(string file) {
            try { if(File.Exists(file) && new FileInfo(file).Length<=2048)return File.ReadAllText(file).Trim(); }
            catch(IOException) {}
            catch(UnauthorizedAccessException) {}
            return "";
        }

        internal static bool Checking() {
            try {
                Mutex mutex;
                if(!Mutex.TryOpenExisting(Writer,out mutex))return false;
                using(mutex) {
                    try { if(!mutex.WaitOne(0)) return true; }
                    catch(AbandonedMutexException) {}
                    mutex.ReleaseMutex();
                }
            } catch(Exception) { /* The writer still takes the lock before checking. */ }
            return false;
        }

        // Support the timestamped status file written by older launchers.
        // Never pass through raw messages, paths or exception details.
        internal static string Brief(string result) {
            int split=result.IndexOf('　');
            string text=split<0?result:result.Substring(split+1);
            if(text.Length==0)return "尚未检查更新";
            if(text.StartsWith("当前已是最新版本") || text.StartsWith("已是最新版本"))return "已是最新版本";
            if(text.StartsWith("已验证 v") || text.StartsWith("离线更新已验证 v"))return "更新已完成";
            if(text.Contains("校验") || text.Contains("签名"))return "更新包校验失败";
            if(text.Contains("导入") || text.Contains("离线包无效"))return "请检查离线更新包";
            if(text.Contains("权限") || text.Contains("无法访问"))return "请检查文件权限";
            return "检查失败，请重试";
        }

        internal UpdateState Snapshot() {
            var stamp=Read(marker);
            if(lastMarker!=stamp) {
                try {
                    packaged=Updates.Load(shipped).Number;
                    selected=Updates.Select(shipped,versions,false).Number;
                    lastMarker=stamp;
                } catch(Exception) {selected=packaged=null;}
            }
            bool rollback=Rollback;
            Version current=running ?? (rollback?packaged:selected);
            string state=Brief(Read(status)), tone="neutral";
            bool checking=Checking();
            if(rollback) {
                state=packaged!=null && current==packaged?"正在使用初始版本":"重开后切回初始版本";
            } else if(checking) {
                state="正在检查更新…";tone="busy";
            } else if(current!=null && selected!=null && selected>current) {
                state="新版已就绪，重开后生效";tone="ready";
            } else if(state=="已是最新版本" || state=="更新已完成") {
                if(selected==null || (stamp!="" && stamp!=selected.ToString() && state=="更新已完成"))
                    state="请重新检查更新";
                else tone="ok";
            } else if(state!="尚未检查更新")tone="error";
            return new UpdateState {
                version=current==null?"FlowLedger":"FlowLedger  v"+current,
                status=state,tone=tone,autoEnabled=Automatic,rollback=rollback,
                legacy=File.Exists(legacy),busy=checking
            };
        }

        internal string Check(string zipPath=null) {
            try {
                using(var guard=new Mutex(false,Writer)) {
                    try { if(!guard.WaitOne(0))return "正在检查更新…"; }
                    catch(AbandonedMutexException) {}
                    try {
                        if(Rollback)return "已暂停更新";
                        string result;
                        try {
                            var from=Updates.Select(shipped,versions,false);
                            if(zipPath==null) {
                                using(var provider=new Provider())result=provider.Check(from,versions);
                            } else result=Offline.Apply(from,versions,zipPath);
                        } catch(UnauthorizedAccessException) {result="请检查文件权限";}
                          catch(InvalidDataException) {result="更新包校验失败";}
                          catch(CryptographicException) {result="更新包签名无效";}
                          catch(Exception) {result=zipPath==null?"检查失败，请重试":"导入失败";}
                        try {File.WriteAllText(status,DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+"　"+result);}
                        catch(IOException) {}
                        catch(UnauthorizedAccessException) {}
                        return Brief(result);
                    } finally { guard.ReleaseMutex(); }
                }
            } catch(Exception) {return "检查失败，请重试";}
        }
    }
}
