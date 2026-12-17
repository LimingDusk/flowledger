"use strict";
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const money=x=>(x/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const signed=x=>(x>0?'+':'')+money(x)
const style=x=>x>0?'plus':x<0?'minus':''
const td=x=>'<td class="'+style(x)+'">'+signed(x)+'</td>'
const button=(name,act,key='',cls='link')=>'<button class="'+cls+'" data-act="'+act+'" data-key="'+esc(key)+'">'+esc(name)+'</button>'
const badge=(text,ok)=>'<span class="badge '+(ok?'ok':'')+'">'+esc(text)+'</span>'
const linkRow=(name,value,act,key)=>'<div class="row">'+button(name,act,key)+'<span>'+value+'</span></div>'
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
 if(id==='analysis'&&tab!==4){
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
$('closeHelp').onclick=()=>$('help').close()
$('help').onclick=e=>{
 if(e.target!==$('help'))return
 const r=$('help').getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('help').close()
}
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
function render(){
 const o=options
 result=prepare(compute(data,o,manual),$('mask').checked,custom)
 const {rs,groups,kept,excluded}=result,raw=sum(rs),s=sum(kept),ex=sum(excluded)
 monthly=period(data,kept,rs);refreshMetrics()
 $('meta').textContent=data.bank+' · '+data.source+'　'+data.from+' 至 '+data.to+'　'+(data.source==='CSV'?'':data.pages+' 页 · ')+rs.length+' 笔'
 const icon=(shape,colour='')=>'<span class="glyph '+colour+'" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="'+shape+'"/></svg></span>'
 $('cards').innerHTML='<section><h3>'+icon('M4 8h16l-4-4M20 16H4l4 4')+'筛选后净额<small>元</small></h3><div class="big">'+signed(s.net)+'</div><small>原始净额　'+signed(raw.net)+'</small></section>'+
 ['入账','支出'].map((name,i)=>'<section><h3>'+icon(i?'M5 19 19 5M7 5h12v12':'M19 5 5 19M17 19H5V7',i?'orange':'green')+'筛选后'+name+'<small>'+(i?s.out:s.inc)+' 笔</small></h3><div class="big '+(i?'minus':'plus')+'">'+money(i?s.b:s.a)+'</div><small>原始'+name+'　'+money(i?raw.b:raw.a)+'</small></section>').join('')
 $('summary').textContent=[o.self&&data.owner&&!/[*＊•×]/.test(data.owner)?(o.allSelf?'剔除全部同名交易':'剔除同名划转'):'',o.fast?'快进快出 ≤ '+o.hours+' 小时，差额 ≤ '+o.tol+'%'+(o.merge?'，允许合并':'，仅单笔'):'',o.rev?'抵消冲正':'',custom.size?'手动分类 '+custom.size+' 笔':'',manual.size?'手动调整 '+manual.size+' 笔':''].filter(Boolean).join('　·　')||'全部计入'
 $('manual').innerHTML=manual.size?button('撤销全部手动调整（'+manual.size+' 笔）','undo'):''
 $('removed').textContent='共剔除 '+ex.n+' 笔 · 计入 '+s.n+' 笔'
 $('breakdown').innerHTML=['同名划转','快进快出','冲正','手动剔除'].map(k=>{
  let v=excluded.filter(r=>r.label===k)
  if(!v.length&&k==='手动剔除')return ''
  let count=new Set(v.map(r=>r.group?.no).filter(Boolean)).size
  return linkRow(k+(count?' · '+count+' 组':''),v.length+' 笔',k==='冲正'||k==='快进快出'?'review':'status',k)
 }).join('')+'<div class="row small"><span>剔除入账</span><b>'+money(ex.a)+'</b></div><div class="row small"><span>剔除支出</span><b>'+money(ex.b)+'</b></div>'
 let unsure=rs.filter(r=>r.unclear&&r.keep).length
 $('review').innerHTML=unsure?button('查看仍计入的 '+unsure+' 笔同名交易 →','status','同名待核'):'按最终分类计数，每笔仅计算一次。'
 let peak=Math.max(1,...monthly.flatMap(m=>[m.a,m.b]))
 $('chart').style.minWidth=Math.max(0,monthly.length*40)+'px'
 $('chart').innerHTML=monthly.map((m,i)=>'<button data-act="month" data-key="'+m.name+'" aria-label="'+m.name+'，查看明细"><span class="bars"><i style="height:'+100*m.a/peak+'%"></i><i style="height:'+100*m.b/peak+'%"></i></span><span class="tick">'+(!i||m.name.endsWith('-01')?m.name.slice(2).replace('-','/'):m.name.slice(5)+'月')+'</span></button>').join('')
 const hint=m=>{$('hint').textContent=m.name+'　入账 '+money(m.a)+'　支出 '+money(m.b)+'　净额 '+signed(m.net)}
 ;[...$('chart').children].forEach((b,i)=>b.onmouseenter=b.onfocus=()=>hint(monthly[i]))
 $('hint').textContent='选择月份查看对应流水。首尾月份按账单实际日期统计。'
 $('footer').innerHTML='<p>原始账目核对　推算期初 '+money(data.opening)+' ＋ 入账 '+money(raw.a)+' − 支出 '+money(raw.b)+' ＝ 期末 '+money(data.closing)+' 元。</p><p>全期有 '+rs.filter(r=>!r.time).length+' 笔缺少交易时间，未参与快进快出匹配。计入记录含 '+s.zero+' 笔零金额交易。筛选后净额仅反映所选流水，不代表账户余额变化或利润。</p><p>'+(sample?'本报告内含个人交易明细，请妥善保管。':'文件仅在当前页面解析。')+' 手动调整在刷新后清除，请及时导出明细。</p>'
 draw()
}
const select=(id,arr,val)=>'<select id="'+id+'" aria-label="'+({mode:'计入状态',month:'交易月份',way:'收支方向',ordering:'排序',groupMode:'复核类别',sort:'汇总排序'}[id])+'">'+arr.map(k=>'<option '+(k===val?'selected':'')+'>'+esc(k)+'</option>').join('')+'</select>'
const table=(cols,body,foot='')=>'<table><thead><tr>'+cols.map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody>'+(body||'<tr><td colspan="'+cols.length+'">没有符合条件的记录</td></tr>')+'</tbody>'+foot+'</table>'
function draw(){
 $('tabs').innerHTML=[4,5,0,1,2,3].map(i=>button(i===4?'逐笔流水':tabs[i],'tab',i,i===tab?'active':'')).join('')
 $('table').toggleAttribute('data-rows',tab===4)
 $('filters').innerHTML=$('pages').innerHTML=''
 if(tab===0)drawMonths()
 else if(tab<3){
  let grouped=groupBy(result.kept,r=>(tab===1?r.peer:r.type)||'未列明')
  if(tab)grouped.sort((x,y)=>amountDirection==='支出'?y.b-x.b:y.a-x.a)
  $('bar').innerHTML='<span class="small">仅统计计入的交易 · 单位为元</span><div class="flex">'+(tab?select('sort',['按支出排序','按入账排序'],'按'+amountDirection+'排序'):'')+button('导出汇总 CSV','summary','','')+'</div>'
  if(tab)$('sort').onchange=()=>{amountDirection=$('sort').value.slice(1,3);draw()}
  let cols=[['月份','对手信息','交易摘要'][tab],'笔数','入账','支出','净额','明细']
  let tr=(m,foot=false)=>'<tr><td>'+esc(m.name)+'</td><td>'+m.n+'</td><td>'+money(m.a)+'</td><td>'+money(m.b)+'</td>'+td(m.net)+'<td>'+(foot?'':button('查看',tab?'category':'month',m.name))+'</td></tr>'
  let total={name:'合计',...sum(result.kept)}
  $('table').innerHTML=table(cols,grouped.map(m=>tr(m)).join(''),'<tfoot>'+tr(total,true)+'</tfoot>')
  exportRows=[cols.slice(0,-1),...grouped.concat(total).map(m=>[m.name,m.n,m.a/100,m.b/100,m.net/100])]
 }else if(tab===3)drawGroups()
 else if(tab===5)drawSignals()
 else drawRows()
}
function drawGroups(){
 let list=result.groups.filter(g=>g.kind===groupMode).sort((a,b)=>b.a-a.a)
 $('bar').innerHTML='<div class="flex">'+select('groupMode',['快进快出','冲正'],groupMode)+'<span class="small">'+list.length+' 组 · 按总入账额降序 · 同名划转已标注</span></div><span class="small">恢复整组将同时计入组内的同名划转</span>'
 $('groupMode').onchange=()=>{groupMode=$('groupMode').value;draw()}
 const leg=(g,fn)=>g.members.map(r=>'<div class="leg">'+fn(r)+'</div>').join('')
 $('table').innerHTML=table(['编号','日期与时间','摘要 / 对手','金额（元）','跨度 / 差额率','状态','操作'],list.map(g=>{
  let n=g.members.filter(r=>r.keep).length
  return '<tr><td>#'+g.no+'</td><td>'+leg(g,r=>r.date+' '+r.time)+'</td><td>'+leg(g,r=>esc(r.type+' · '+r.peer)+(r.self?'（同名划转）':''))+'</td><td>'+leg(g,r=>'<span class="'+style(r.amount)+'">'+signed(r.amount)+'</span>')+'</td><td>'+Math.floor(g.dt/3600)+'时 '+Math.floor(g.dt%3600/60)+'分 '+g.dt%60+'秒<br>'+ (Math.abs(g.net)*100/g.a).toFixed(3)+'%</td><td>'+badge(n?(n===g.n?'已计入':'部分计入'):'已剔除',n>0)+'</td><td>'+button(n?'整组剔除':'恢复整组','group',g.no)+'<br>'+button('查看明细','groupdetail',g.no)+'</td></tr>'
 }).join(''))
}
let exact=null
function drawRows(){
 const modes=['全部','已计入','已剔除','同名划转','快进快出','冲正','同名待核','手动剔除','手动计入']
 $('filters').innerHTML=select('mode',modes,mode)+select('month',['全部月份',...monthly.map(m=>m.name)],month||'全部月份')+select('way',['全部方向','入账','支出','零金额'],way||'全部方向')+select('ordering',['时间倒序','时间正序','金额绝对值降序'],ordering)+'<input id="search" type="search" placeholder="搜索对手、摘要或用途" value="'+esc(query)+'">'+button('重置','filterreset')+(exact?badge('限定 '+exact.value,false):'')
 for(let k of ['mode','month','way','ordering'])$(k).onchange=()=>{
   mode=$('mode').value;month=$('month').selectedIndex?$('month').value:'';way=$('way').selectedIndex?$('way').value:'';ordering=$('ordering').value;page=0;listRows()
 }
 $('search').oninput=()=>{query=$('search').value;page=0;listRows()}
 listRows()
}
function listRows(){
 let list=result.rs.filter(r=>{
  if(exact?.key==='focus'){
   if(!focusMap[exact.value](r))return false
  }else if(exact&&(exact.key==='group'?('#'+r.group?.no)!==exact.value:(r[exact.key]||'未列明')!==exact.value))return false
  if(month&&!r.date.startsWith(month))return false
  if(way&&(way==='入账'?r.amount<=0:way==='支出'?r.amount>=0:r.amount!==0))return false
  if(![r.peer,r.type,r.note,r.channel,r.log,r.cat].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return false
  return mode==='全部'||(mode==='已计入'?r.keep:mode==='已剔除'?!r.keep:mode==='同名待核'?r.unclear&&r.keep:r.label===mode)
 })
 if(ordering==='时间倒序')list.reverse()
 if(ordering==='金额绝对值降序')list.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
 const s=sum(list),limit=30,pages=Math.max(1,Math.ceil(list.length/limit))
 page=Math.min(page,pages-1)
 $('bar').innerHTML='<span class="small">当前列表 '+s.n+' 笔（含所选剔除项）　入账 '+money(s.a)+'　支出 '+money(s.b)+'　净额 '+signed(s.net)+'</span>'+button('导出当前列表','filtered','','')
 $('table').innerHTML=table(['时间 / 详情','对手信息','交易金额','用途（可改）','状态','操作','本次余额','摘要 / 渠道','附言'],list.slice(page*limit,(page+1)*limit).map(r=>'<tr><td><button class="link timestamp" data-act="transaction" data-key="'+r.id+'" aria-label="查看 '+esc(r.date+' '+r.time)+' 交易详情">'+esc(r.date)+' <span>'+esc(r.time)+'</span></button><small>'+(data.source==='CSV'?'CSV':'第 '+r.page+' 页')+' · 第 '+r.line+' 行</small></td><td>'+esc(r.peer||'—')+'<br><small>'+(r.self?'同名划转':r.unclear?'对手同名':'')+'</small></td>'+td(r.amount)+'<td>'+classMenu(r)+'</td><td>'+badge(r.label,r.keep)+(r.group?'<br><small>'+esc(r.group.kind)+' #'+r.group.no+'</small>':'')+'</td><td>'+button(r.keep?'剔除':'计入','toggle',r.id)+'</td><td>'+money(r.bal)+'</td><td>'+esc(r.type)+'<br><small>'+esc(r.channel)+'</small></td><td class="note left">'+esc(r.note||'—')+'</td></tr>').join(''))
 $('pages').innerHTML='<span class="small">第 '+(page+1)+' / '+pages+' 页</span><div class="flex">'+(page?button('上一页','prev'):'')+(page<pages-1?button('下一页','next'):'')+'</div>'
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
 $('transactionInfo').innerHTML=fields.map(([key,val])=>'<dt>'+key+'</dt><dd>'+esc(val||'—')+'</dd>').join('')
 $('transaction').showModal()
 $('transaction').scrollTop=0
}
$('closeTransaction').onclick=()=>$('transaction').close()
$('transaction').onclose=()=>{$('transactionInfo').textContent=''}
function detailsCSV(rows){
 return [['日期','时间','分类','初始分类','摘要','金额（元）','余额（元）','对手信息','渠道','附言','日志号','原页','页内行','是否计入','最终分类','自动分类','同名划转命中','配对编号','当前规则'],...rows.map(r=>[r.date,r.time,r.cat,r.initial,r.type,r.amount/100,r.bal/100,r.peer,r.channel,r.note,r.log,r.page,r.line,r.keep?'是':'否',r.label,r.reason,r.self?'是':'否',r.group?.no||'',$('summary').textContent])]
}
function download(name,rows){
 const field=x=>typeof x==='number'?String(x):'"'+(/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(x)&&x!=='--'?"'":'')+String(x).replaceAll('"','""')+'"'
 let url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(field).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
 let a=document.createElement('a');a.href=url;a.download=name+(data?'_'+data.from+'_'+data.to:'')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
$('export').onclick=()=>download('全量流水及剔除原因',detailsCSV(result.rs))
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
  if(act==='month'){month=key;mode='已计入'}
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
 $('bar').innerHTML='<span class="small">原始金额包含已剔除项。点击查看，在明细中可更改分类。</span>'+button('导出用途汇总','summary','','')
 let cols=['交易用途','原始笔数','原始净额','计入笔数','计入净额','明细']
 $('table').innerHTML=table(cols,arr.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+c.nAll+'</td>'+td(c.value)+'<td>'+c.n+'</td>'+td(c.net)+'<td>'+button('查看','purpose',c.name)+'</td></tr>').join(''))
 exportRows=[cols.slice(0,-1),...arr.map(c=>[c.name,c.nAll,c.value/100,c.n,c.net/100])]
}
function classMenu(r){
 let cats=categories.slice(...(r.amount>0?[0,7]:r.amount<0?[7,16]:[16,17]))
 return '<select class="cat" aria-label="修改用途" data-id="'+r.id+'">'+cats.map(k=>'<option '+(k===r.cat?'selected':'')+'>'+k+'</option>').join('')+'</select>'+(r.cat!==r.initial?'<br><small>原分类 · '+r.initial+'</small>':'')
}
$('table').onchange=e=>{
 if(!e.target.matches('select.cat'))return
 let r=result.rs[+e.target.dataset.id]
 if(e.target.value===r.initial)custom.delete(r.id)
 else custom.set(r.id,e.target.value)
 render()
}
$('mask').onchange=()=>{resetFilter();render()}
$('report').onclick=()=>{
 let html=reportHTML(data,result,monthly,$('summary').textContent,$('scene').value||'通用',checkedItems())
 let url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
 let a=document.createElement('a');a.href=url;a.download='贷前流水脱敏汇总_'+data.from+'_'+data.to+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function refreshMetrics(){
 let q=indicators(monthly)
 $('features').innerHTML=features(monthly).map(([title,x])=>'<div>'+title+'<b>'+x+'</b></div>').join('')
 $('metricsTitle').textContent=q.range+' · '+q.n+' 个完整自然月 · 人民币元'
 const bal=balanceSummary(monthly)
 $('balances').innerHTML=[['原账覆盖天数',bal.days+' 天'],['原账日均余额',money(bal.daily)],['原账最低日终余额',money(bal.low)],['原账期末余额',money(data.closing)]].map(([title,x])=>'<div>'+title+'<b>'+x+'</b></div>').join('')
 const review=priorities(result)
 $('priority').innerHTML=review.map(({label,text})=>'<button data-act="focus" data-key="'+esc(label)+'"><strong>'+esc(label)+'</strong><span>'+esc(text)+'</span></button>').join('')||'<p class="small">未命中预设线索。请对照原件和核对清单继续检查。</p>'
 $('verify').textContent=data.rows.length===1?'仅一笔，无法交叉核对':'✓ 逐笔余额核对通过'
 $('warn').textContent=[data.source!=='农行专用'?'通用识别试用，请对照原件核对币种、首尾记录、笔数及余额。':'',(!data.owner||/[*＊•×]/.test(data.owner))?'未识别完整户名。同名划转暂不匹配，可在统计规则中补录。':'',!data.periodKnown?'期间按首末交易推定。':'',!$('mask').checked?'当前显示原文，CSV 也将含原始交易信息。':''].filter(Boolean).join(' ')
 $('warn').hidden=!$('warn').textContent
 $('explain').textContent=explanation+balanceNote+caveat
 $('export').textContent=$('mask').checked?'导出脱敏明细 CSV':'导出原文明细 CSV'
}



function drawMonths(){
 const cols=['月份','计入笔数','入账','支出','净额','原账疑似还款','筛后疑似还款','原账日均余额','查看']
 const total={
  name:'合计',...sum(result.kept),
  rawRepay:sum(result.rs.filter(isRepayment)).b,
  repay:sum(result.kept.filter(isRepayment)).b,
  daily:balanceSummary(monthly).daily
 }
 function line(m){
  return '<tr><td>'+m.name+(m.full===false?' *':'')+'</td><td>'+m.n+'</td><td>'+money(m.a)+'</td><td>'+money(m.b)+'</td>'+td(m.net)+'<td>'+money(m.rawRepay)+'</td><td>'+money(m.repay)+'</td><td>'+money(m.daily)+'</td><td>'+(m===total?'':button('明细','month',m.name))+'</td></tr>'
 }
 $('bar').innerHTML='<span class="small">收支按筛选后统计。* 为不完整月，合计行的日均余额按全期天数加权。单位为元。</span>'+button('导出月度汇总','summary','','')
 $('table').innerHTML=table(cols,monthly.map(line).join(''),'<tfoot>'+line(total)+'</tfoot>')
 exportRows=[cols.slice(0,-1).concat('完整月'),...monthly.concat(total).map(m=>[m.name,m.n,m.a/100,m.b/100,m.net/100,m.rawRepay/100,m.repay/100,(m.daily/100).toFixed(2),m===total?'':m.full?'是':'否'])]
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
