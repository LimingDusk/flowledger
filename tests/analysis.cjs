'use strict'

// Run with Node 24, after npm ci. Only synthetic statements live in testdata.
const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const source = name => fs.readFileSync(path.join(root, 'app', name), 'utf8')

// The embedded app uses classic scripts. Load their shared scope and the three
// presentation helpers needed by reportHTML without initializing a browser.
const formats = source('v2ui.js').split(/\r?\n/).filter(line => /^const (esc|money|signed)\s*=/.test(line))
assert.equal(formats.length, 3, 'Check report helper bindings in v2ui.js')
const {readBank, readCSV, compute, sum, prepare, period, indicators, balanceSummary, reportHTML, cashFlow, matchesEntry} =
  new Function([...['v2core.js', 'banks.js', 'insight.js'].map(source), ...formats,
    'return {readBank,readCSV,compute,sum,prepare,period,indicators,balanceSummary,reportHTML,cashFlow,matchesEntry}'
  ].join('\n'))()
const defaults = {self:true, allSelf:false, fast:true, merge:true, rev:true, hours:24, tol:1}
const analyze = (d, opts={}, manual=new Map()) => prepare(compute(d, {...defaults,...opts}, manual), false, new Map())

const pdfDir = path.dirname(require.resolve('pdfjs-dist/package.json'))
async function extractPages(i) {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const bytes = fs.readFileSync(path.join(root, 'testdata', 'fixture'+i+'.pdf'))
  const task = pdf.getDocument({
    data:new Uint8Array(bytes), isEvalSupported:false, useSystemFonts:false,
    disableFontFace:true, enableXfa:false, useWorkerFetch:false, cMapPacked:true,
    cMapUrl:path.join(pdfDir,'cmaps')+'/', standardFontDataUrl:path.join(pdfDir,'standard_fonts')+'/'
  })
  try {
    const document = await task.promise
    const pages = []
    for (let n=1; n<=document.numPages; n++) {
      const page = await document.getPage(n)
      const {items} = await page.getTextContent()
      pages.push(items.filter(t=>t.str?.trim()).map(t=>[t.transform[4],t.transform[5],t.str,t.width]))
      page.cleanup()
    }
    return pages
  } finally {
    await task.destroy()
  }
}

const bankNames = ['中国工商银行','中国建设银行','中国银行','交通银行','招商银行','中国邮政储蓄银行','平安银行','中信银行']
for (const [index,name] of bankNames.entries()) {
  test('模拟 PDF '+index+' · '+name, async () => {
    const d = readBank(await extractPages(index))
    assert.equal(d.bank,name)
    assert.equal(d.owner,'模拟客户')
    assert.equal(d.pages,2)
    assert.equal(d.from,'2026-01-01')
    assert.equal(d.to,'2026-02-28')
    assert.equal(d.periodKnown,true)
    assert.deepEqual(d.rows.map(r=>r.amount), [1000000,-20000,-100000,1000000,-20000,-100000])
    assert.equal(d.opening,50000)
    assert.equal(d.closing,1810000)
    assert.equal(sum(d.rows).net,d.closing-d.opening)
    const res = analyze(d)
    assert.deepEqual(res.excluded.map(r=>r.reason),['同名划转','同名划转'])
    assert.equal(sum(res.kept).b,40000)
    assert.equal(sum(res.kept).net+sum(res.excluded).net,sum(d.rows).net)
  })
}

test('缺页、重复页、余额差一分、无文本均拒绝',async()=>{
  const [p1,p2]=await extractPages(0)
  assert.throws(()=>readBank([p1]),/页码/)
  assert.throws(()=>readBank([p1,p1]),/页码/)
  assert.throws(()=>readBank([[]]),/文字/)
  p1.find(t=>t[2]==='10300.00')[2]='10300.01'
  assert.throws(()=>readBank([p1,p2]),/余额/)
})

test('CSV 支持倒序、带逗号的金额、正负号、收支分列和借贷方向',()=>{
  const examples=[
    '交易日期,交易金额,余额\r\n20260102,-40.01,960.00\r\n20260101,"+1,000.01",1000.01',
    '记账日期,收入,支出,账户余额\n2026/01/01,1000.01,,1000.01\n2026/01/02,,40.01,960',
    '日期,借贷方向,发生额,余额\n2026-01-01,贷,1000.01,1000.01\n2026-01-02,借,40.01,960'
  ]
  for(const text of examples){
    const d=readCSV(text)
    assert.equal(d.periodKnown,false)
    assert.deepEqual(d.rows.map(r=>r.amount),[100001,-4001])
    assert.equal(d.closing,96000)
    assert.equal(d.opening,0)
  }
})

test('CSV 拒绝不同户名、混合账号、外币、无效日期和不明方向',()=>{
  const csv='日期,金额,余额,户名,账号,币种\n20260101,+1,1,甲,000001,CNY\n20260102,-1,0,甲,000001,CNY'
  assert.throws(()=>readCSV(csv.replace('甲','乙')),/户名/)
  assert.throws(()=>readCSV(csv.replace('000001','000002')),/账户/)
  assert.throws(()=>readCSV(csv.replace('CNY','USD')),/人民币/)
  assert.throws(()=>readCSV(csv.replace('20260102','20260229')),/日期/)
  assert.throws(()=>readCSV(csv.replace('+1','1').replace('-1','1')),/收支/)
  assert.throws(()=>readCSV('日期,收入,支出,余额\n20260101,1,1,0'),/歧义/)
})

test('24 小时及正负 1% 均含边界，超一秒、超一分或缺时间不配对',()=>{
  function matches(out, time='09:00:00') {
    const csv=['日期,时间,金额,余额','20260101,09:00:00,+100.00,200.00',
      ['20260102',time,'-'+(out/100).toFixed(2),((20000-out)/100).toFixed(2)].join(',')].join('\n')
    return analyze(readCSV(csv)).groups.length
  }
  assert.equal(matches(9900),1)
  assert.equal(matches(10100),1)
  assert.equal(matches(9899),0)
  assert.equal(matches(10101),0)
  assert.equal(matches(10000,'09:00:01'),0)
  assert.equal(matches(10000,''),0)
})

test('连续同对手转账可合并，每笔最多使用一次，手动恢复优先',()=>{
  const d=readCSV(['日期,时间,金额,余额,摘要,对方户名',
    '20260101,10:00:00,+40,240,转存,甲','20260101,10:01:00,+60,300,转存,甲',
    '20260101,10:02:00,-100,200,转支,乙','20260101,10:03:00,-100,100,转支,丙'].join('\n'))
  const res=analyze(d)
  assert.equal(res.groups.length,1)
  assert.deepEqual(res.excluded.map(x=>x.id),[0,1,2])
  assert.equal(analyze(d,{merge:false}).groups.length,0)
  assert.deepEqual(analyze(d,{},new Map([[2,true]])).kept.map(x=>x.id),[2,3])
})

const sample=['日期,时间,金额,余额,摘要,对方户名,户名,账号,备注,日志号',
  '20260101,09:00:00,+10000,10500,货款,模拟买家,示例户主,0000123456,保密附言,编号ZX18',
  '20260101,10:00:00,-10000,500,贷款还款,测试银企,示例户主,0000123456,,',
  '20260131,09:00:00,+31,531,结息,测试银企,示例户主,0000123456,,',
  '20260301,09:00:00,-100,431,信用卡还款,测试银企,示例户主,0000123456,,'].join('\n')

test('快进快出中的还款保留在原账，还款月均计入空月且排除不完整月',()=>{
  const d=readCSV(sample),res=analyze(d)
  assert.deepEqual(res.excluded.map(r=>r.cat),['经营回款线索','贷款还款线索'])
  const months=period(d,res.kept,res.rs)
  assert.deepEqual(months.map(m=>[m.full,m.rawRepay,m.repay]),[[true,1000000,0],[true,0,0],[false,10000,10000]])
  const q=indicators(months)
  assert.equal(q.n,2)
  assert.equal(q.rawRepay,500000)
  assert.equal(q.repay,0)
  assert.equal(q.median,1550)
  const unfiltered=analyze(d,{fast:false})
  const q2=indicators(period(d,unfiltered.kept,unfiltered.rs))
  assert.equal(q2.rawRepay,q.rawRepay)
  assert.equal(q2.repay,q.rawRepay)
})

test('按日终而非逐笔平均，余额跨空月延续，沿用原账且覆盖首笔前日期',()=>{
  const d=readCSV(sample)
  d.from='2025-12-31'
  const res=analyze(d)
  const months=period(d,res.kept,res.rs)
  assert.deepEqual(months.map(m=>[m.days,m.daily,m.low]),[[1,50000,50000],[31,50100,50000],[28,53100,53100],[1,43100,43100]])
  const b=balanceSummary(months)
  assert.equal(b.days,61)
  assert.equal(b.low,43100)
  assert.equal(b.daily,(50000*31+53100*29+43100)/61)
})

test('原文和脱敏两种视图导出的汇总均隐藏身份信息、账号、附言和日志号',()=>{
  const d=readCSV(sample)
  for(const masked of [false,true]){
    const res=prepare(compute(d,defaults),masked,new Map())
    const months=period(d,res.kept,res.rs)
    const html=reportHTML(d,res,months,'规则 <核对>','工薪客户',new Set([0]))
    assert.doesNotMatch(html,/示例户主|模拟买家|测试银企|0000123456|保密附言|编号ZX18/)
    assert.match(html,/规则 &lt;核对&gt;/)
    assert.match(html,/工薪客户/)
    assert.match(html,/已勾选/)
    assert.match(html,/5,000\.00/)
    assert.match(html,/剔除项中的还款线索/)
    if(masked)assert.ok(res.rs.every(r=>!r.note&&!r.log&&r.peer.startsWith('对手 ')))
  }
  assert.equal(d.rows[0].peer,'模拟买家')
})

test('概览金额与点开的逐笔流水一致，部分恢复后按最终原因剔除',()=>{
  const d=readCSV(sample)
  const cases=[
    [[],[3100,10000,-6900,1000000,1000000]],
    [[[1,true]],[3100,1010000,-1006900,1000000,0]],
    [[[0,true],[2,false]],[1000000,10000,990000,3100,1000000]],
    [[[0,true],[1,true]],[1003100,1010000,-6900,0,0]]
  ]
  for(const [overrides,expected] of cases){
    const res=analyze(d,{},new Map(overrides))
    const {raw,actual,removed,byReason}=cashFlow(res)
    assert.deepEqual([actual.a,actual.b,actual.net,removed.a,removed.b],expected)
    const rows=(mode,way)=>sum(res.rs.filter(r=>matchesEntry(r,mode,way)))
    for(const [mode,summary] of [['已计入',actual],['已剔除',removed]]){
      assert.deepEqual(rows(mode,''),summary)
      assert.equal(rows(mode,'入账').net,summary.a)
      assert.equal(-rows(mode,'支出').net||0,summary.b)
    }
    for(const [name,s] of byReason)assert.deepEqual(rows(name,''),s)
    for(const key of ['a','b','n']){
      assert.equal(removed[key]+actual[key],raw[key])
      assert.equal(byReason.reduce((total,[,s])=>total+s[key],0),removed[key])
    }
  }
})

test('零金额单列，导出报告分别列出剔除收入和剔除支出',()=>{
  const d=readCSV(sample),res=analyze(d,{},new Map([[1,true]]))
  const months=period(d,res.kept,res.rs)
  assert.equal(indicators(months).net,(3100-1000000)/2)
  const html=reportHTML(d,res,months,'模拟规则')
  for(const str of ['实际收入<strong>31.00','实际支出<strong>10,100.00','收支结余<strong>-10,069.00','剔除收入<strong>10,000.00','剔除支出<strong>0.00'])assert.ok(html.includes(str))
  const zero={keep:false,amount:0,label:'手动剔除'}
  assert.ok(matchesEntry(zero,'已剔除','零金额'))
  assert.ok(!matchesEntry(zero,'已剔除','入账')&&!matchesEntry(zero,'已剔除','支出'))
})
