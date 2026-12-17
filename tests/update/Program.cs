using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using FlowLedger;

static class Test {
    static byte[] B(string s)=>Encoding.UTF8.GetBytes(s);
    static void Fails(Action fn) {
        try { fn(); } catch (InvalidDataException) { return; } catch (CryptographicException) { return; }
        throw new Exception("Invalid update accepted.");
    }
    public static void Main(string[] args) {
        if(args.Length==1) {
            var actual=Updates.Load(args[0]);
            Console.WriteLine("Verified release "+actual.Number+" with "+actual.Info.files.Length+" files");
        }
        string scratch=Path.Combine(Path.GetTempPath(),"FlowLedger-update-"+Guid.NewGuid().ToString("N"));
        var from=Path.Combine(scratch,"packaged");
        var versions=Path.Combine(scratch,"versions");
        Directory.CreateDirectory(Path.Combine(from,"web"));
        try {
            if(args.Length==3 && args[0]=="--setup") {
                InstallTest.Run(scratch,args[1],args[2]);
                return;
            }
            if(args.Length>=2) {
                ProviderTest.Integration(args,versions);
                return;
            }
            HistoryTest.Run(scratch);
            OfflineTest.Run();
            using var signer=RSA.Create(3072);
            Updates.TestKey=signer.ToXmlString(false);
            byte[] Sign(byte[] bytes)=>signer.SignData(bytes,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
            var all=new[]{("Desk.exe",B("native")),("web/index.html",B("UI")),("web/rules.js",B("old")),("web/pdf.js",new byte[1290000])};
            foreach(var (name,bytes) in all) File.WriteAllBytes(Path.Combine(from,name),bytes);
            byte[] Map(string version)=>JsonSerializer.SerializeToUtf8Bytes(new Manifest{
                format=1,product="FlowLedger/windows-x64",version=version,
                files=all.Select(p=>new Part{file=p.Item1,bytes=p.Item2.Length,sha256=Updates.Hash(p.Item2)}).ToArray()
            });
            var original=Map("2.0.0");
            File.WriteAllBytes(Path.Combine(from,Updates.Index),original);
            File.WriteAllBytes(Path.Combine(from,Updates.Signature),Sign(original));
            var current=Updates.Load(from);
            all[2]=("web/rules.js",B("new-rule"));
            var next=Map("2.0.1");var sig=Sign(next);
            byte[] Zip(string s){
                using var ms=new MemoryStream();
                using(var zip=new GZipStream(ms,CompressionMode.Compress))zip.Write(B(s));
                return ms.ToArray();
            }
            SettingsTest.Run(scratch,current,next,sig,Zip("new-rule"));
            ProviderTest.Run(scratch,current,sig.Concat(next).ToArray(),"part-"+Updates.Hash(B("new-rule"))+".gz",Zip("new-rule"));
            Fails(()=>Updates.Stage(current,versions,next,Sign(original),_=>throw new Exception()));
            Fails(()=>Updates.Stage(current,versions,next,sig,_=>Zip("tampered")));
            Fails(()=>Updates.Stage(current,versions,original,Sign(original),_=>throw new Exception()));
            all[2]=("../x.js",B("new-rule"));
            var bad=Map("2.1.0");
            Fails(()=>Updates.Verify(bad,Sign(bad)));
            Updates.Require(Updates.Select(from,versions,false).Dir==from);
            int requests=0;
            int count=Updates.Stage(current,versions,next,sig,name=>{
                if(name!="part-"+Updates.Hash(B("new-rule"))+".gz")throw new Exception("Wrong part");
                requests++;return Zip("new-rule");
            });
            Updates.Require(count==1&&requests==1);
            var selected=Updates.Select(from,versions,false);
            Updates.Require(selected.Info.version=="2.0.1");
            Updates.Require(Updates.Select(from,versions,true).Dir==from);
            File.WriteAllText(Path.Combine(selected.Dir,"web/index.html"),"damaged");
            Updates.Require(Updates.Select(from,versions,false).Dir==from);
            Console.WriteLine("PASS: one rules change, 1 part fetched, 3 reused. Tamper, traversal, downgrade and fallback tests passed.");
        } finally {Directory.Delete(scratch,true);}
    }
}
