using System;
using System.IO;
using System.Threading;

namespace FlowLedger {
    // Temporary NSIS helper. It never accepts a user-selected delete target.
    internal static class Maintenance {
        static void Shortcut(string folder,string name,string target,string args,bool remove) {
            string path=Path.Combine(Environment.GetFolderPath(folder=="desktop"
                ? Environment.SpecialFolder.DesktopDirectory : Environment.SpecialFolder.Programs),name+".lnk");
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
            dynamic link=shell.CreateShortcut(path);
            if (File.Exists(path)) {
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint)!=0 ||
                    !string.Equals((string)link.TargetPath,target,StringComparison.OrdinalIgnoreCase) ||
                    !string.Equals((string)link.Arguments,args,StringComparison.Ordinal)) return;
                if (remove) File.Delete(path);
                return;
            }
            if (remove) return;
            link.TargetPath=target;
            link.Arguments=args;
            link.WorkingDirectory=Locations.Install;
            link.Description=name;
            link.IconLocation=target+",0";
            link.Save();
        }

        [STAThread]
        static int Main(string[] args) {
            if (args.Length!=1 || (args[0]!="install" && args[0]!="uninstall")) return 1;
            bool remove=args[0]=="uninstall";
            string tmp=AppDomain.CurrentDomain.BaseDirectory;
            string root=Locations.Install;
            try {
                var files=new InstallFiles(root, File.ReadAllLines(Path.Combine(tmp,"inventory.txt")));
                using (var writer=new Mutex(false,UpdateService.Writer)) {
                    try { if (!writer.WaitOne(0)) return 2; }
                    catch (AbandonedMutexException) { }
                    try {
                        if(remove) files.Uninstall(Locations.Storage(root));
                        else using(var input=File.OpenRead(Path.Combine(tmp,"payload.zip")))
                            files.Install(input,Path.Combine(tmp,"Uninstall.exe"));
                    } finally { writer.ReleaseMutex(); }
                }
            } catch (InvalidDataException) { return 3; }
              catch (IOException) { return 2; }
              catch (Exception) { return 1; }
            try {
                string launcher=Path.Combine(root,"FlowLedger.exe");
                Shortcut("desktop","FlowLedger",launcher,"",remove);
                Shortcut("menu","FlowLedger",launcher,"",remove);
                Shortcut("menu","FlowLedger 更新与恢复",launcher,"--settings",remove);
            } catch(Exception) { return 4; }
            return 0;
        }
    }
}
