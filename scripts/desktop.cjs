'use strict'
// Use exactly the same x64 files for the desktop smoke test and for packaging.
const fs = require('node:fs')
const path = require('node:path')
const {stageWeb} = require('./web.cjs')

const desktopFiles = [
  'Desk.exe',
  'Desk.exe.config',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'runtimes/win-x64/native/WebView2Loader.dll'
]

function stageDesktop(project=path.resolve(__dirname,'..')) {
  const names = stageWeb(project)
  for (const relative of desktopFiles) {
    const name = path.basename(relative)
    const src = path.join(project, 'stage', 'desk', relative)
    const dest = path.join(project, 'dist', 'app', name)
    const stat = fs.lstatSync(src)
    if (!stat.isFile() || stat.size === 0) throw Error('Missing desktop build input: '+relative)
    if (fs.existsSync(dest) && !fs.lstatSync(dest).isFile()) throw Error('Unexpected desktop target: '+name)
    fs.copyFileSync(src, dest)
    names.push(name)
  }
  return names
}

module.exports = {stageDesktop}
if (require.main === module) stageDesktop()
