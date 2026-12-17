using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.RegularExpressions;

namespace FlowLedger {
    // The NSIS installer and its uninstaller carry the same immutable list.
    // Never extract a path supplied by a ZIP or remove the installation tree recursively.
    internal sealed class InstallFiles {
        const string Receipt = ".flowledger-installed";
        const string Uninstaller = "Uninstall.exe";
        readonly string home;
        readonly Dictionary<string,string> files;

        internal InstallFiles(string path, string[] inventory) {
            home = Path.GetFullPath(path);
            files = new Dictionary<string,string>(StringComparer.Ordinal);
            foreach (string line in inventory) {
                var pair = line.Split(' ');
                Updates.Require(pair.Length == 2 && Regex.IsMatch(pair[0], @"\A[a-f0-9]{64}\z"));
                string name = pair[1];
                Updates.Require(Regex.IsMatch(name, @"\A(?:FlowLedger\.exe(?:\.config)?|README\.txt|app/(?:web/)?[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}\.(?:exe|dll|js|html|css|config|txt|json|sig|ico|png|woff2|svg))\z")
                    && !name.Contains(".."));
                files.Add(name, pair[0]);
            }
            foreach (var name in new[]{"FlowLedger.exe","FlowLedger.exe.config","app/Desk.exe","app/web/index.html","app/"+Updates.Index,"app/"+Updates.Signature})
                Updates.Require(files.ContainsKey(name));
        }

        static void Plain(string path) {
            if (!Directory.Exists(path) && !File.Exists(path)) return;
            Updates.Require((File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0);
        }
        static void Guard(string root) {
            Plain(Path.GetDirectoryName(root));
            Plain(root);
            Plain(Path.Combine(root,"app"));
            Plain(Path.Combine(root,"app","web"));
            Plain(Path.Combine(root,Receipt));
            Plain(Path.Combine(root,Uninstaller));
        }
        static string Digest(string path) {
            Plain(path);
            Updates.Require(new FileInfo(path).Length <= 34*1024*1024);
            return Updates.Hash(File.ReadAllBytes(path));
        }
        static void Empty(string path) {
            if (Directory.Exists(path) && !Directory.EnumerateFileSystemEntries(path).Any())
                Directory.Delete(path,false);
        }
        static void Remove(string root, IEnumerable<string> paths) {
            Guard(root);
            foreach (string file in paths) {
                Plain(file);
                File.Delete(file);
            }
            Empty(Path.Combine(root,"app","web"));
            Empty(Path.Combine(root,"app"));
            Empty(root);
        }
        static void Available(IEnumerable<string> paths) {
            foreach (string path in paths)
                using (File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None)) { }
        }

        // Reinstallation only replaces an intact owned build. An existing export
        // or other unrecognized entry blocks replacement but never uninstallation.
        static List<string> Previous(string root, Version next) {
            Guard(root);
            if (!Directory.Exists(root) || !Directory.EnumerateFileSystemEntries(root).Any())
                return new List<string>();
            var receipt = Path.Combine(root,Receipt);
            Updates.Require(File.Exists(receipt) && new FileInfo(receipt).Length < 65536);
            string[] lines = File.ReadAllLines(receipt);
            var previous = new InstallFiles(root,lines.Skip(1).ToArray());
            Updates.Require(lines[0] == Digest(Path.Combine(root,Uninstaller)));
            var expected = new List<string>{Receipt,Uninstaller};
            foreach (var part in previous.files) {
                Updates.Require(Digest(Path.Combine(root,part.Key)) == part.Value);
                expected.Add(part.Key);
            }
            var old = Updates.Load(Path.Combine(root,"app"));
            Updates.Require(old.Number <= next);
            // Subdirectories outside the two known levels are never traversed.
            foreach (string sub in new[]{"","app","app/web"}) {
                foreach (string entry in Directory.EnumerateFileSystemEntries(Path.Combine(root,sub))) {
                    Plain(entry);
                    string name = (sub.Length == 0 ? "" : sub+"/")+Path.GetFileName(entry);
                    Updates.Require(name=="app" || name=="app/web" || expected.Contains(name));
                }
            }
            Available(expected.Select(x=>Path.Combine(root,x)));
            return expected;
        }

        internal void Install(Stream input, string uninstaller) {
            Guard(home);
            var folder = Path.GetDirectoryName(home);
            string stage = Path.Combine(folder,".flowledger-"+Guid.NewGuid().ToString("N"));
            string saved = stage+"-previous";
            var created = new List<string>();
            Directory.CreateDirectory(stage);
            try {
                using (var zip = new ZipArchive(input,ZipArchiveMode.Read,true)) {
                    Updates.Require(zip.Entries.Count==files.Count);
                    foreach (var part in files) {
                        var entry=zip.GetEntry("FlowLedger/"+part.Key);
                        Updates.Require(entry!=null && entry.Length>0 && entry.Length<=34*1024*1024);
                        string path=Path.Combine(stage,part.Key);
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        using (var source=entry.Open())
                        using (var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write)) {
                            created.Add(path);
                            source.CopyTo(output);
                        }
                        Updates.Require(Digest(path)==part.Value);
                    }
                }
                var next = Updates.Load(Path.Combine(stage,"app"));
                string uninstall=Path.Combine(stage,Uninstaller);
                File.Copy(uninstaller,uninstall);
                created.Add(uninstall);
                var receipt=Path.Combine(stage,Receipt);
                created.Add(receipt);
                File.WriteAllLines(receipt,new[]{Digest(uninstall)}.Concat(files.Select(p=>p.Value+" "+p.Key)));
                var previous=Previous(home,next.Number);
                if (Directory.Exists(home)) Directory.Move(home,saved);
                try { Directory.Move(stage,home); }
                catch {
                    if (Directory.Exists(saved) && !Directory.Exists(home)) Directory.Move(saved,home);
                    throw;
                }
                if (Directory.Exists(saved)) Remove(saved,previous.Select(x=>Path.Combine(saved,x)));
            } finally {
                if (Directory.Exists(stage)) Remove(stage,created);
            }
        }

        internal void Uninstall(string data) {
            Guard(home);
            string receipt=Path.Combine(home,Receipt);
            string uninstall=Path.Combine(home,Uninstaller);
            Updates.Require(File.Exists(receipt) && new FileInfo(receipt).Length<65536);
            var lines = File.ReadAllLines(receipt);
            Updates.Require(lines.Length==files.Count+1 && lines[0]==Digest(uninstall));
            var targets=new List<string>();
            foreach (var part in files) {
                Updates.Require(lines.Contains(part.Value+" "+part.Key));
                string path=Path.Combine(home,part.Key);
                if (File.Exists(path) && Digest(path)==part.Value) targets.Add(path);
            }
            // Only release the user-facing entry points after other files are gone.
            targets.Add(receipt);
            targets.Add(uninstall);
            Available(targets);
            VersionHistory.Uninstall(data);
            Remove(home,targets);
        }
    }
}
