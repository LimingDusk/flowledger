using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace FlowLedger {
    // Only use anonymous HTTPS GETs for this repository's published assets.
    internal sealed class Provider : IDisposable {
        const string Site = "https://github.com/LimingDusk/flowledger/releases/";
        const string Raw = "https://raw.githubusercontent.com/LimingDusk/flowledger/windows-updates/";
        const string Contents = "https://api.github.com/repos/LimingDusk/flowledger/contents/";
        const string Feed = "flowledger-win-x64.feed";
        const int FeedLimit = 128*1024+384;
        const int PartLimit = 34*1024*1024;
        readonly HttpClient client;
        readonly CancellationTokenSource deadline = new CancellationTokenSource(TimeSpan.FromMinutes(2));
        enum Route { Releases, RawFile, ContentsApi }
        Route preferred=Route.Releases;

        internal Provider() : this(new HttpClientHandler {
            AllowAutoRedirect=false, UseCookies=false, UseDefaultCredentials=false, MaxConnectionsPerServer=3
        }) {}
        internal Provider(HttpMessageHandler handler) {
            client=new HttpClient(handler);
            client.DefaultRequestHeaders.UserAgent.ParseAdd("FlowLedger-Windows/3.1");
        }
        public void Dispose() { client.Dispose(); deadline.Dispose(); }

        static bool Allowed(Uri uri) {
            if(!uri.IsAbsoluteUri || uri.Scheme!="https" || !uri.IsDefaultPort || uri.UserInfo.Length!=0)
                return false;
            return uri.AbsoluteUri.StartsWith(Site+"download/",StringComparison.OrdinalIgnoreCase) ||
                uri.Host=="release-assets.githubusercontent.com" || uri.Host=="objects.githubusercontent.com" ||
                uri.Host=="github-releases.githubusercontent.com";
        }

        async Task<byte[]> Get(string url,int limit,Route route) {
            var uri=new Uri(url);
            using(var timer=CancellationTokenSource.CreateLinkedTokenSource(deadline.Token)) {
                timer.CancelAfter(TimeSpan.FromSeconds(limit==PartLimit ? 30 : 9));
                for(int hop=0;hop<4;hop++) {
                    using(var request=new HttpRequestMessage(HttpMethod.Get,uri)) {
                        request.Headers.Accept.ParseAdd(route==Route.ContentsApi?"application/vnd.github.raw+json":"application/octet-stream");
                        using(var response=await client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,timer.Token).ConfigureAwait(false)) {
                            if((int)response.StatusCode>=300 && (int)response.StatusCode<400) {
                                var next=response.Headers.Location;
                                Updates.Require(route==Route.Releases && next!=null);
                                uri=new Uri(uri,next);
                                Updates.Require(Allowed(uri));
                                continue;
                            }
                            response.EnsureSuccessStatusCode();
                            Updates.Require(!(response.Content.Headers.ContentLength>limit));
                            // Abort idle response bodies on Framework as well as slow headers.
                            using(timer.Token.Register(response.Dispose))
                            using(var stream=await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
                            using(var output=new MemoryStream()) {
                                byte[] buf=new byte[32768];
                                int n;
                                while((n=await stream.ReadAsync(buf,0,buf.Length,timer.Token).ConfigureAwait(false))!=0) {
                                    Updates.Require(output.Length+n<=limit);
                                    output.Write(buf,0,n);
                                }
                                return output.ToArray();
                            }
                        }
                    }
                }
            }
            throw new InvalidDataException("更新链接重定向过多。");
        }

        // The mirror branch contains the same signed feed and content-addressed parts.
        // Its raw Contents API response does not require a redirect to release asset storage.
        byte[] Download(string tag,string name,int limit,Action<byte[]> validate) {
            // Start parts on the route that delivered the valid feed. Keep anonymous API
            // quota for the case where neither direct download route can be reached.
            var routes=new[]{preferred,Route.Releases,Route.RawFile,Route.ContentsApi}.Distinct().ToArray();
            for(int attempt=0;;attempt++) {
                var route=routes[attempt];
                try {
                    string release=tag==null?"latest/download/":"download/"+tag+"/";
                    string url=route==Route.Releases ? Site+release+name :
                        route==Route.RawFile ? Raw+name : Contents+name+"?ref=windows-updates";
                    byte[] data=Get(url,limit,route).GetAwaiter().GetResult();
                    validate(data);
                    if(tag==null) preferred=route;
                    return data;
                } catch(Exception ex) when(attempt+1<routes.Length && !deadline.IsCancellationRequested &&
                         (ex is HttpRequestException || ex is IOException || ex is OperationCanceledException ||
                          ex is InvalidDataException || ex is ObjectDisposedException ||
                          ex is System.Security.Cryptography.CryptographicException)) {
                    // Try the next official endpoint once. Never execute unverified content.
                }
            }
        }

        static bool Cached(string path,Part part) {
            if(!File.Exists(path) || new FileInfo(path).Length>PartLimit)return false;
            try { Updates.Unpack(File.ReadAllBytes(path),part); return true; }
            catch(InvalidDataException) { return false; }
            catch(IOException) { return false; }
        }
        internal string Check(Build current,string versions) {
            byte[] index=null, signature=null;
            Manifest manifest=null;
            Download(null,Feed,FeedLimit,bytes=>{
                Updates.Require(bytes.Length>384);
                signature=bytes.Take(384).ToArray();
                index=bytes.Skip(384).ToArray();
                manifest=Updates.Verify(index,signature);
            });
            if(new Version(manifest.version)<=current.Number) return "当前已是最新版本 v"+current.Number+"。";

            // Keep verified chunks across interruptions. Stage reads and verifies them again
            // before activating the whole signed version, including unchanged local files.
            string cache=Path.Combine(versions,".cache");
            Directory.CreateDirectory(cache);
            var missing=manifest.files.Where(p=>!Updates.Matches(Path.Combine(current.Dir,p.file),p))
                .GroupBy(p=>p.sha256).Select(g=>g.First()).ToArray();
            int received=0;
            try {
                Parallel.ForEach(missing,new ParallelOptions {MaxDegreeOfParallelism=3, CancellationToken=deadline.Token},p=>{
                    string name="part-"+p.sha256+".gz";
                    string path=Path.Combine(cache,name);
                    if(Cached(path,p))return;
                    var data=Download("v"+manifest.version,name,PartLimit,bytes=>Updates.Unpack(bytes,p));
                    File.WriteAllBytes(path,data);
                    Interlocked.Increment(ref received);
                });
            } catch(AggregateException e) {
                throw e.Flatten().InnerExceptions[0];
            }
            int changed=Updates.Stage(current,versions,index,signature,name=>File.ReadAllBytes(Path.Combine(cache,name)));
            foreach(var part in missing) {
                try {File.Delete(Path.Combine(cache,"part-"+part.sha256+".gz"));}
                catch(IOException) {}
                catch(UnauthorizedAccessException) {}
            }
            return "已验证 v"+manifest.version+"，更新 "+changed+" 个文件，本次下载 "+received+" 个。下次启动生效。";
        }
    }
}
