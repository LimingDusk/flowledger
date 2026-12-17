"use strict";
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const money=x=>(x/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const signed=x=>(x>0?'+':'')+money(x)
const style=x=>x>0?'plus':x<0?'minus':''
const td=x=>'<td class="'+style(x)+'">'+signed(x)+'</td>'
const button=(name,act,key='',cls='link')=>'<button class="'+cls+'" data-act="'+act+'" data-key="'+esc(key)+'">'+esc(name)+'</button>'
const badge=(text,ok)=>'<span class="badge '+(ok?'ok':'')+'">'+esc(text)+'</span>'
const tabs=['月度汇总','交易对手','交易摘要','配对复核','流水明细','交易用途']
const keys=['self','allSelf','rev','fast','merge']
const getOptions=()=>Object.fromEntries([...keys.map(k=>[k,$(k).checked]),['hours',+$('hours').value],['tol',+$('tol').value]])
let data,result,monthly,options,manual=new Map(),tab=0,page=0,mode='全部',month='',query='',way='',ordering='时间倒序',groupMode='快进快出',exportRows=[],amountDirection='支出'
// Keep the toolbar accessible without stacking five pages above the detail table.
const panels=[...document.querySelectorAll('[data-view]')]
const viewButtons=[...$('views').querySelectorAll('button')]
function activate(view){
 for(const panel of panels)panel.hidden=panel.id!==view
 for(const b of viewButtons){
  const active=b.dataset.viewId===view
  b.classList.toggle('active',active)
  b.setAttribute('aria-pressed',String(active))
 }
 window.scrollTo(0,0)
}
function choosePane(name){
 $('settings').dataset.pane=name
 for(const b of $('ruleTabs').children){
  b.classList.toggle('active',b.dataset.pane===name)
  b.setAttribute('aria-pressed',String(b.dataset.pane===name))
 }
}
$('ruleTabs').onclick=e=>{
 if(e.target.tagName==='BUTTON'){
  choosePane(e.target.dataset.pane)
  window.scrollTo(0,0)
 }
}
function toggleHeader(show){
 $('actions').hidden=$('viewBar').hidden=!show
 $('clear').hidden=$('replace').hidden=!show||!!sample
}
$('views').onclick=e=>{
 const id=e.target.closest('button')?.dataset.viewId
 if(!id)return
 if(id==='analysis'&&$('analysis').hidden){
  tab=4;resetFilter();draw();$('table').scrollTo(0,0)
 }
 activate(id)
}
const toolbar=document.querySelector('header')
new ResizeObserver(()=>document.documentElement.style.setProperty('--barHeight',toolbar.offsetHeight+'px')).observe(toolbar)
for(const topic of ['banks','formats']){
 $(topic==='banks'?'banksHelp':'formatHelp').onclick=()=>{
  $('help').dataset.topic=topic
  $('helpTitle').textContent=topic==='banks'?'支持的银行':'文件要求'
  $('help').showModal()
  $('help').scrollTop=0
 }
}
for(const dialog of document.querySelectorAll('dialog')){
 dialog.querySelector('.close,#closeHelp,#closeTransaction').onclick=()=>dialog.close()
 dialog.onclick=e=>{
  if(e.target!==dialog)return
  const r=dialog.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
 }
}
document.addEventListener('click',e=>{
 const opener=e.target.closest('[data-open]')
 if(!opener)return
 const dialog=$(opener.dataset.open)
 dialog.showModal();dialog.scrollTop=0
})
function loadData(d){
 data=d;data.detected=d.owner
 data.checks=new Map()
 $('scene').value=$('sceneDefault').value||'通用'
 $('sceneDefault').value='通用'
 drawSceneSegments()
 drawChecklist()
 manual.clear();custom.clear();resetFilter();tab=4;mode='全部';month=query=way='';page=0;groupMode='快进快出'
 $('rules').reset();sync();options=getOptions();render()
 $('start').hidden=true;$('app').hidden=false;$('error').hidden=true
 toggleHeader(true);choosePane('excluded');activate('overview');$('table').scrollTo(0,0)
}
function sync(){
 $('allSelf').disabled=!$('self').checked
 for(let k of ['hours','tol','merge'])$(k).disabled=!$('fast').checked
}
$('self').onchange=$('fast').onchange=sync
$('rules').onsubmit=e=>{e.preventDefault();let old=options,oldOwner=data.owner;options=getOptions();data.owner=clean($('owner').value)||data.detected;page=0;try{render();$('error').hidden=true;activate('overview')}catch(error){options=old;data.owner=oldOwner;render();$('error').textContent=error.message;$('error').hidden=false;window.scrollTo(0,0)}}
$('restoreDefaults').onclick=()=>{$('rules').reset();sync();options=getOptions();manual.clear();custom.clear();data.owner=data.detected;resetFilter();render()}
function groupBy(rows,key){
 const map=new Map()
 for(let r of rows){let k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
 return [...map].map(([name,arr])=>({name,...sum(arr)}))
}
function amountText(text){
 return '<span class="figure"><b style="--digits:'+text.length+'">'+text+'</b></span>'
}
function showCashFlow({raw,actual:s,removed:ex,byReason}){
 const {rs,groups}=result
 const date=data.from+' 至 '+data.to
 $('meta').innerHTML='<span>'+esc(data.bank)+'</span> <span>'+esc(date)+'</span> <span>按当前规则统计（元）</span>'
 const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>'
 const items=[
  ['实际收入',money(s.a),s.inc,'入账','income','M19 5 5 19M17 19H5V7'],
  ['实际支出',money(s.b),s.out,'支出','spend','M5 19 19 5M7 5h12v12'],
  ['收支结余',signed(s.net),s.n,'','net','M4 8h16l-4-4M20 16H4l4 4']
 ]
 const primary=items.map(([name,value,n,dir,cls,shape])=>
  '<button class="total '+cls+'" data-act="amount" data-key="已计入" data-way="'+dir+'">'+
  '<span class="cashLabel">'+icon(shape)+name+'<small class="more">'+(dir?n+' 笔':'收入 − 支出')+'</small></span>'+amountText(value)+'</button>'
 ).join('')
 const deductions=[['剔除收入',money(ex.a),'入账'],['剔除支出',money(ex.b),'支出']].map(([name,value,dir])=>
  '<button data-act="amount" data-key="已剔除" data-way="'+dir+'"><span class="more">'+name+'</span>'+amountText(value)+'</button>'
 ).join('')
 $('cards').innerHTML='<div class="totals">'+primary+'</div><section class="deductions">'+deductions+
  '<button class="reasons" data-jump="settings"><span class="more">剔除明细</span><b>'+ex.n+' 笔</b></button></section>'
 $('source').textContent=data.bank+' · '+date+' · '+data.source+(data.source==='CSV'?'':' · '+data.pages+' 页')+' · '+raw.n+' 笔'
 $('comparison').innerHTML=table(['金额（元）','原始','剔除','实际'],[['收入','a'],['支出','b']].map(([label,k])=>
  '<tr><td>'+label+'</td><td>'+money(raw[k])+'</td><td>'+money(ex[k])+'</td><td><b>'+money(s[k])+'</b></td></tr>').join(''))
 $('removed').textContent='查看全部 '+ex.n+' 笔'
 const cells=(name,v)=>'<span>'+name+'</span><span>'+money(v.a)+'</span><span>'+money(v.b)+'</span>'
 $('breakdown').innerHTML=byReason.length?'<div class="reasonLine small"><span>原因</span><span>剔除收入</span><span>剔除支出</span></div>'+
  byReason.map(([k,v])=>'<button class="reasonLine" data-act="status" data-key="'+k+'">'+cells(k+' <small>'+v.n+' 笔</small>',v)+'</button>').join('')+
  '<div class="reasonLine sum">'+cells('合计（元）',ex)+'</div>':'<p class="small">未剔除交易，全部流水已计入。</p>'
 const unsure=rs.filter(r=>r.unclear&&r.keep).length
 $('review').innerHTML=(unsure?button('同名待核 '+unsure+' 笔','status','同名待核'):'')+
  [...new Set(groups.map(g=>g.kind))].map(k=>button('核对'+k+'配对','review',k)).join('')
}
function render(){
 const o=options
 result=prepare(compute(data,o,manual),$('mask').checked,custom)
 const {rs,kept}=result,flow=cashFlow(result)
 monthly=period(data,kept,rs);refreshMetrics()
 showCashFlow(flow)
 $('summary').textContent=[o.self&&data.owner&&!/[*＊•×]/.test(data.owner)?(o.allSelf?'剔除全部同名交易':'剔除同名划转'):'',o.fast?'快进快出 ≤ '+o.hours+' 小时，差额 ≤ '+o.tol+'%'+(o.merge?'，允许合并':'，仅单笔'):'',o.rev?'抵消冲正':'',custom.size?'手动分类 '+custom.size+' 笔':'',manual.size?'手动调整 '+manual.size+' 笔':''].filter(Boolean).join('　·　')||'全部计入'
 $('manual').innerHTML=manual.size?button('撤销全部手动调整（'+manual.size+' 笔）','undo'):''
 let peak=Math.max(1,...monthly.flatMap(m=>[m.a,m.b]))
 const bar=v=>'<i style="height:'+(v?'max(2px,'+100*v/peak+'%)':'0')+'"></i>'
 $('chart').style.minWidth=Math.max(0,monthly.length*40)+'px'
 $('chart').innerHTML=monthly.map((m,i)=>'<button data-act="month" data-key="'+m.name+'" aria-label="'+m.name+'，收入 '+money(m.a)+'，支出 '+money(m.b)+'，查看明细"><span class="bars">'+bar(m.a)+bar(m.b)+'</span><span class="tick">'+(!i||m.name.endsWith('-01')?m.name.slice(2).replace('-','/'):m.name.slice(5)+'月')+'</span></button>').join('')
 const hint=m=>{$('hint').textContent=m.name+'　收入 '+money(m.a)+'　支出 '+money(m.b)+'　结余 '+signed(m.net)}
 ;[...$('chart').children].forEach((b,i)=>b.onmouseenter=b.onfocus=()=>hint(monthly[i]))
 $('hint').textContent='点月份查看流水'+(monthly.some(m=>!m.full)?' · 首尾月份按实际天数显示':'')
 const missing=rs.filter(r=>!r.time).length
 $('footer').innerHTML='<p>推算期初 '+money(data.opening)+' 元，原账净额 '+signed(flow.raw.net)+' 元。</p>'+
  (missing?'<p>'+missing+' 笔缺少时间，未参与快进快出匹配。</p>':'')+
  (flow.actual.zero?'<p>已计入 '+flow.actual.zero+' 笔零金额交易。</p>':'')+
  (data.source!=='农行专用'?'<p>通用识别处于试用阶段，请核对原件币种、首尾记录、笔数和余额。</p>':'')+
  (!data.periodKnown?'<p>日期按首末交易推算。</p>':'')+
  (missingOwner()?'<p>同名划转未自动匹配。可在“剔除与规则”中补录户名。</p>':'')+
  '<p>'+balanceNote+'</p>'
 draw()
}
const select=(id,arr,val)=>'<select id="'+id+'" aria-label="'+({mode:'计入状态',month:'交易月份',way:'收支方向',ordering:'排序',groupMode:'复核类别',sort:'汇总排序'}[id])+'">'+arr.map(k=>'<option '+(k===val?'selected':'')+'>'+esc(k)+'</option>').join('')+'</select>'
const table=(cols,body,foot='')=>'<table><thead><tr>'+cols.map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody>'+(body||'<tr><td colspan="'+cols.length+'">没有符合条件的记录</td></tr>')+'</tbody>'+foot+'</table>'
function draw(){
 $('tabs').innerHTML=[4,5,0,1,2,3].map(i=>button(i===4?'逐笔流水':tabs[i],'tab',i,i===tab?'active':'')).join('')
 $('table').toggleAttribute('data-rows',tab===4)
 $('table').dataset.tab=tab
 $('pages').innerHTML=''
 if(tab===0)drawMonths()
 else if(tab<3){
  let grouped=groupBy(result.kept,r=>(tab===1?r.peer:r.type)||'未列明')
  grouped.sort((x,y)=>amountDirection==='支出'?y.b-x.b:y.a-x.a)
  $('bar').innerHTML='<span class="small">已计入 · 元</span><div class="flex">'+select('sort',['按支出排序','按入账排序'],'按'+amountDirection+'排序')+button('导出汇总 CSV','summary','','')+'</div>'
  $('sort').onchange=()=>{amountDirection=$('sort').value.slice(1,3);draw()}
  let cols=[['月份','对手信息','交易摘要'][tab],'笔数','入账','支出','净额','明细']
  let tr=(m,foot=false)=>'<tr><td>'+esc(m.name)+'</td><td>'+m.n+'</td><td>'+money(m.a)+'</td><td>'+money(m.b)+'</td>'+td(m.net)+'<td>'+(foot?'':button('查看','category',m.name))+'</td></tr>'
  let total={name:'合计',...sum(result.kept)}
  $('table').innerHTML=table(cols,grouped.map(m=>tr(m)).join(''),'<tfoot>'+tr(total,true)+'</tfoot>')
  exportRows=[cols.slice(0,-1),...grouped.concat(total).map(m=>[m.name,m.n,m.a/100,m.b/100,m.net/100])]
 }else if(tab===3)drawGroups()
 else if(tab===5)drawSignals()
 else listRows()
}
function drawGroups(){
 let list=result.groups.filter(g=>g.kind===groupMode).sort((a,b)=>b.a-a.a)
 $('bar').innerHTML='<div class="flex">'+select('groupMode',['快进快出','冲正'],groupMode)+'<span class="small">'+list.length+' 组</span></div><span class="small">恢复整组会计入组内同名划转</span>'
 $('groupMode').onchange=()=>{groupMode=$('groupMode').value;draw()}
 $('table').innerHTML=table(['配对明细','转入','转出','间隔 / 差额率','状态','操作'],list.map(g=>{
  const n=g.members.filter(r=>r.keep).length,dt=Math.floor(g.dt/3600)+'时 '+Math.floor(g.dt%3600/60)+'分 '+g.dt%60+'秒'
  const status=badge(n?(n===g.n?'已计入':'部分计入'):'已剔除',n>0)
  const self=g.members.some(r=>r.self)?'<br><small>含同名划转</small>':''
  return '<tr><td>'+button('#'+g.no+' · '+g.n+' 笔','groupdetail',g.no)+self+'</td><td>'+money(g.a)+'</td><td>'+money(g.b)+'</td><td>'+dt+'<br>'+ (Math.abs(g.net)*100/g.a).toFixed(3)+'%</td><td>'+status+'</td><td>'+button(n?'整组剔除':'恢复整组','group',g.no)+'</td></tr>'
 }).join(''))
}
let exact=null
function openFilters(){
 const modes=['全部','已计入','已剔除','同名划转','快进快出','冲正','同名待核','手动剔除','手动计入']
 $('filters').innerHTML='<label>计入状态'+select('mode',modes,mode)+'</label><label>月份'+select('month',['全部月份',...monthly.map(m=>m.name)],month||'全部月份')+'</label>'+
  '<label>方向'+select('way',['全部方向','入账','支出','零金额'],way||'全部方向')+'</label><label>排序'+select('ordering',['时间倒序','时间正序','金额绝对值降序'],ordering)+'</label>'+
  '<label>搜索<input id="search" type="search" placeholder="对手、摘要或用途" value="'+esc(query)+'"></label>'+(exact?badge('范围 · '+exact.value,false):'')
 $('filterPanel').showModal();$('filterPanel').scrollTop=0
}
$('filterForm').onsubmit=e=>{
 e.preventDefault()
 mode=$('mode').value;month=$('month').selectedIndex?$('month').value:'';way=$('way').selectedIndex?$('way').value:''
 ordering=$('ordering').value;query=$('search').value.trim();page=0
 $('filterPanel').close();listRows();$('table').scrollTo(0,0)
}
$('resetList').onclick=()=>{resetFilter();$('filterPanel').close();listRows();$('table').scrollTo(0,0)}
$('filterPanel').onclose=()=>{$('filters').textContent=''}
function listRows(){
 let list=result.rs.filter(r=>{
  if(exact?.key==='focus'){
   if(!focusMap[exact.value](r))return false
  }else if(exact&&(exact.key==='group'?('#'+r.group?.no)!==exact.value:(r[exact.key]||'未列明')!==exact.value))return false
  if(month&&!r.date.startsWith(month))return false
  if(!matchesEntry(r,mode,way))return false
  return !query||[r.peer,r.type,r.note,r.channel,r.log,r.cat].join(' ').toLowerCase().includes(query.toLowerCase())
 })
 if(ordering==='时间倒序')list.reverse()
 if(ordering==='金额绝对值降序')list.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
 const s=sum(list),limit=30,pages=Math.max(1,Math.ceil(list.length/limit))
 page=Math.min(page,pages-1)
 const scope=[mode==='全部'?'':mode,way==='入账'?'收入':way,month,exact?.value,query&&'“'+query+'”'].filter(Boolean).join(' · ')
 const totals=[(!way||way==='入账')&&'收入 '+money(s.a),(!way||way==='支出')&&'支出 '+money(s.b)].filter(Boolean).join('　')
 $('bar').innerHTML='<div class="listScope"><strong>'+esc(scope||'全部流水')+' · '+s.n+' 笔</strong><small>'+totals+'</small></div>'+
  '<div class="flex">'+(scope||ordering!=='时间倒序'?button('重置','filterreset'):'')+button('筛选','filter','','')+button($('mask').checked?'导出列表':'导出原文','filtered','','')+'</div>'
 $('table').innerHTML=table(['时间 / 详情','交易对手','金额（元）','用途','状态','操作'],list.slice(page*limit,(page+1)*limit).map(r=>
  '<tr><td><button class="link timestamp" data-act="transaction" data-key="'+r.id+'" aria-label="查看 '+esc(r.date+' '+r.time)+' 交易详情">'+esc(r.date)+' <span>'+esc(r.time)+'</span></button></td>'+
  '<td>'+esc(r.peer||'—')+(r.self||r.unclear?'<br><small>'+(r.self?'同名划转':'对手同名')+'</small>':'')+'</td>'+td(r.amount)+
  '<td>'+classMenu(r)+'</td><td>'+badge(r.label,r.keep)+(r.group?'<br><small>'+esc(r.group.kind)+' #'+r.group.no+'</small>':'')+'</td><td>'+button(r.keep?'剔除':'计入','toggle',r.id)+'</td></tr>').join(''))
 $('pages').innerHTML=pages>1?'<span class="small">第 '+(page+1)+' / '+pages+' 页</span><div class="flex">'+(page?button('上一页','prev'):'')+(page<pages-1?button('下一页','next'):'')+'</div>':''
 exportRows=detailsCSV(list)
}
// The narrow table keeps its primary actions in view. A row opens the remaining fields.
function showTransaction(row){
 const fields=[
  ['交易时间',row.date+' '+row.time],['对手信息',row.peer],['交易金额',signed(row.amount)],
  ['本次余额',money(row.bal)],['用途',row.cat],['计入状态',row.label],['摘要',row.type],
  ['渠道',row.channel],['附言',row.note],['日志号',row.log],
  ['来源',(data.source==='CSV'?'CSV':'第 '+row.page+' 页')+' · 第 '+row.line+' 行']
 ]
 $('transactionInfo').innerHTML=fields.map(([key,val])=>'<dt>'+key+'</dt><dd>'+(key==='用途'?classMenu(row):esc(val||'—'))+'</dd>').join('')
 $('transaction').showModal()
 $('transaction').scrollTop=0
}
$('transaction').onclose=()=>{$('transactionInfo').textContent=''}
function detailsCSV(rows){
 return [['日期','时间','分类','初始分类','摘要','金额（元）','余额（元）','对手信息','渠道','附言','日志号','原页','页内行','是否计入','最终分类','自动分类','同名划转命中','配对编号','当前规则'],...rows.map(r=>[r.date,r.time,r.cat,r.initial,r.type,r.amount/100,r.bal/100,r.peer,r.channel,r.note,r.log,r.page,r.line,r.keep?'是':'否',r.label,r.reason,r.self?'是':'否',r.group?.no||'',$('summary').textContent])]
}
function download(name,rows){
 const field=x=>typeof x==='number'?String(x):'"'+(/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(x)&&x!=='--'?"'":'')+String(x).replaceAll('"','""')+'"'
 let url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(field).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 let a=document.createElement('a');a.href=url;a.download=name+(data?'_'+data.from+'_'+data.to:'')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
$('export').onclick=()=>{$('exports').close();download('全量流水及剔除原因',detailsCSV(result.rs))}
function resetFilter(){page=0;mode='全部';month=way=query='';ordering='时间倒序';exact=null}
function override(r,keep){if(r.auto===keep)manual.delete(r.id);else manual.set(r.id,keep)}
$('app').onclick=e=>{
 const jump=e.target.closest('[data-jump]')
 if(jump){
  if(jump.dataset.jump==='settings')choosePane('excluded')
  return activate(jump.dataset.jump)
 }
 let el=e.target.closest('[data-act]');if(!el)return
 let {act,key}=el.dataset
 if(act==='summary'||act==='filtered')return download(tabs[tab],exportRows)
 if(act==='monthStats')return showMonth(+key)
 if(act==='filter')return openFilters()
 if(act==='transaction')return showTransaction(result.rs[+key])
 if(act==='toggle'){let r=result.rs[+key];override(r,!r.keep);render();return}
 if(act==='group'){
  let g=result.groups[+key-1],keep=!g.members.some(r=>r.keep)
  g.members.forEach(r=>override(r,keep));render();return
 }
 if(act==='undo'){manual.clear();render();return}
 if(act==='tab'){tab=+key;resetFilter()}
 else if(act==='review'){groupMode=key;tab=3}
 else if(act==='prev')page--
 else if(act==='next')page++
 else{
  resetFilter()
  if(act==='amount'){mode=key;way=el.dataset.way}
  if(act==='month'){month=key;mode='已计入';$('monthStats').close()}
  if(act==='status')mode=key
  if(act==='purpose')exact={key:'cat',value:key}
  if(act==='focus'){exact={key:'focus',value:key};ordering='金额绝对值降序'}
  if(act==='category'){exact={key:tab===1?'peer':'type',value:key};mode='已计入'}
  if(act==='groupdetail')exact={key:'group',value:'#'+key}
  tab=4
 }
 draw();activate('analysis');$('table').scrollTo(0,0)
}
const custom=new Map()
function drawSignals(){
 let arr=signals(result)
 $('bar').innerHTML='<span class="small">原始金额含已剔除项 · 元</span>'+button('导出用途汇总','summary','','')
 let cols=['交易用途','原始笔数','原始净额','计入笔数','计入净额','明细']
 $('table').innerHTML=table(cols,arr.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+c.nAll+'</td>'+td(c.value)+'<td>'+c.n+'</td>'+td(c.net)+'<td>'+button('查看','purpose',c.name)+'</td></tr>').join(''))
 exportRows=[cols.slice(0,-1),...arr.map(c=>[c.name,c.nAll,c.value/100,c.n,c.net/100])]
}
function classMenu(r){
 let cats=categories.slice(...(r.amount>0?[0,7]:r.amount<0?[7,16]:[16,17]))
 return '<select class="cat" aria-label="修改用途" data-id="'+r.id+'">'+cats.map(k=>'<option '+(k===r.cat?'selected':'')+'>'+k+'</option>').join('')+'</select>'+(r.cat!==r.initial?'<br><small>原分类 · '+r.initial+'</small>':'')
}
$('transactionInfo').onchange=$('table').onchange=e=>{
 if(!e.target.matches('select.cat'))return
 let r=result.rs[+e.target.dataset.id]
 if(e.target.value===r.initial)custom.delete(r.id)
 else custom.set(r.id,e.target.value)
 render()
 if($('transaction').open)e.target.parentElement.innerHTML=classMenu(result.rs[r.id])
}
$('mask').onchange=()=>{resetFilter();render()}
$('report').onclick=()=>{
 $('exports').close()
 let html=reportHTML(data,result,monthly,$('summary').textContent,$('scene').value||'通用',checkedItems())
 let url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
 let a=document.createElement('a');a.href=url;a.download='贷前流水脱敏汇总_'+data.from+'_'+data.to+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function missingOwner(){return !data.owner||/[*＊•×]/.test(data.owner)}
function refreshMetrics(){
 const q=indicators(monthly)
 $('metricsTitle').textContent=q.n?q.n+' 个完整月 · 元':'无完整月份'
 $('monthRange').textContent=q.range+' · 元'
 $('averages').innerHTML=[['月均收入',q.a,'plus'],['月均支出',q.b,'minus'],['月均结余',q.net,'']].map(([label,value,cls])=>
  '<div>'+label+'<div class="'+cls+'">'+amountText(q.n?money(value):'—')+'</div></div>').join('')
 const fields=features(monthly,q)
 const metric=([title,x])=>'<div>'+title+'<b>'+x+'</b></div>'
 $('features').innerHTML=[6,7,1,3,4,5].map(i=>metric(fields[i])).join('')
 const bal=balanceSummary(monthly)
 $('balances').innerHTML=[['日均余额',money(bal.daily)],['期末余额',money(data.closing)],['最低日终余额',money(bal.low)],['账单天数',bal.days+' 天']].map(metric).join('')
 const review=priorities(result)
 $('priorityCount').textContent=review.length?review.length+' 项 · 可能重叠':''
 $('priority').innerHTML=review.map(({label,text})=>'<button data-act="focus" data-key="'+esc(label)+'"><strong>'+esc(label)+'</strong><span>'+esc(text)+'</span></button>').join('')||'<p class="small">未发现预设线索，请按清单核对原件。</p>'
 $('verify').textContent=data.rows.length===1?'仅一笔，无法交叉核对':'逐笔余额一致'
 $('verify').classList.toggle('ok',data.rows.length>1)
 $('warn').textContent=[data.source!=='农行专用'?'通用识别，请核对原件':'',missingOwner()?'缺户名，未匹配同名划转':'',!data.periodKnown?'账期为推算值':'',data.rows.length===1?'仅一笔，无法核对余额':''].filter(Boolean).join(' · ')
 $('warn').hidden=!$('warn').textContent
 $('advanced').querySelector('summary').textContent=missingOwner()?'补录户名及更多设置':'更多设置'
 $('explain').textContent=explanation+caveat
 const masked=$('mask').checked
 $('actions').classList.toggle('unmasked',!masked)
 $('export').innerHTML=(masked?'脱敏明细':'原文明细')+'<small>CSV · 全部流水和剔除原因</small>'
}

function monthTotals(){
 return {
  name:'合计',...sum(result.kept),
  rawRepay:sum(result.rs.filter(isRepayment)).b,
  repay:sum(result.kept.filter(isRepayment)).b,
  daily:balanceSummary(monthly).daily
 }
}
function drawMonths(){
 const cols=['月份','计入笔数','入账','支出','净额','原账疑似还款','筛后疑似还款','原账日均余额','完整月']
 const total=monthTotals()
 function line(m,index){
  const month=m===total?'合计':button(m.name+(m.full?'':' *'),'month',m.name)
  return '<tr><td>'+month+'</td><td>'+m.n+'</td><td>'+money(m.a)+'</td><td>'+money(m.b)+'</td>'+td(m.net)+'<td>'+button('详情','monthStats',index)+'</td></tr>'
 }
 const partial=monthly.some(m=>!m.full)
 $('bar').innerHTML='<span class="small">已计入收支 · 元'+(partial?'　* 未满整月':'')+'</span>'+button('导出月度汇总','summary','','')
 $('table').innerHTML=table(['月份','笔数','收入','支出','结余','还款与余额'],monthly.map(line).join(''),'<tfoot>'+line(total,-1)+'</tfoot>')
 exportRows=[cols,...monthly.concat(total).map(m=>[m.name,m.n,m.a/100,m.b/100,m.net/100,m.rawRepay/100,m.repay/100,(m.daily/100).toFixed(2),m===total?'':m.full?'是':'否'])]
}
function showMonth(index){
 const m=monthly[index]
 const {rawRepay,repay,daily,n}=m||monthTotals()
 $('monthTitle').textContent=(m?m.name:'全期')+' · 已计入 '+n+' 笔'
 $('monthFields').innerHTML=[['原账疑似还款',rawRepay],['计入疑似还款',repay],['原账日均余额',daily]].map(([label,value])=>'<div class="row"><span>'+label+'</span><b>'+money(value)+' 元</b></div>').join('')+
  (m?button('查看本月流水','month',m.name):'')
 $('monthStats').showModal()
}
function checkedItems(){
 const scene=$('scene').value||'通用'
 if(!data.checks.has(scene))data.checks.set(scene,new Set())
 return data.checks.get(scene)
}
function drawChecklist(){
 const scene=$('scene').value||'通用',checked=checkedItems()
 $('checklist').innerHTML=profiles[scene].map((item,i)=>'<label><input type="checkbox" data-idx="'+i+'" '+(checked.has(i)?'checked':'')+'>'+esc(item)+'</label>').join('')
 $('checkCount').textContent=checked.size+' / '+profiles[scene].length
}
$('sceneDefault').innerHTML=$('scene').innerHTML=Object.keys(profiles).map(name=>'<option>'+name+'</option>').join('')
$('scene').onchange=drawChecklist
$('checklist').onchange=e=>{
 const checked=checkedItems(),i=Number(e.target.dataset.idx)
 if(e.target.checked)checked.add(i)
 else checked.delete(i)
 $('checkCount').textContent=checked.size+' / '+profiles[$('scene').value||'通用'].length
}

// The native picker and desktop segmented control share one selection.
function drawSceneSegments(){
 const current=$('sceneDefault').value||'通用'
 $('sceneSegments').innerHTML=Object.keys(profiles).map(name=>
  '<button type="button" data-scene="'+esc(name)+'" aria-pressed="'+(current===name)+'" class="'+(current===name?'active':'')+'">'+esc(name)+'</button>'
 ).join('')
}
$('sceneSegments').onclick=e=>{
 const name=e.target.dataset.scene
 if(!name)return
 $('sceneDefault').value=name
 drawSceneSegments()
 $('sceneSegments').querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
$('sceneDefault').onchange=drawSceneSegments
drawSceneSegments()
