const categories=['工资入账','经营回款线索','疑似贷款入账','现金存入','利息入账','退款或冲正','其他入账','工资支出','经营支出线索','信用卡还款线索','贷款还款线索','其他还款线索','消费支付','现金支取','费用及税款','其他支出','零金额']
function classify(r){
 let t=r.type+' '+r.note,p=t+' '+r.peer
 if(!r.amount)return '零金额'
 if(/退货|退款|冲正|撤销/.test(t)&&r.amount>0)return '退款或冲正'
 if(r.amount>0){
  if(/放款|贷款发放|贷款入账|借款到账|借款入账|贷款转存|消费金融|小额贷款|网商贷|借呗|微粒贷|放心借|京东金条|度小满|贷款发放户/.test(p))return '疑似贷款入账'
  if(/工资|薪资|薪酬|代发薪|奖金/.test(t))return '工资入账'
  if(/货款|经营款|销售款|工程款|服务费|经销款|收单结算|商户结算|营业款|经营收入|收款码|收单入账/.test(t))return '经营回款线索'
  if(/现存|现金存|存现/.test(t))return '现金存入'
  if(/结息|利息收入/.test(t))return '利息入账'
  return '其他入账'
 }
 if(/信用卡|贷记卡|卡中心|还卡款/.test(p))return '信用卡还款线索'
 if(/还贷|房贷|车贷|贷款|借款还款|还本付息|归还本金|按揭|消费金融|网商贷|借呗|微粒贷|放心借|京东金条|度小满/.test(p))return '贷款还款线索'
 if(/还款|花呗|白条/.test(p))return '其他还款线索'
 if(/工资|薪资|薪酬|奖金/.test(t))return '工资支出'
 if(/采购|货款|工程款|供应商|进货/.test(t))return '经营支出线索'
 if(/短信费|手续费|服务费|利息税|缴税|年费/.test(t))return '费用及税款'
 if(/现支|现金支取|取现/.test(t))return '现金支取'
 if(/支付|消费|购物|财付通/.test(t))return '消费支付'
 return '其他支出'
}
function prepare(result,masked,custom){
 let peers=new Map()
 for(let r of result.rs){
  r.initial=classify(r);r.cat=custom.get(r.id)||r.initial
  if(masked){
   if(r.peer&&r.peer!=='--'){
    if(!peers.has(r.peer))peers.set(r.peer,'对手 '+String(peers.size+1).padStart(3,'0'))
    r.peer=peers.get(r.peer)
   }
   r.type=/^(现存|现支|转存|转支|转账|工资|银联入账|消费|代付|冲正|短信费|结息|利息税|微信支付|支付宝|财付通|抖音支付|保险费|还款|跨行转账|汇入|汇出|手续费|代发工资|取现|存现|网银转账|快捷支付|利息|贷款发放|贷款还款|刷卡消费|信用卡还款)$/.test(r.type)?r.type:'其他摘要'
   r.note=r.log=r.channel=''
  }
 }
 return result
}
const isRepayment=r=>(r.cat||classify(r)).endsWith('还款线索')
const profiles={
 '通用':[
  '对照原件核对账户归属、起止日期和完整页数',
  '向客户确认大额入账来源并与合同或工资单核对',
  '核对其他账户、贷款合同及还款计划，排查重复项'
 ],
 '工薪客户':[
  '核对工资单、发薪单位与每月入账日期',
  '区分固定薪资、奖金、报销及临时补贴',
  '比对工资账户和代扣账户，核对还款计划及实际扣款'
 ],
 '个体工商户':[
  '用订单及收款平台结算单核对营业回款',
  '核实进货、店租、工资与家庭支出是否混用同一账户',
  '核对淡旺季、退款及收款平台提现，避免重复计入'
 ],
 '企业经营者':[
  '区分企业及个人账户，核实股东往来与分红凭证',
  '用合同、发票和应收明细核对主要客户回款',
  '核对采购、工资、税费流水与借款还本付息计划'
 ],
 '房产抵押经营':[
  '核实借款用途、经营主体与实际资金使用方',
  '核对营业回款、采购和租金等凭证与资金周期',
  '对照抵押登记、存量借款合同和月供记录复核还款来源'
 ]
}
// A single last balance per day, carried forward across days without entries.
// Use UTC civil dates to keep month/day indexes independent of the PC timezone.
function period(data,kept,allRows=data.rows){
 const months=[],byDay=new Map(),byMonth=new Map()
 for(let r of allRows){
  byDay.set(r.date,r.bal)
  let month=r.date.slice(0,7)
  if(!byMonth.has(month))byMonth.set(month,{kept:[],rawRepay:0})
  if(isRepayment(r))byMonth.get(month).rawRepay-=r.amount
 }
 for(let r of kept)byMonth.get(r.date.slice(0,7)).kept.push(r)
 let endBalance=data.opening
 for(let dt=new Date(data.from+'T00:00:00Z');dt.toISOString().slice(0,10)<=data.to;dt.setUTCDate(dt.getUTCDate()+1)){
  const date=dt.toISOString().slice(0,10),name=date.slice(0,7)
  if(months.at(-1)?.name!==name){
   const lastDay=new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).toISOString().slice(0,10)
   const full=data.from<=name+'-01'&&data.to>=lastDay
   const {kept:rows,rawRepay}=byMonth.get(name)||{kept:[],rawRepay:0}
   months.push({name,full,...sum(rows),repay:sum(rows.filter(isRepayment)).b,rawRepay,days:0,weighted:0n,low:Infinity})
  }
  const m=months.at(-1)
  if(byDay.has(date))endBalance=byDay.get(date)
  m.days++;m.weighted+=BigInt(endBalance);m.low=Math.min(m.low,endBalance);m.closing=endBalance
 }
 return months.map(({weighted,...m})=>({...m,daily:Number(weighted)/m.days}))
}
function indicators(months){
 const full=months.filter(m=>m.full),n=full.length,total=k=>full.reduce((s,x)=>s+x[k],0),avg=k=>n?total(k)/n:0,a=avg('a')
 let run=0,max=0
 for(let m of full){run=m.inc?run+1:0;max=Math.max(run,max)}
 const amounts=full.map(m=>m.a).sort((x,y)=>x-y)
 const median=n?(amounts[Math.floor((n-1)/2)]+amounts[Math.floor(n/2)])/2:null
 const cv=a?Math.sqrt(full.reduce((s,m)=>s+(m.a-a)**2,0)/n)/a:null
 return {n,active:full.filter(m=>m.inc).length,a,b:avg('b'),net:avg('net'),repay:avg('repay'),rawRepay:avg('rawRepay'),median,max,cv,range:n?full[0].name+' 至 '+full.at(-1).name:'无完整自然月'}
}
function balanceSummary(months){
 const days=months.reduce((n,m)=>n+m.days,0)
 return {days,daily:months.reduce((v,m)=>v+m.days*m.daily,0)/days,low:months.reduce((v,m)=>Math.min(v,m.low),Infinity)}
}
function features(months,q=indicators(months)){
 return [
  ['月均入账',q.n?money(q.a):'—'],['月入账中位数',q.n?money(q.median):'—'],
  ['月均支出',q.n?money(q.b):'—'],['入账波动系数',q.cv==null?'—':(q.cv*100).toFixed(1)+'%'],
  ['有入账月份',q.n?q.active+' / '+q.n:'—'],['最长连续入账',q.n?q.max+' 个月':'—'],
  ['月均疑似还款 · 原账',q.n?money(q.rawRepay):'—'],['月均疑似还款 · 筛选后',q.n?money(q.repay):'—']
 ]
}
function signals(result){
 return categories.map(name=>{
  let arr=result.rs.filter(r=>r.cat===name),all=sum(arr),k=sum(arr.filter(r=>r.keep))
  return {name,...k,nAll:all.n,value:all.net}
 }).filter(c=>c.nAll)
}
const focusMap={
 '剔除项中的还款线索':r=>!r.keep&&isRepayment(r),
 '来源待核的其他入账':r=>r.keep&&r.cat==='其他入账',
 '计入的疑似贷款或退款':r=>r.keep&&['疑似贷款入账','退款或冲正'].includes(r.cat),
 '快进快出中的工资或回款':r=>!r.keep&&r.reason==='快进快出'&&['工资入账','经营回款线索'].includes(r.cat),
 '含同名划转的快进快出入账':r=>!r.keep&&r.reason==='快进快出'&&r.amount>0&&r.group.members.some(m=>m.self)
}
function priorities(res){
 const total=sum(res.kept).a
 return Object.entries(focusMap).map(([label,match])=>{
  const s=sum(res.rs.filter(match))
  const share=label==='来源待核的其他入账'&&total?' · 占筛选后入账 '+(100*s.a/total).toFixed(1)+'%':''
  return {label,n:s.n,text:s.n+' 笔 · '+money(s.a+s.b)+' 元'+share}
 }).filter(x=>x.n)
}
const explanation='月度指标含零入账月份，除原账还款外均按筛选后流水统计。波动系数为各月入账额总体标准差除以月均入账额。未覆盖完整月份或分母为零时显示“—”。'
const caveat='分类来自关键词或手动修正。借款、退款、存现等也可能计入入账。账面入账不能直接认定为可支配收入。疑似还款汇总信用卡、贷款和其他还款线索，需与扣款记录及还款计划核对。'
const balanceNote='按原账每个自然日的日终余额计算，无交易日沿用上日余额，首笔前使用推算期初。'
// Use final membership, including manual overrides, for both the UI and report.
function cashFlow(res){
 const reasons=['同名划转','快进快出','冲正','手动剔除']
 const byReason=reasons.map(label=>[label,sum(res.excluded.filter(r=>r.label===label))]).filter(([,v])=>v.n)
 return {raw:sum(res.rs),actual:sum(res.kept),removed:sum(res.excluded),byReason}
}
function matchesEntry(r,mode,way){
 if(way&&(way==='入账'?r.amount<=0:way==='支出'?r.amount>=0:r.amount!==0))return false
 if(mode==='全部')return true
 if(mode==='已计入')return r.keep
 if(mode==='已剔除')return !r.keep
 if(mode==='同名待核')return r.unclear&&r.keep
 return r.label===mode
}
function reportHTML(d,res,months,summary,scene='通用',checked=new Set()){
 const q=indicators(months),bal=balanceSummary(months)
 const {raw,actual:s,removed:ex,byReason:rr}=cashFlow(res)
 const tbl=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
 const boxes=arr=>'<div class="boxes">'+arr.map(([h,x])=>'<div>'+esc(h)+'<strong>'+esc(x)+'</strong></div>').join('')+'</div>'
 const sig=signals(res),attention=priorities(res)
 const rows=profiles[scene].map((item,i)=>[checked.has(i)?'已勾选':'待核对',item])
 return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;;style-src &#39;unsafe-inline&#39;;script-src &#39;unsafe-inline&#39;;base-uri &#39;none&#39;"><title>贷前流水汇总 · '+esc(d.to)+'</title><style>'+
 '*{box-sizing:border-box}body{margin:0 auto;padding:32px 24px;max-width:1040px;color:#171719;font:14px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}header{border-top:4px solid #007aff;padding-top:16px}h1{margin:0;font-size:26px}h2{font-size:18px;margin:24px 0 8px}p{color:#60606b;margin:8px 0 14px;font-size:13px}button{float:right;color:white;background:#0075ed;font:inherit;padding:9px 14px;border-radius:12px;cursor:pointer;border:0}.boxes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.boxes.four{grid-template-columns:repeat(4,minmax(0,1fr))}.boxes div{padding:12px 15px;color:#555560;background:#f2f2f7;border-radius:16px}strong{display:block;font-size:20px;color:#111113;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap}.scroll{overflow:auto}th,td{padding:7px 8px;border-bottom:1px solid #e5e5ea}th{background:#f7f7fa;font-weight:500}th:first-child,td:first-child{text-align:left}tr{break-inside:avoid}h2{break-after:avoid}.boxes{break-inside:avoid}@media(max-width:750px){body{padding:15px}.boxes,.boxes.four{grid-template-columns:repeat(2,1fr)}strong{font-size:17px}h1{font-size:21px}button{font-size:12px;padding:7px}}@media print{@page{size:A4;margin:13mm}body{font-size:9pt;padding:0}button{display:none}.scroll{overflow:visible}td,th{padding:4px 3px}table{font-size:8pt;white-space:normal;overflow-wrap:anywhere}.new{break-before:page}strong{font-size:12pt}h2{margin-top:15px}p{font-size:9pt}}'+
 '</style><header><button onclick="window.print()">打印 / 存为 PDF</button><h1>贷前流水汇总</h1><p>'+esc(d.bank)+'　'+esc(d.from)+' 至 '+esc(d.to)+'　·　人民币元　·　'+raw.n+' 笔　·　脱敏汇总</p></header>'+
 '<h2>收支概览 · 按当前规则统计</h2>'+boxes([['实际收入',money(s.a)],['实际支出',money(s.b)],['收支结余',signed(s.net)],['剔除收入',money(ex.a)],['剔除支出',money(ex.b)],['已剔除笔数',ex.n+' 笔']])+
 '<h2>流水核对</h2>'+tbl(['统计范围','笔数','入账','支出','净额'],[['原始流水',raw],...rr.map(([k,v])=>['剔除 · '+k,v]),['筛选后',s]].map(([k,v])=>[k,v.n,money(v.a),money(v.b),signed(v.net)]))+
 '<p>推算期初 '+money(d.opening)+' 元，期末 '+money(d.closing)+' 元。'+(raw.n>1?'可见记录逐笔余额连续。':'仅一笔，无法交叉核对。')+' '+esc(summary)+'。缺少交易时间 '+res.rs.filter(r=>!r.time).length+' 笔，不参加快进快出匹配。'+(!d.owner||/[*＊•×]/.test(d.owner)?'户名缺失或遮挡，未自动匹配同名划转。':'')+(!d.periodKnown?'期间按首末交易推定，请核对账单覆盖范围。':'')+'</p>'+
 '<h2>完整自然月指标</h2><p>'+q.range+' · '+q.n+' 个月</p>'+boxes(features(months)).replace('class="boxes"','class="boxes four"')+'<p>'+explanation+'</p>'+
 '<h2>原账资金沉淀</h2><p>共 '+bal.days+' 天，日均余额 '+money(bal.daily)+' 元，最低日终余额 '+money(bal.low)+' 元。'+balanceNote+'</p>'+
 '<h2>优先复核</h2>'+(attention.length?tbl(['线索（各项可重叠）','全期金额及笔数'],attention.map(x=>[x.label,x.text])):'<p>未命中预设线索，仍需人工核对。</p>')+
 '<h2 class="new">逐月收支与还款线索</h2>'+tbl(['月份','计入笔数','入账','支出','净额','原账疑似还款','筛后疑似还款','原账日均余额'],months.map(m=>[m.name+(m.full?'':' *'),m.n,money(m.a),money(m.b),signed(m.net),money(m.rawRepay),money(m.repay),money(m.daily)]))+
 '<p>* 部分月份仅纳入全期合计和余额统计。还款线索已包含在对应支出中，请勿重复相加。</p><h2>交易用途复核</h2>'+
 tbl(['分类','原始笔数','原始净额','计入笔数','计入金额（带方向）'],sig.map(c=>[c.name,c.nAll,signed(c.value),c.n,signed(c.net)]))+
 '<p>'+caveat+'</p><h2>核对清单 · '+esc(scene)+'</h2>'+tbl(['人工标记','核对事项'],rows)+
 '<p>人工标记仅记录经办人的勾选状态。本报告仅汇总所导入的单个账户，不验证文件真伪。已省略姓名、账号、附言、日志号及逐笔明细，仍含敏感财务数据。</p></html>'
}
