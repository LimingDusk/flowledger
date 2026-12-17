using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using FlowLedger;

internal static class InstallTest {
    internal static void Run(string scratch, string zip, string inventory) {
        var home = Path.Combine(scratch,"Programs","FlowLedger");
        var app = Path.Combine(home,"app");
        var launcher = Path.Combine(home,"FlowLedger.exe");
        var uninstaller = Path.Combine(scratch,"Uninstall.exe");
        var store = Locations.Storage(scratch,home+Path.DirectorySeparatorChar);
        var portable = Locations.Storage(scratch,Path.Combine(scratch,"portable"));
        Updates.Require(store==Path.Combine(portable,"Installed"));
        File.WriteAllText(uninstaller,"test NSIS uninstaller");
        var list = File.ReadAllLines(inventory);
        var manager = new InstallFiles(home,list);
        void Deploy() {
            using var stream = File.OpenRead(zip);
            manager.Install(stream,uninstaller);
        }
        void Reject(Action action) {
            try { action(); }
            catch (IOException) { return; }
            catch (InvalidDataException) { return; }
            throw new Exception("Unexpected success in installer rejection test.");
        }

        Reject(()=>new InstallFiles(home,list.Append(new string('a',64)+" ../external.txt").ToArray()));
        Reject(()=>new InstallFiles(home,list.Append(new string('a',64)+" app/web/a.pdf").ToArray()));
        var wrong=list.ToArray();
        wrong[0]=new string('1',64)+wrong[0].Substring(64);
        Reject(()=>{
            using var input=File.OpenRead(zip);
            new InstallFiles(home,wrong).Install(input,uninstaller);
        });
        Updates.Require(!Directory.Exists(home));
        Deploy();
        var version=Updates.Load(app).Number;
        using (var active = File.Open(launcher,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            Reject(()=>manager.Uninstall(store));
            Reject(Deploy);
        }
        Updates.Require(Updates.Load(app).Number==version);
        Deploy();
        Updates.Require(Updates.Load(app).Number==version && File.Exists(Path.Combine(home,"Uninstall.exe")));

        void CopyVersion(string target) {
            using var archive=ZipFile.OpenRead(zip);
            foreach(var entry in archive.Entries.Where(e=>e.FullName.StartsWith("FlowLedger/app/"))) {
                string path=Path.Combine(target,"win-x64",version.ToString(),entry.FullName.Substring("FlowLedger/app/".Length));
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                entry.ExtractToFile(path);
            }
        }
        CopyVersion(store);
        CopyVersion(portable);
        File.WriteAllText(Path.Combine(store,"paused"), "1");
        File.WriteAllText(Path.Combine(store,"use-packaged"), "1");
        File.WriteAllText(Path.Combine(portable,"paused"), "1");
        File.WriteAllText(Path.Combine(store,"win-x64","ready-version"), version.ToString());
        var customer=Path.Combine(home,"客户原件.pdf");
        var report=Path.Combine(app,"web","流水结果.html");
        var userFile=Path.Combine(home,"README.txt");
        File.WriteAllText(customer,"example");
        File.WriteAllText(report,"report");
        File.WriteAllText(userFile,"notes");
        Reject(Deploy);
        manager.Uninstall(store);
        Updates.Require(!File.Exists(launcher) && !File.Exists(Path.Combine(home,"Uninstall.exe")));
        Updates.Require(!Directory.Exists(store) && File.Exists(Path.Combine(portable,"paused")));
        Updates.Require(Updates.Load(Path.Combine(portable,"win-x64",version.ToString())).Number==version);
        Updates.Require(File.ReadAllText(customer)=="example" && File.ReadAllText(report)=="report" && File.ReadAllText(userFile)=="notes");
        Reject(Deploy);
        Console.WriteLine("PASS: signed install, reinstall, locks, damaged input, ownership checks, isolated caches, uninstall and personal files.");
    }
}
