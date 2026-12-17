using System;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Linq;
using System.Threading.Tasks;

namespace FlowLedger {
    internal sealed class Asset {
        public long id { get; set; }
        public string name { get; set; }
    }
    internal sealed class Release {
        public string tag_name { get; set; }
        public Asset[] assets { get; set; }
    }
    // Only connect to the configured repository's Release API. Never forward the
    // GitHub Authorization header to storage hosts or follow arbitrary redirects.
    internal sealed class Provider : IDisposable {
        const string Api = "https://api.github.com/repos/LimingDusk/flowledger/releases/";
        readonly HttpClient client = new HttpClient(new HttpClientHandler {AllowAutoRedirect=false,UseCookies=false});
        readonly CancellationTokenSource deadline = new CancellationTokenSource(TimeSpan.FromMinutes(4));
        readonly string token;
        internal Provider(string access) {
            token=access;
            client.DefaultRequestHeaders.UserAgent.ParseAdd("FlowLedger-Windows/1.0");
            client.Timeout=TimeSpan.FromSeconds(50);
        }
        public void Dispose() { client.Dispose(); deadline.Dispose(); }
        static bool Storage(Uri uri) {
            return uri!=null && uri.IsAbsoluteUri && uri.Scheme=="https" && uri.IsDefaultPort &&
                String.IsNullOrEmpty(uri.UserInfo) &&
                (uri.Host=="release-assets.githubusercontent.com" || uri.Host=="objects.githubusercontent.com" ||
                 uri.Host=="github-releases.githubusercontent.com");
        }
        async Task<byte[]> Read(string route,int max,bool binary) {
            var uri=new Uri(Api+route);
            for(int i=0;i<3;i++) {
                using(var request=new HttpRequestMessage(HttpMethod.Get,uri)) {
                    if(i==0) request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
                    request.Headers.Accept.ParseAdd(binary?"application/octet-stream":"application/vnd.github+json");
                    using(var resp=await client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,deadline.Token).ConfigureAwait(false)) {
                        if((int)resp.StatusCode>=300 && (int)resp.StatusCode<400) {
                            uri=resp.Headers.Location;
                            Updates.Require(binary && Storage(uri));
                            continue;
                        }
                        if(resp.StatusCode==HttpStatusCode.Unauthorized || resp.StatusCode==HttpStatusCode.Forbidden ||
                           resp.StatusCode==HttpStatusCode.NotFound)
                            throw new UnauthorizedAccessException("无权读取版本或版本尚未发布，请核对仓库授权。");
                        resp.EnsureSuccessStatusCode();
                        Updates.Require(!(resp.Content.Headers.ContentLength>max));
                        using(var stream=await resp.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        using(var result=new MemoryStream()) {
                            byte[] chunk=new byte[65536];
                            int n;
                            while((n=await stream.ReadAsync(chunk,0,chunk.Length,deadline.Token).ConfigureAwait(false))>0) {
                                Updates.Require(result.Length+n<=max);
                                result.Write(chunk,0,n);
                            }
                            return result.ToArray();
                        }
                    }
                }
            }
            throw new InvalidDataException();
        }
        internal string Check(Build current,string versions) {
            var meta=Read("latest",1024*1024,false).GetAwaiter().GetResult();
            var release=new JavaScriptSerializer().Deserialize<Release>(Encoding.UTF8.GetString(meta));
            if(release.tag_name=="v"+current.Number) return "当前已是最新版本 v"+current.Number+"。";
            Func<string,byte[]> fetch = name => {
                long id=release.assets.Single(a=>a.name==name).id;
                Updates.Require(id>0);
                int max=name.EndsWith(".gz",StringComparison.Ordinal)?34*1024*1024:128*1024;
                return Read("assets/"+id,max,true).GetAwaiter().GetResult();
            };
            var index=fetch(Updates.Index);
            var signature=fetch(Updates.Signature);
            var manifest=Updates.Verify(index,signature);
            Updates.Require("v"+manifest.version==release.tag_name);
            if(new Version(manifest.version)<=current.Number) return "未发现更新。";
            int changed=Updates.Stage(current,versions,index,signature,fetch);
            return "已验证 v"+manifest.version+"，下载 "+changed+" 个变更文件。下次启动生效。";
        }
    }
}

