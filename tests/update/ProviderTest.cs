using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using FlowLedger;

internal sealed class ProviderTest : HttpMessageHandler {
    const string Site="https://github.com/LimingDusk/flowledger/releases/";
    const string Raw="https://raw.githubusercontent.com/LimingDusk/flowledger/windows-updates/";
    const string Api="https://api.github.com/repos/LimingDusk/flowledger/contents/";
    const string Ref="?ref=windows-updates";
    const string Feed="flowledger-win-x64.feed";
    readonly Func<string,HttpResponseMessage> serve;
    readonly ConcurrentQueue<string> calls=new();
    ProviderTest(Func<string,HttpResponseMessage> reply) {serve=reply;}
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req,CancellationToken token) {
        Updates.Require(req.Method==HttpMethod.Get && req.Headers.Authorization==null &&
            req.Content==null && !req.Headers.Contains("Cookie") && req.RequestUri.Scheme=="https");
        string url=req.RequestUri.AbsoluteUri;
        if(url.StartsWith(Api))
            Updates.Require(req.Headers.Accept.Single().MediaType=="application/vnd.github.raw+json");
        calls.Enqueue(url);
        return Task.FromResult(serve(url));
    }
    static HttpResponseMessage Data(byte[] data) => new(HttpStatusCode.OK) {Content=new ByteArrayContent(data)};
    static HttpResponseMessage Redirect(string url) => new(HttpStatusCode.Found) {Headers={Location=new Uri(url)}};

    internal static void Run(string scratch,Build current,byte[] feed,string part,byte[] zipped) {
        const string latest=Site+"latest/download/"+Feed;
        const string download=Site+"download/v2.0.1/";
        const string storage="https://release-assets.githubusercontent.com/asset";
        var direct=new ProviderTest(url=>url switch {
            latest=>Redirect(download+Feed),
            download+Feed=>Redirect(storage),
            storage=>Data(feed),
            _ when url==download+part=>Data(zipped),
            _=>throw new Exception("Unexpected endpoint "+url)
        });
        string dest=Path.Combine(scratch,"direct");
        using(var provider=new Provider(direct)) provider.Check(current,dest);
        var active=Updates.Select(current.Dir,dest,false);
        Updates.Require(active.Info.version=="2.0.1" && direct.calls.Count==4);
        Updates.Require(File.ReadAllText(Path.Combine(dest,"ready-version"))=="2.0.1");
        var existing=new ProviderTest(url=>url==latest?Data(feed):throw new Exception("Redundant download"));
        using(var provider=new Provider(existing)) provider.Check(active,dest);
        Updates.Require(existing.calls.Count==1);

        var raw=new ProviderTest(url=>url switch {
            latest=>new HttpResponseMessage(HttpStatusCode.Forbidden),
            Raw+Feed=>Data(feed),
            _ when url==Raw+part=>Data(zipped),
            _=>throw new Exception("Raw mirror must not need API quota: "+url)
        });
        dest=Path.Combine(scratch,"raw");
        using(var provider=new Provider(raw)) provider.Check(current,dest);
        Updates.Require(Updates.Select(current.Dir,dest,false).Info.version=="2.0.1" && raw.calls.Count==3);

        var api=new ProviderTest(url=>url switch {
            latest=>throw new TaskCanceledException(),
            Raw+Feed=>new HttpResponseMessage(HttpStatusCode.NotFound),
            Api+Feed+Ref=>Data(feed),
            _ when url==Api+part+Ref=>Data(zipped),
            _=>throw new Exception("Unexpected API request "+url)
        });
        dest=Path.Combine(scratch,"api");
        using(var provider=new Provider(api)) provider.Check(current,dest);
        Updates.Require(Updates.Select(current.Dir,dest,false).Info.version=="2.0.1" && api.calls.Count==4);

        var poison=new ProviderTest(url=>url switch {
            latest=>Redirect("https://example.org/not-allowed"),
            Raw+Feed=>Redirect("https://example.org/also-forbidden"),
            Api+Feed+Ref=>Data(new byte[feed.Length]),
            _=>throw new Exception("Followed untrusted redirect")
        });
        dest=Path.Combine(scratch,"tampered");
        bool failed=false;
        try {using var provider=new Provider(poison); provider.Check(current,dest);}
        catch(InvalidDataException) {failed=true;}
        Updates.Require(failed && !Directory.Exists(dest) && poison.calls.Count==3);

        dest=Path.Combine(scratch,"resumed");
        Directory.CreateDirectory(Path.Combine(dest,".cache"));
        File.WriteAllBytes(Path.Combine(dest,".cache",part),zipped);
        var resume=new ProviderTest(url=>url==latest?Data(feed):throw new Exception("Cached part re-downloaded"));
        using(var provider=new Provider(resume)) provider.Check(current,dest);
        Updates.Require(resume.calls.Count==1 && Updates.Select(current.Dir,dest,false).Info.version=="2.0.1");

        dest=Path.Combine(scratch,"repaired");
        Directory.CreateDirectory(Path.Combine(dest,".cache"));
        File.WriteAllBytes(Path.Combine(dest,".cache",part),new byte[3]);
        var repair=new ProviderTest(url=>url switch {
            latest=>Data(feed),
            _ when url==download+part=>Data(new byte[8]),
            _ when url==Raw+part=>new HttpResponseMessage(HttpStatusCode.ServiceUnavailable),
            _ when url==Api+part+Ref=>Data(zipped),
            _=>throw new Exception("Unexpected request "+url)
        });
        using(var provider=new Provider(repair)) provider.Check(current,dest);
        Updates.Require(repair.calls.Count==4 && Updates.Select(current.Dir,dest,false).Info.version=="2.0.1");
        Console.WriteLine("PASS: anonymous release + raw + API, single feed check, hostile redirect, bad signature, interrupted cache and repair.");
    }

    sealed class MirrorOnly : DelegatingHandler {
        readonly string origin;
        internal MirrorOnly(string selected) : base(new HttpClientHandler {AllowAutoRedirect=false,UseCookies=false,UseDefaultCredentials=false}) {
            origin=selected=="--online-raw" ? Raw : Api;
        }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req,CancellationToken token) {
            if(!req.RequestUri.AbsoluteUri.StartsWith(origin))throw new HttpRequestException("Simulated outage");
            Updates.Require(req.Headers.Authorization==null);
            return base.SendAsync(req,token);
        }
    }
    static Provider Online(string mode)=>mode=="--online" ? new Provider() : new Provider(new MirrorOnly(mode));

    // Use the real embedded key and a previous unmodified release as the baseline.
    internal static void Integration(string[] args,string versions) {
        var old=Updates.Load(args[1]);
        if(args[0]=="--zip") {
            Console.WriteLine(Offline.Apply(old,versions,args[2]));
        } else if(args[0]=="--local") {
            var handler=new ProviderTest(url=>{
                Updates.Require(url.StartsWith(Site));
                return Data(File.ReadAllBytes(Path.Combine(args[2],Path.GetFileName(url))));
            });
            using var provider=new Provider(handler);
            Console.WriteLine(provider.Check(old,versions));
            Console.WriteLine("Downloaded "+handler.calls.Count+" assets from local release.");
        } else if(args[0]=="--online" || args[0]=="--online-api" || args[0]=="--online-raw") {
            using var provider=Online(args[0]);
            Console.WriteLine(provider.Check(old,versions));
        } else throw new ArgumentException("Unknown mode");
        var now=Updates.Select(old.Dir,versions,false);
        Updates.Require(now.Number>old.Number && Updates.Select(old.Dir,versions,true).Number==old.Number);
        var changed=now.Info.files.Where(p=>!Updates.Matches(Path.Combine(old.Dir,p.file),p)).ToArray();
        Console.WriteLine("PASS: "+old.Number+" -> "+now.Number+"; reused "+(now.Info.files.Length-changed.Length)+
            "/"+now.Info.files.Length+"; replaced "+string.Join(", ",changed.Select(p=>p.file)));
        if(args[0]=="--online" || args[0]=="--online-api" || args[0]=="--online-raw") {
            using var check=Online(args[0]);
            Console.WriteLine(check.Check(now,versions));
            Updates.Require(Updates.Select(old.Dir,versions,false).Number==now.Number);
        }
    }
}
