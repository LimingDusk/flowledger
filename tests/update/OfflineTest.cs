using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FlowLedger;

internal static class OfflineTest {
    const string App = "FlowLedger/app/";
    const string Rule = "web/rules.js";

    internal static void Run() {
        var savedKey = Updates.TestKey;
        string scratch = Directory.CreateTempSubdirectory("FlowLedger-offline-").FullName;
        try {
            using var signer = RSA.Create(3072);
            Updates.TestKey = signer.ToXmlString(false);
            string baseline = Path.Combine(scratch, "baseline");
            string versions = Path.Combine(scratch, "versions");
            string zipPath = Path.Combine(scratch, "release.zip");
            Directory.CreateDirectory(Path.Combine(baseline, "web"));
            Directory.CreateDirectory(versions);

            byte[] Bytes(string s) => Encoding.UTF8.GetBytes(s);
            byte[] Sign(byte[] b) => signer.SignData(b, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            var files = new Dictionary<string,byte[]> {
                ["Desk.exe"] = Bytes("native"),
                ["web/index.html"] = Bytes("unchanged"),
                [Rule] = Bytes("rule-v1")
            };
            byte[] Index(string version) => JsonSerializer.SerializeToUtf8Bytes(new Manifest {
                format = 1, product = "FlowLedger/windows-x64", version = version,
                files = files.Select(p => new Part {
                    file = p.Key, bytes = p.Value.Length, sha256 = Updates.Hash(p.Value)
                }).ToArray()
            });
            foreach (var file in files) File.WriteAllBytes(Path.Combine(baseline, file.Key), file.Value);
            byte[] initial = Index("1.0.0");
            File.WriteAllBytes(Path.Combine(baseline, Updates.Index), initial);
            File.WriteAllBytes(Path.Combine(baseline, Updates.Signature), Sign(initial));
            Build current = Updates.Load(baseline);
            files[Rule] = Bytes("rule-v2");

            void Package(string version = "1.0.1", string extra = null, bool badSig = false,
                         string change = null, bool poisonUnchanged = false) {
                using var output = File.Create(zipPath);
                using var zip = new ZipArchive(output, ZipArchiveMode.Create);
                void Add(string name, byte[] contents) {
                    using var stream = zip.CreateEntry(name).Open();
                    stream.Write(contents, 0, contents.Length);
                }
                var index = Index(version);
                Add(App + Updates.Index, index);
                Add(App + Updates.Signature, Sign(badSig ? initial : index));
                Add("FlowLedger/FlowLedger.exe", Bytes("ignored launcher"));
                Add("FlowLedger/README.txt", Bytes("ignored docs"));
                foreach (var file in files) {
                    byte[] contents = file.Value;
                    if (file.Key == Rule && change != null) contents = Bytes(change);
                    // A changed archive copy must never replace a matching local file.
                    if (poisonUnchanged && file.Key == "Desk.exe") contents = Bytes("xxxxxx");
                    Add(App + file.Key, contents);
                }
                if (extra != null) Add(extra, Bytes("unexpected"));
            }

            void Reject(string label) {
                bool rejected = false;
                try { Offline.Apply(current, versions, zipPath); }
                catch (InvalidDataException) { rejected = true; }
                catch (CryptographicException) { rejected = true; }
                if (!rejected || Directory.EnumerateFileSystemEntries(versions).Any())
                    throw new Exception("Offline update failed rejection or cleanup: " + label);
                Updates.Require(Updates.Load(baseline).Number == current.Number);
            }
            Package(badSig:true); Reject("manifest signature");
            Package(change:"rule-XX"); Reject("same length, wrong hash");
            Package(change:new string('x', 100000)); Reject("expanded size exceeds signed length");
            Package(version:"0.9.9"); Reject("downgrade");
            Package(version:"1.0.0"); Reject("same version");
            Package(extra:App + "../outside.txt"); Reject("archive traversal");
            Package(extra:App + "WEB/Rules.js"); Reject("case-insensitive duplicate");
            files["../outside.js"] = Bytes("invalid signed path");
            Package(); Reject("signed traversal");
            files.Remove("../outside.js");
            Package();
            using (var broken = File.OpenWrite(zipPath)) broken.SetLength(broken.Length - 3);
            Reject("truncated ZIP");

            Package();
            var message = Offline.Apply(current, versions, zipPath);
            Build updated = Updates.Select(baseline, versions, false);
            Updates.Require(updated.Info.version == "1.0.1" && message.Contains("1.0.1"));
            Updates.Require(File.ReadAllText(Path.Combine(updated.Dir, Rule)) == "rule-v2");
            Updates.Require(File.ReadAllText(Path.Combine(baseline, Rule)) == "rule-v1");
            Updates.Require(!File.Exists(Path.Combine(updated.Dir, "FlowLedger.exe")));
            Updates.Require(Updates.Select(baseline, versions, true).Dir == baseline);

            files[Rule] = Bytes("rule-v3");
            Package(version:"1.0.2", poisonUnchanged:true);
            Offline.Apply(updated, versions, zipPath);
            Build newest = Updates.Select(baseline, versions, false);
            Updates.Require(newest.Info.version == "1.0.2");
            Updates.Require(File.ReadAllText(newest.AppPath) == "native");
            Updates.Require(File.ReadAllText(Path.Combine(newest.Dir, Rule)) == "rule-v3");
            Console.WriteLine("PASS: offline signed ZIP, local file reuse, corruption, rollback, traversal, duplicates and cleanup.");
        } finally {
            Updates.TestKey = savedKey;
            Directory.Delete(scratch, true);
        }
    }
}
