'use strict'
// Build a strictly enumerated bundle. Only parts whose hashes differ are fetched on the PC.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), zlib=require('node:zlib')
const version=process.argv[2]?.replace(/^v/,'')
if (!/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(version))throw Error('Use x.y.z')
const local=process.env.FLOWLEDGER_KEY_FILE
const key=crypto.createPrivateKey(local?fs.readFileSync(local):process.env.FLOWLEDGER_SIGNING_KEY)
const pub=crypto.createPublicKey(key).export({format:'jwk'})
const b64=s=>Buffer.from(s,'base64url').toString('base64')
if(fs.readFileSync('windows/public-key.xml','utf8').trim()!=='<RSAKeyValue><Modulus>'+b64(pub.n)+'</Modulus><Exponent>'+b64(pub.e)+'</Exponent></RSAKeyValue>')throw Error('Incorrect signing identity')
const assets='artifacts/v'+version
fs.mkdirSync(assets,{recursive:true})
const app='dist/app/'
const copy=(a,b)=>fs.copyFileSync(a,b)
for(let name of ['FlowLedger.exe','FlowLedger.exe.config'])copy('stage/boot/'+name,'dist/'+name)
fs.writeFileSync('dist/README.txt','\ufeff'+fs.readFileSync('使用说明.txt','utf8').replace(/\r?\n/g,'\r\n'))
const names=['Desk.exe','Desk.exe.config','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll']
for(let name of names)copy('stage/desk/'+name,app+name)
copy('stage/desk/runtimes/win-x64/native/WebView2Loader.dll',app+'WebView2Loader.dll')
names.push('WebView2Loader.dll')
const nuget=process.env.NUGET_PACKAGES || path.join(require('os').homedir(),'.nuget','packages')
for(const name of ['LICENSE.txt','NOTICE.txt']){
  copy(path.join(nuget,'microsoft.web.webview2','1.0.3537.50',name),app+'WebView2-'+name)
  names.push('WebView2-'+name)
}
for(const file of ['index.html','settings.html','v2core.js','v2ui.js','insight.js','banks.js','v2loader.js','pdf.js','pdf.worker.js','characters.js','demo.js','NOTICE.txt'])names.push('web/'+file)
const files=names.sort().map(file=>{
  const data=fs.readFileSync(app+file)
  const sha256=crypto.createHash('sha256').update(data).digest('hex')
  fs.writeFileSync(path.join(assets,'part-'+sha256+'.gz'),zlib.gzipSync(data,{level:9}))
  return {file,sha256,bytes:data.length}
})
const raw=Buffer.from(JSON.stringify({format:1,product:'FlowLedger/windows-x64',version,files}))
const sig=crypto.sign('sha256',raw,key)
if(!crypto.verify('sha256',raw,crypto.createPublicKey(key),sig))throw Error('Signature failure')
// A single anonymous request checks the latest signed release, even across skipped versions.
if (sig.length!==384) throw Error('Expected RSA-3072 signature')
fs.writeFileSync(path.join(assets,'flowledger-win-x64.feed'),Buffer.concat([sig,raw]))
const index='flowledger-win-x64.json'
for(const root of [assets,app]){
 fs.writeFileSync(path.join(root,index),raw)
 fs.writeFileSync(path.join(root,index+'.sig'),sig)
}
console.log('Signed FlowLedger v'+version+' · '+files.length+' components.')

