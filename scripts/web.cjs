// Prepare the embedded, offline UI. Unchanged files have stable hashes across releases.
const fs=require('node:fs'), path=require('node:path')
const pdf=path.dirname(require.resolve('pdfjs-dist/package.json'))
const dest='dist/app/web/'
fs.mkdirSync(dest,{recursive:true})
const read=f=>fs.readFileSync(f,'utf8')
const b64=f=>fs.readFileSync(f).toString('base64')
const write=(f,s)=>fs.writeFileSync(dest+f,s)
const lib=f=>path.join(pdf,f)
const dir=lib('cmaps')
const maps=Object.fromEntries(fs.readdirSync(dir).sort().filter(n=>n.includes('GB')&&n.endsWith('.bcmap')).map(n=>[n,b64(path.join(dir,n))]))
write('characters.js','const maps='+JSON.stringify(maps)+';\n')
write('demo.js','const sample=null,demo="'+b64('testdata/fixture1.pdf')+'";\n')
for (let f of ['pdf','pdf.worker']) fs.copyFileSync(lib('legacy/build/'+f+'.min.mjs'),dest+f+'.js')
write('NOTICE.txt','PDF.js 5.6.205 — Mozilla Foundation\n'+read(lib('LICENSE'))+'\n'+read(lib('cmaps/LICENSE')))
fs.copyFileSync('app/settings.html',dest+'settings.html')
const scripts=['v2core.js','banks.js','insight.js','characters.js','demo.js','v2ui.js','v2loader.js']
for(let name of scripts) if(fs.existsSync('app/'+name))fs.copyFileSync('app/'+name,dest+name)
let head=read('app/v2.html').split('<script>')[0].replace("script-src 'unsafe-inline' blob:","script-src 'self'").replace('worker-src blob:',"worker-src 'self' blob:").replace("connect-src 'none'","connect-src 'self'")
write('index.html',head+scripts.map(f=>'<script src="'+f+'"></script>').join('\n')+'\n</html>')
new Function(scripts.map(f=>read(dest+f)).join('\n'))

