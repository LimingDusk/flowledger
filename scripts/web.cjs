'use strict'
// Build the complete resource set from inputs only. Never use old dist files
// as substitutes for missing sources. Script insertion order is significant.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const pdf = path.dirname(require.resolve('pdfjs-dist/package.json'))
const read = name => fs.readFileSync(path.join(pdf, name))

function webFiles(project=root) {
  const source = name => fs.readFileSync(path.join(project, 'app', name))
  const maps = {}
  for (const name of fs.readdirSync(path.join(pdf, 'cmaps')).sort()) {
    if (name.includes('GB') && name.endsWith('.bcmap')) maps[name] = read('cmaps/'+name).toString('base64')
  }
  if (!maps['UniGB-UCS2-H.bcmap'] || !maps['Adobe-GB1-UCS2.bcmap']) throw Error('PDF.js GB maps missing')
  const demo = fs.readFileSync(path.join(project, 'testdata', 'fixture1.pdf'), 'base64')
  const version = JSON.parse(read('package.json')).version
  // Keep the existing installed names so a source rename does not trigger downloads.
  const scripts = {
    'v2core.js': source('core.js'),
    'banks.js': source('banks.js'),
    'insight.js': source('insight.js'),
    'characters.js': Buffer.from('const maps='+JSON.stringify(maps)+';\n'),
    'demo.js': Buffer.from('const sample=null,demo="'+demo+'";\n'),
    'v2ui.js': source('ui.js'),
    'v2loader.js': source('loader.js')
  }
  new Function(Object.values(scripts).join('\n'))
  const template = source('index.html').toString()
  const marker = template.indexOf('<script>')
  if (marker < 0) throw Error('Missing script insertion point in app/index.html')
  const head = template.slice(0, marker)
    .replace("script-src 'unsafe-inline' blob:", "script-src 'self'")
    .replace('worker-src blob:', "worker-src 'self' blob:")
    .replace("connect-src 'none'", "connect-src 'self'")
  const tags = Object.keys(scripts).map(name => '<script src="'+name+'"></script>').join('\n')
  const files = {
    ...scripts,
    'index.html': Buffer.from(head+tags+'\n</html>'),
    'settings.html': source('settings.html'),
    'pdf.js': read('legacy/build/pdf.min.mjs'),
    'pdf.worker.js': read('legacy/build/pdf.worker.min.mjs'),
    'NOTICE.txt': Buffer.from('PDF.js '+version+' — Mozilla Foundation\n'+read('LICENSE')+'\n'+read('cmaps/LICENSE'))
  }
  for (const [name, bytes] of Object.entries(files)) {
    if (!bytes.length) throw Error('Empty web resource: '+name)
  }
  return files
}

// Check the same files before the desktop smoke test and before signing.
// Reject unknown entries rather than deleting anything in an existing directory.
function stageWeb(project=root, write=false) {
  const files = webFiles(project)
  const dir = path.join(project, 'dist', 'app', 'web')
  if (write) fs.mkdirSync(dir, {recursive:true})
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    if (!entry.isFile() || !Object.hasOwn(files, entry.name)) {
      throw Error('Unexpected dist/app/web entry: '+entry.name+'. Start with a clean build directory.')
    }
  }
  for (const [name, bytes] of Object.entries(files)) {
    const target = path.join(dir, name)
    if (write) fs.writeFileSync(target, bytes)
    else if (!fs.existsSync(target) || !fs.readFileSync(target).equals(bytes)) {
      throw Error('Missing or stale web resource: '+name+'. Run node scripts/web.cjs again.')
    }
  }
  return Object.keys(files).map(name => 'web/'+name)
}

module.exports = {stageWeb}
if (require.main === module) stageWeb(root, true)
