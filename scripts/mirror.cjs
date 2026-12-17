'use strict'
// Mirror only the current published feed and its compressed parts, in one fast-forward.
// No checkout, staging area, working tree contents, private keys or Actions runners are used.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const repo = 'LimingDusk/flowledger'
const ref = 'refs/heads/windows-updates'
const sha = data => createHash('sha256').update(data).digest('hex')
const git = (args, input) => execFileSync('git', [
  '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', ...args
], {input, encoding: 'utf8'}).trim()

const release = JSON.parse(execFileSync('gh', ['api', 'repos/'+repo+'/releases/latest'], {encoding:'utf8'}))
if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) throw Error('Expected stable release')
const target = path.join('artifacts',release.tag_name)
function verified(name) {
  const asset = release.assets.find(a => a.name===name && a.state==='uploaded')
  const data = fs.readFileSync(path.join(target,name))
  if (!asset || asset.digest!=='sha256:'+sha(data)) throw Error('Does not match published asset '+name)
  return data
}
const feed = 'flowledger-win-x64.feed'
const info = JSON.parse(verified(feed).subarray(384).toString('utf8'))
if (info.product!=='FlowLedger/windows-x64' || 'v'+info.version!==release.tag_name) throw Error('Wrong feed')
const names = new Set([feed])
for (const part of info.files) {
  if (!/^[0-9a-f]{64}$/.test(part.sha256)) throw Error('Invalid component ID')
  names.add('part-'+part.sha256+'.gz')
}
const files = [...names].sort().map(name => [name,verified(name)])
console.log('Verified '+files.length+' published update assets for '+release.tag_name)
if (process.argv[2]!=='--publish') {
  console.log('Use --publish to sync windows-updates.')
  process.exit(0)
}
const remote = 'https://github.com/'+repo+'.git'
const tip = git(['ls-remote', '--heads', remote, ref]).split(/\s/)[0]
const entries = files.map(([name,data]) => {
  const oid = git(['hash-object','-w','--stdin'],data)
  return '100644 blob '+oid+'\t'+name+'\n'
})
const tree = git(['mktree'],entries.join(''))
const parents = []
if (tip) {
  git(['fetch','--no-tags',remote,ref])
  if (git(['rev-parse','FETCH_HEAD'])!==tip) throw Error('Concurrent publication, please retry')
  if (git(['rev-parse',tip+'^{tree}'])===tree) {
    console.log('Mirror already current.')
    process.exit(0)
  }
  const previous = JSON.parse(execFileSync('git',['show',tip+':'+feed]).subarray(384).toString('utf8'))
  const order = s => s.split('.').map(n=>n.padStart(6,'0')).join('')
  if (order(previous.version)>=order(info.version)) throw Error('Refusing to downgrade or overwrite a version')
  parents.push('-p',tip)
}
const commit = git(['commit-tree',tree,...parents,'-m','Mirror signed Windows updates '+release.tag_name])
git(['push',remote,commit+':'+ref])
console.log('Published '+ref+' at '+commit)
