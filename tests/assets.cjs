'use strict'
// Exercise the real staging functions in isolated test directories, without a
// native build, release credentials or any executable code from a desktop binary.
const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {stageWeb} = require('../scripts/web.cjs')
const {stageDesktop} = require('../scripts/desktop.cjs')

function fixture(t) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(),'flowledger-assets-'))
  t.after(() => fs.rmSync(project,{recursive:true,force:true}))
  const at = file => path.join(project,file)
  fs.cpSync(path.resolve(__dirname,'../app'),at('app'),{recursive:true})
  fs.mkdirSync(at('testdata'))
  fs.copyFileSync(path.resolve(__dirname,'../testdata/fixture1.pdf'),at('testdata/fixture1.pdf'))
  const names = stageWeb(project,true)
  return {project,at,names}
}

test('Generated entry point and package use the same ordered web files',t=>{
  const {project,at,names} = fixture(t)
  assert.deepEqual(names,stageWeb(project))
  const html = fs.readFileSync(at('dist/app/web/index.html'),'utf8')
  const tags = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match=>match[1])
  assert.deepEqual(tags,['v2core.js','banks.js','insight.js','characters.js','demo.js','v2ui.js','v2loader.js'])
  assert.deepEqual(names.slice().sort(),[...tags,'index.html','settings.html','pdf.js','pdf.worker.js','NOTICE.txt']
    .map(name=>'web/'+name).sort())
  assert.match(html,/script-src 'self'/)
  for(const [src,dest] of [['core.js','v2core.js'],['ui.js','v2ui.js'],['loader.js','v2loader.js']]){
    assert.deepEqual(fs.readFileSync(at('app/'+src)),fs.readFileSync(at('dist/app/web/'+dest)))
  }
})

test('Old dist cannot hide deleted, empty, modified or unknown files',t=>{
  const {project,at} = fixture(t)
  fs.appendFileSync(at('app/ui.js'),'\n// change')
  assert.throws(()=>stageWeb(project),/stale web resource: v2ui.js/)
  stageWeb(project,true)
  fs.unlinkSync(at('dist/app/web/demo.js'))
  assert.throws(()=>stageWeb(project),/Missing or stale web resource: demo.js/)
  stageWeb(project,true)
  fs.writeFileSync(at('dist/app/web/obsolete.js'),'unexpected')
  assert.throws(()=>stageWeb(project),/Unexpected dist/)
  fs.unlinkSync(at('dist/app/web/obsolete.js'))
  fs.writeFileSync(at('app/ui.js'),'')
  assert.throws(()=>stageWeb(project,true),/Empty web resource/)
  fs.unlinkSync(at('app/ui.js'))
  assert.throws(()=>stageWeb(project),{code:'ENOENT'})
  assert.throws(()=>stageWeb(project,true),{code:'ENOENT'})
})

test('Only staged x64 desktop components are selected, even with stale dist copies',t=>{
  const {project,at,names} = fixture(t)
  const desktop = ['Desk.exe','Desk.exe.config','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll']
  for (const arch of ['win-x64','win-x86']) {
    const dir = at('stage/desk/runtimes/'+arch+'/native')
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(path.join(dir,'WebView2Loader.dll'),arch)
  }
  for(const name of desktop)fs.writeFileSync(at('stage/desk/'+name),'test-'+name)
  fs.writeFileSync(at('stage/desk/unlisted.dll'),'unused')
  assert.deepEqual(stageDesktop(project).sort(),names.concat(desktop,'WebView2Loader.dll').sort())
  assert.equal(fs.readFileSync(at('dist/app/WebView2Loader.dll'),'utf8'),'win-x64')
  assert.equal(fs.existsSync(at('dist/app/unlisted.dll')),false)
  fs.unlinkSync(at('stage/desk/runtimes/win-x64/native/WebView2Loader.dll'))
  assert.throws(()=>stageDesktop(project),{code:'ENOENT'})
})
