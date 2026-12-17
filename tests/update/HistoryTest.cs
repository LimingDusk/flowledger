using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FlowLedger;

internal static class HistoryTest {
    internal static void Run(string scratch) {
        var savedKey = Updates.TestKey;
        string root = Path.Combine(scratch, "history-" + Guid.NewGuid().ToString("N"));
        string versions = Path.Combine(root, "win-x64");
        string At(string name) => Path.Combine(versions, name);
        string page(string dir) => Path.Combine(dir, "web", "index.html");
        var running = new Version("2.0.0");
        try {
            using var signer = RSA.Create(3072);
            Updates.TestKey = signer.ToXmlString(false);
            string Install(string dir, string version) {
                Directory.CreateDirectory(Path.Combine(dir, "web"));
                var parts = new[] {"Desk.exe", "web/index.html"}.Select(name => {
                    var bytes = Encoding.UTF8.GetBytes("test " + name + " v" + version);
                    File.WriteAllBytes(Path.Combine(dir, name), bytes);
                    return new Part { file = name, bytes = bytes.Length, sha256 = Updates.Hash(bytes) };
                }).ToArray();
                byte[] manifest = JsonSerializer.SerializeToUtf8Bytes(new Manifest {
                    product = "FlowLedger/windows-x64", format = 1, version = version, files = parts
                });
                File.WriteAllBytes(Path.Combine(dir, Updates.Index), manifest);
                File.WriteAllBytes(Path.Combine(dir, Updates.Signature),
                    signer.SignData(manifest, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
                return dir;
            }

            var baseline = Install(Path.Combine(root, "app"), "0.1.0");
            foreach (string v in new[] {"1.0.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0",
                "1.6.0", "1.7.0", "1.9.0", "1.10.0", "1.11.0", "1.12.0", "2.0.0", "2.0.1", "3.0.0"})
                Install(At(v), v);
            Install(At("01.7.0"), "1.7.0");
            Install(At("1.1.1"), "1.1.0");
            File.WriteAllText(At("ready-version"), "3.0.0");
            File.WriteAllText(At("1.4.0/extra.dat"), "untouched");
            File.WriteAllText(At("1.5.0/web/custom.css"), "untouched");
            Directory.CreateDirectory(At("1.6.0/other"));
            File.WriteAllBytes(At("1.11.0/" + Updates.Signature), new byte[384]);
            File.WriteAllText(page(At("1.12.0")), "altered");

            // A directory link points only at our own fixture and must be left alone.
            var external = Install(Path.Combine(root, "unrelated"), "1.8.0");
            var link = At("1.8.0");
            bool linked = false;
            try { Directory.CreateSymbolicLink(link, external); linked = true; }
            catch (UnauthorizedAccessException) { } // Unprivileged Windows runner.
            catch (IOException) when (OperatingSystem.IsWindows()) { }

            using (var busy = new Mutex(false, UpdateService.Writer)) {
                try { busy.WaitOne(); } catch (AbandonedMutexException) { }
                try {
                    var task = Task.Run(() => VersionHistory.Clean(versions, running));
                    Updates.Require(task.Wait(TimeSpan.FromSeconds(5)) && File.Exists(page(At("1.0.0"))));
                } finally { busy.ReleaseMutex(); }
            }
            using (File.Open(At("1.2.0/Desk.exe"), FileMode.Open, FileAccess.Read, FileShare.Read))
            using (File.Open(page(At("1.3.0")), FileMode.Open, FileAccess.Read, FileShare.None)) {
                VersionHistory.Clean(versions, running);
                foreach (string v in new[] {"1.0.0", "1.7.0", "1.9.0"})
                    Updates.Require(!Directory.Exists(At(v)));
                Updates.Require(File.Exists(page(At("1.2.0"))) && File.Exists(At("1.3.0/Desk.exe")));
            }
            Updates.Load(At("1.2.0"));
            Updates.Load(At("1.3.0"));
            VersionHistory.Clean(versions, running);
            Updates.Require(!Directory.Exists(At("1.2.0")) && !Directory.Exists(At("1.3.0")));
            foreach (string v in new[] {"1.10.0", "2.0.0", "2.0.1", "3.0.0", "01.7.0", "1.1.1",
                "1.4.0", "1.5.0", "1.6.0"}) Updates.Load(At(v));
            Updates.Require(File.ReadAllText(At("1.4.0/extra.dat")) == "untouched");
            Updates.Require(File.ReadAllText(At("1.5.0/web/custom.css")) == "untouched");
            Updates.Require(Directory.Exists(At("1.6.0/other")));
            Updates.Require(File.ReadAllText(page(At("1.12.0"))) == "altered");
            Updates.Require(File.Exists(At("1.11.0/Desk.exe")));
            Updates.Require(File.ReadAllText(At("ready-version")) == "3.0.0");
            Updates.Require(!Directory.EnumerateDirectories(versions, ".retired-*").Any());
            if (linked) Updates.Require(Directory.Exists(link));
            Updates.Load(external);
            Updates.Load(baseline);
            Console.WriteLine("PASS: version history retains running, pending, previous, locked, invalid and unknown versions.");
        } finally {
            Updates.TestKey = savedKey;
            // Program.Main disposes the isolated test scratch directory.
        }
    }
}
