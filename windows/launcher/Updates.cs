using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
#if NETFRAMEWORK
using System.Web.Script.Serialization;
#endif

namespace FlowLedger {
    internal sealed class Part {
        public string file { get; set; }
        public string sha256 { get; set; }
        public int bytes { get; set; }
    }
    internal sealed class Manifest {
        public string product { get; set; }
        public int format { get; set; }
        public string version { get; set; }
        public Part[] files { get; set; }
    }

    internal sealed class Build {
        internal string Dir;
        internal Manifest Info;
        internal Version Number { get { return new Version(Info.version); } }
        internal string AppPath { get { return Path.Combine(Dir,"Desk.exe"); } }
    }

    internal static class Updates {
        internal const string Index = "flowledger-win-x64.json";
        internal const string Signature = Index + ".sig";
#if !NETFRAMEWORK
        internal static string TestKey;
#endif
        static string PublicKey() {
#if !NETFRAMEWORK
            if(TestKey!=null)return TestKey;
#endif
            using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("FlowLedger.PublicKey")))
                return reader.ReadToEnd();
        }
        internal static string Hash(byte[] bytes) {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }
        internal static void Require(bool yes) {
            if (!yes) throw new InvalidDataException("更新完整性验证未通过。");
        }
        internal static Manifest Verify(byte[] manifest, byte[] signature) {
            Require(manifest.Length <= 128*1024 && signature.Length == 384);
#if NETFRAMEWORK
            using (var rsa = new RSACryptoServiceProvider(new CspParameters(24) { Flags = CspProviderFlags.CreateEphemeralKey })) {
                rsa.PersistKeyInCsp = false;
                rsa.FromXmlString(PublicKey());
                Require(rsa.VerifyData(manifest, CryptoConfig.MapNameToOID("SHA256"),signature));
            }
            var m = new JavaScriptSerializer().Deserialize<Manifest>(Encoding.UTF8.GetString(manifest));
#else
            using (var rsa = RSA.Create()) {
                rsa.FromXmlString(PublicKey());
                Require(rsa.VerifyData(manifest,signature,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1));
            }
            var m=System.Text.Json.JsonSerializer.Deserialize<Manifest>(manifest);
#endif
            Require(m.product == "FlowLedger/windows-x64" && m.format==1 &&
                Regex.IsMatch(m.version, @"\A(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}\z"));
            Require(m.files.Length>=2 && m.files.Length<=128);
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (Part p in m.files) {
                Require(Regex.IsMatch(p.file,@"\A(?:web/)?[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}\.(?:html|css|js|txt|png|ico|svg|woff2|dll|exe|config|json)\z") &&
                    !p.file.Contains("..") && names.Add(p.file) && p.file!=Index &&
                    Regex.IsMatch(p.sha256,@"\A[a-f0-9]{64}\z") && p.bytes>0 && p.bytes<=32*1024*1024);
            }
            Require(names.Contains("Desk.exe") && names.Contains("web/index.html") &&
                m.files.Sum(p=>(long)p.bytes) <= 128L*1024*1024);
            return m;
        }
        internal static bool Matches(string file, Part p) {
            return File.Exists(file) && new FileInfo(file).Length==p.bytes && Hash(File.ReadAllBytes(file))==p.sha256;
        }
        internal static Build Load(string dir) {
            var m = Verify(File.ReadAllBytes(Path.Combine(dir,Index)),File.ReadAllBytes(Path.Combine(dir,Signature)));
            foreach (var p in m.files) Require(Matches(Path.Combine(dir,p.file),p));
            return new Build { Dir=dir, Info=m };
        }
        internal static Build Select(string baseline, string versions, bool original) {
            var best = Load(baseline);
            if (original || !Directory.Exists(versions)) return best;
            foreach (var dir in Directory.EnumerateDirectories(versions)) {
                Version v;
                if (!Version.TryParse(Path.GetFileName(dir),out v) || v <= best.Number) continue;
                try {
                    var c = Load(dir);
                    if (c.Number==v) best=c;
                } catch (Exception) { /* never run a partially written or damaged version */ }
            }
            return best;
        }
        internal static byte[] Unpack(byte[] input, Part p) {
            using (var stream=new GZipStream(new MemoryStream(input),CompressionMode.Decompress)) {
                var output=new byte[p.bytes];
                int pos=0;
                while(pos<output.Length) {
                    int n=stream.Read(output,pos,output.Length-pos);
                    Require(n>0); pos+=n;
                }
                Require(stream.ReadByte()==-1 && Hash(output)==p.sha256);
                return output;
            }
        }

        // The currently running version is never modified. Rename a complete verified sibling
        // directory into the selection set. Stale, interrupted .partial folders never qualify.
        internal static int Stage(Build current, string versions, byte[] index, byte[] signature,
                                  Func<string,byte[]> fetch) {
            var m=Verify(index,signature);
            Require(new Version(m.version)>current.Number);
            string destination=Path.Combine(versions,m.version);
            string staging=Path.Combine(versions,".partial-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            int received=0;
            try {
                foreach (Part p in m.files) {
                    string from=Path.Combine(current.Dir,p.file), to=Path.Combine(staging,p.file);
                    Directory.CreateDirectory(Path.GetDirectoryName(to));
                    if (Matches(from,p)) File.Copy(from,to);
                    else {
                        var encoded=fetch("part-"+p.sha256+".gz");
                        File.WriteAllBytes(to,Unpack(encoded,p));
                        received++;
                    }
                }
                File.WriteAllBytes(Path.Combine(staging,Index),index);
                File.WriteAllBytes(Path.Combine(staging,Signature),signature);
                Load(staging);
                if(Directory.Exists(destination))
                    Directory.Move(destination,destination+".invalid-"+Guid.NewGuid().ToString("N"));
                Directory.Move(staging,destination);
                // Advisory only. Version selection always performs its own full verification.
                try { File.WriteAllText(Path.Combine(versions,"ready-version"),m.version); }
                catch(IOException) {}
                catch(UnauthorizedAccessException) {}
                return received;
            } finally {
                if(Directory.Exists(staging)) Directory.Delete(staging,true);
            }
        }
    }
}

