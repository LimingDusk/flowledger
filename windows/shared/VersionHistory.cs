using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;

namespace FlowLedger {
    // Best-effort maintenance of the version store only. A failed check always
    // leaves the candidate alone and never prevents the desktop from opening.
    internal static class VersionHistory {
        internal static void Clean(string versions, Version running) {
            if (running == null || running.Build < 0 || running.Revision >= 0 ||
                String.IsNullOrWhiteSpace(versions) || !Path.IsPathRooted(versions)) return;
            try {
                using (var guard = new Mutex(false, UpdateService.Writer)) {
                    try { if (!guard.WaitOne(0)) return; }
                    catch (AbandonedMutexException) { }
                    try { Prune(new DirectoryInfo(versions), running, false); }
                    finally { guard.ReleaseMutex(); }
                }
            } catch (Exception) { /* Maintenance must not interrupt startup. */ }
        }

        static bool Plain(DirectoryInfo dir) {
            dir.Refresh();
            return dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint) == 0;
        }

        // Only called from an explicit uninstall under the writer lock.
        internal static void Uninstall(string installedData) {
            var root = new DirectoryInfo(installedData);
            if (root.Name != "Installed" || !Plain(root)) return;
            var store = new DirectoryInfo(Path.Combine(root.FullName,"win-x64"));
            try {
                if (!Plain(root.Parent)) return;
                Prune(store, null, true);
                // Only remove known markers in the installed profile. In particular
                // leave WebView2 data, unknown entries and portable settings alone.
                foreach (var flag in new[]{"paused","use-packaged"})
                    DeleteMarker(root,flag,value => value=="1");
                if (Plain(store)) {
                    DeleteMarker(store,"ready-version",value => Version.TryParse(value,out _));
                    if (!store.EnumerateFileSystemInfos().Any()) store.Delete(false);
                }
                if (!root.EnumerateFileSystemInfos().Any()) root.Delete(false);
            } catch (Exception) { /* Unknown or in-use profile entries stay in place. */ }
        }

        static void DeleteMarker(DirectoryInfo dir, string name, Func<string,bool> known) {
            var file = new FileInfo(Path.Combine(dir.FullName,name));
            if (file.Exists && (file.Attributes & FileAttributes.ReparsePoint)==0 &&
                file.Length<=64 && known(File.ReadAllText(file.FullName))) file.Delete();
        }

        static void Prune(DirectoryInfo store, Version running, bool uninstall) {
            if (!Plain(store) || store.Parent == null ||
                store.Name.Equals("app", StringComparison.OrdinalIgnoreCase)) return;
            // Don't cross an ancestor junction when resolving a Windows installation.
            if (Path.DirectorySeparatorChar == '\\')
                for (var parent = store.Parent; parent != null; parent = parent.Parent)
                    if (!Plain(parent)) return;

            var older = new SortedDictionary<Version, DirectoryInfo>();
            foreach (var dir in store.EnumerateDirectories()) {
                Version version;
                if (Version.TryParse(dir.Name, out version) && version.Build >= 0 &&
                    version.Revision < 0 && version.ToString() == dir.Name && (uninstall || version < running))
                    older.Add(version, dir);
            }
            bool retained = false;
            foreach (var pair in older.Reverse()) {
                try {
                    if (!Plain(store)) return;
                    Inspect(pair.Value, pair.Key);
                    if (!uninstall && !retained) { retained = true; continue; }
                    Retire(store, pair.Value, pair.Key);
                } catch (Exception) { /* Locked, unfamiliar, changed or unverifiable. */ }
            }
        }

        static void Collect(DirectoryInfo dir, string prefix, Dictionary<string, FileInfo> files) {
            Updates.Require(Plain(dir));
            foreach (var item in dir.EnumerateFileSystemInfos()) {
                Updates.Require((item.Attributes & FileAttributes.ReparsePoint) == 0);
                if (item is DirectoryInfo) {
                    // Only the single signed web/ level is ever traversed.
                    Updates.Require(prefix.Length == 0 && item.Name == "web");
                    Collect((DirectoryInfo)item, "web/", files);
                } else {
                    Updates.Require((item.Attributes & FileAttributes.ReadOnly) == 0 && files.Count < 130);
                    files.Add(prefix + item.Name, (FileInfo)item);
                }
            }
        }

        static List<string> Inspect(DirectoryInfo dir, Version expected) {
            var files = new Dictionary<string, FileInfo>(StringComparer.Ordinal);
            Collect(dir, "", files);
            FileInfo index, signature;
            Updates.Require(files.TryGetValue(Updates.Index, out index) && index.Length <= 128 * 1024);
            Updates.Require(files.TryGetValue(Updates.Signature, out signature) && signature.Length == 384);
            var manifest = Updates.Verify(File.ReadAllBytes(index.FullName), File.ReadAllBytes(signature.FullName));
            Updates.Require(manifest.version == expected.ToString() && files.Count == manifest.files.Length + 2);
            foreach (var part in manifest.files) {
                FileInfo entry;
                Updates.Require(files.TryGetValue(part.file, out entry) && entry.Length == part.bytes);
            }
            Updates.Require(Updates.Load(dir.FullName).Number == expected);
            var paths = files.Values.Select(file => file.FullName).ToList();
            // A running Desk holds a shared read handle. Probe the entire set
            // before changing anything, including the two signature files.
            foreach (string path in paths)
                using (File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None)) { }
            return paths;
        }

        static void Retire(DirectoryInfo store, DirectoryInfo source, Version expected) {
            // Remove the directory from selection before touching any file. Another
            // instance cannot open a new desktop at the old path after this rename.
            string original = source.FullName;
            string retired = Path.Combine(store.FullName, ".retired-" + Guid.NewGuid().ToString("N"));
            Directory.Move(original, retired);
            try {
                Updates.Require(Plain(store));
                var paths = Inspect(new DirectoryInfo(retired), expected);
                foreach (string path in paths) File.Delete(path);
                Directory.Delete(Path.Combine(retired, "web"), false);
                Directory.Delete(retired, false);
            } catch {
                // A concurrent lock or unexpected entry is never removed recursively.
                if (Plain(store) && !Directory.Exists(original) && Plain(new DirectoryInfo(retired)))
                    Directory.Move(retired, original);
                throw;
            }
        }
    }
}
