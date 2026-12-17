const banks=['中国工商银行','中国建设银行','中国农业银行','中国邮政储蓄银行','中国银行','招商银行','交通银行','平安银行','中信银行','兴业银行','浦发银行','上海浦东发展银行','中国光大银行','中国民生银行','广发银行','华夏银行','浙商银行','北京银行']
const synonyms={
 date:'交易日期|交易日|交易时间|交易日期时间|交易日期及时间|交易日期与时间|记账日期|记账日|入账日期|入账时间|交易年月日|交易日期/时间|交易日期和时间|日期|交易时间戳|交易日期及交易时间',
 time:'时间|交易时刻|交易时分秒|发生时间|记账时间',
 type:'摘要|交易摘要|交易名称|交易类型|业务类型|业务名称|交易说明|交易种类|摘要名称|交易用途|交易类别|交易描述|用途',
 amount:'交易金额|金额|存取款金额|交易金额(收入/支出)|交易额|存取金额|发生额|发生金额|交易金额/元|收支金额|交易金额人民币|人民币金额|入账金额|交易金额(借/贷)',
 inc:'收入|收入金额|收入额|收入金额贷方|贷方|贷方发生额|贷方发生金额|贷方金额|存入|存入金额|存入额|收入贷方|贷方收入|贷方发生数|收入方',
 out:'支出|支出金额|支出额|支出金额借方|借方|借方发生额|借方发生金额|借方金额|支取|支取金额|支取额|支出借方|借方支出|借方发生数|支出方',
 bal:'余额|本次余额|交易后余额|账户余额|交易余额|账号余额|活期余额|可用余额|账面余额|当前余额|人民币余额',
 dir:'借贷|借贷标志|借贷方向|借贷标识|收支|收支方向|收支标志|收支类型|收/支|交易方向|存取标志|借/贷|收支类别',
 peer:'对方户名|对方账户户名|对手方账号户名|对手方名称/账号|对方账号/户名|对手方账户名称|对手方户名/账号|对方户名及账号|对手信息|交易对手|对手名称|交易对方|对方名称|对手户名|交易对方名称|对方账户名称|对方姓名|对方账号与户名|对方户名/账号|对手方名称|对方信息|对方账号及户名|对手方户名|交易对手名称|交易对方户名|对方账户名|对手方|对手账号与户名|对方户名及账号|交易对手户名|对方',
 note:'交易附言|附言|备注|交易备注|备注信息|交易详情|附加信息|交易地点/附言|用途说明|交易场所|交易说明及附言',
 channel:'渠道|交易渠道|交易渠道名称|渠道名称|交易方式|渠道类型',
 log:'日志号|流水号|交易流水号|交易序号|银行流水号|凭证号',
 currency:'币种|货币|交易币种|币别',owner:'本方户名|户名|客户姓名|客户名称|账户名称|本方账户名称',acct:'本方账号|本人账号|本方卡号|账号|卡号|账户号|账户号码',
 other:'序号|交易网点|交易机构|对方账号|对方卡号|对方账户|对手账号|对手账户|对方开户行|对手行名|对方行名|对方银行|对手开户行|机构号|网点名称|现转标志|钞汇|钞汇标志|交易地区|地区|明细号|凭证种类|交易地点|对方账户号'
}
const clean=s=>String(s??'').normalize('NFKC').replace(/\s+/g,'').replace(/−/g,'-')
function keyOf(text){
 const t=clean(text).replace(/\((?:元|人民币|人民币元|CNY|单位:元|元人民币|人民币\/元)\)|\[元\]|:$/gi,'').replace(/\((借方|贷方|收入|支出)\)/,'$1')
 return Object.keys(synonyms).find(k=>synonyms[k].split('|').includes(t))
}
function colKeys(names){
 let keys=names.map(keyOf)
 if(keys.filter(k=>k==='date').length>1){
  let ix=names.findIndex(t=>clean(t)==='交易时间')
  if(ix>=0)keys[ix]='time'
  if(keys.filter(k=>k==='date').length>1&&names.some(t=>/^交易日/.test(clean(t))))names.forEach((t,i)=>{if(/^(记账|入账)/.test(clean(t)))keys[i]='other'})
 }
 return keys
}
function validKeys(keys){
 return ['date','bal'].every(k=>keys.includes(k))&&(keys.includes('amount')||keys.includes('inc')&&keys.includes('out'))
}
function pack(keys,values,msg){
 let x={}
 keys.forEach((key,j)=>{
  if(!key||key==='other')return
  let value=String(values[j]??'').trim()
  if(x[key]&&value&&x[key]!==value){
   if(key==='type'||key==='note')x.note=[x.note,value].filter(Boolean).join(' ')
   else assert(false,msg+' 存在重复列，请使用标准 CSV。')
  }else if(value)x[key]=value
 })
 return x
}
function readCash(s,msg){
 let t=clean(s).replace(/[¥￥]/g,'')
 assert(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(t),msg+' 金额或余额格式异常。')
 let [i,d='']=t.replaceAll(',','').split('.')
 return cents(i+'.'+d.padEnd(2,'0'))
}
function asDate(d,t='',msg=''){
 let match=clean(d).match(/^((?:19|20)\d\d)[年./-]?(\d\d)[月./-]?(\d\d)日?(?:T?(\d\d:?\d\d:?\d\d))?$/)
 assert(match,msg+' 缺少日期或格式不明。')
 let date=match.slice(1,4).join('-'),time=clean(match[4]||t).replace(/^(\d\d)(\d\d)(\d\d)$/,'$1:$2:$3')
 let n=Date.parse(date+'T'+(time||'00:00:00')+'Z')
 assert(Number.isFinite(n)&&new Date(n).toISOString().startsWith(date)&&(!time||/^\d\d:\d\d:\d\d$/.test(time)),msg+' 日期时间无效。')
 return {date,time,ts:time?n:null}
}
function convert(x,page,line){
 const msg='第 '+page+' 页第 '+line+' 行'
 assert(!x.currency||/^(人民币|人民币元|CNY|RMB|元|156)$/i.test(clean(x.currency)),msg+' 仅可计算单一人民币账户。')
 let {date,time,ts}=asDate(x.date,x.time,msg)
 let amount,unknown=false
 if(x.inc||x.out){
  let val=k=>/^(?:--?|\/*)$/.test(clean(k))?0:readCash(k,msg)
  let a=val(x.inc),b=val(x.out)
  assert((!a||!b)&&a>=0&&(!x.amount),msg+' 收支列有歧义。')
  assert([x.inc,x.out].some(t=>/\d/.test(t)),msg+' 收支金额缺失。')
  amount=a||-Math.abs(b)
 }else{
  amount=readCash(x.amount,msg)
  let dir=clean(x.dir)
  if(dir){
   let sign=/^(贷|贷方|收|收入|进|转入|存|存入|入账|入|C|\+)$/.test(dir)?1:/^(借|借方|付|支出|出|转出|取|取出|支|付款|D|-)$/.test(dir)?-1:0
   assert(sign&&(!amount||!/^[-+]/.test(clean(x.amount))||Math.sign(amount)===sign),msg+' 收支方向不明或冲突。')
   amount=Math.abs(amount)*sign
  }else unknown=amount>0&&!clean(x.amount).startsWith('+')
 }
 return {date,time,ts,amount,unknown,bal:readCash(x.bal,msg),type:x.type||'未列明',peer:x.peer||'',note:x.note||'',channel:x.channel||'',log:x.log||'',page,line}
}
function finalise(input,meta){
 assert(input.length,'未找到交易。请改用标准 CSV。')
 let rows=input.map(({x,page,line})=>convert(x,page,line))
 let owners=new Set(input.map(t=>clean(t.x.owner)).concat(clean(meta.owner)).filter(Boolean))
 let accounts=new Set(input.map(t=>clean(t.x.acct)).concat(clean(meta.acct)).filter(Boolean))
 assert(owners.size<=1&&accounts.size<=1,'检测到多个户名或账户。请按单个账户分别导入。')
 const signedSource=input.some(t=>/^[-+]/.test(clean(t.x.amount)))
 if(!signedSource&&rows.some(r=>r.unknown))assert(false,'未找到明确的收支符号。请在 CSV 中填写带正负号的金额，或分别填写收入和支出。')
 const ok=a=>a.every((r,i)=>!i||((a[i-1].date<=r.date)&&(!r.ts||!a[i-1].ts||a[i-1].ts<=r.ts)&&a[i-1].bal+r.amount===r.bal))
 if(!ok(rows))rows.reverse()
 assert(ok(rows),'逐笔余额、金额或时间顺序未能核对。请检查缺页、跨账户、金额方向或折行，必要时改用标准 CSV。')
 rows.forEach((r,i)=>r.id=i)
 let from=meta.from||rows[0].date,to=meta.to||rows.at(-1).date
 assert(from<=rows[0].date&&to>=rows.at(-1).date,'交易日期超出账单区间。')
 return {rows,from,to,owner:[...owners][0]||'',bank:meta.bank||'通用流水',pages:meta.pages,source:meta.source,periodKnown:!!(meta.from&&meta.to),opening:rows[0].bal-rows[0].amount,closing:rows.at(-1).bal}
}
function readCSV(text){
 let arr=[],line=[],val='',quote=false,sep=text.split(/\r?\n/)[0].includes('\t')?'\t':','
 for(let i=0;i<=text.length;i++){
  let c=text[i]??'\n'
  if(c==='"'){if(quote&&text[i+1]==='"'){val+='"';i++}else quote=!quote}
  else if(!quote&&(c===sep||c==='\n')){line.push(val.trim());val=''
   if(c==='\n'){if(line.some(Boolean))arr.push(line);line=[]}
  }else val+=c
 }
 assert(!quote&&arr.length>=2,'CSV 缺少表头或交易。')
 const keys=colKeys(arr.shift())
 assert(validKeys(keys),'表头需含日期、余额和交易金额，或分列的收入与支出。请参照模板。')
 return finalise(arr.map((a,i)=>{assert(a.length===keys.length,'CSV 第 '+(i+2)+' 行列数异常。');return {x:pack(keys,a,'CSV'),page:1,line:i+2}}),{pages:1,source:'CSV',bank:'通用 CSV'})
}
function linesOf(items){
 let lines=[]
 for(let [x,y,s,w=0] of [...items].sort((a,b)=>b[1]-a[1])){
  if(!s.trim())continue
  let line=lines.at(-1)
  if(!line||Math.abs(line.y-y)>2.6)lines.push(line={y,items:[]})
  line.items.push({x,y,s,w})
 }
 for(let line of lines){
  line.items.sort((a,b)=>a.x-b.x)
  line.text=line.items.map(t=>clean(t.s)).join(' ')
 }
 return lines
}
function locate(line){
 let cells=[]
 for(let t of line.items){
  let prev=cells.at(-1)
  if(prev&&t.x-prev.x-prev.w<2.5&&(!keyOf(prev.s)||!keyOf(t.s))&&keyOf(prev.s+t.s)){prev.s+=t.s;prev.w=t.x+t.w-prev.x}
  else cells.push({...t})
 }
 const keys=colKeys(cells.map(c=>c.s))
 if(!validKeys(keys))return null
 return cells.map((c,i)=>({...c,k:keys[i],mid:c.x+c.w/2}))
}
function readBank(pages){
 const first=linesOf(pages[0]||[])
 assert(first.length,'没有可读取的文字。扫描件、图片或加密文件请先转换为文字版 PDF 或 CSV。')
 let full=first.map(l=>l.text).join('').replace(/\s/g,'')
 if(full.includes('中国农业银行账户活期交易明细清单')&&pages[0].some(i=>i[2]==='交易日期'&&Math.abs(i[1]-716.5)<1))
  return {...readPages(pages),bank:'中国农业银行',periodKnown:true,source:'农行专用'}
 let input=[],meta={pages:pages.length,source:'通用 PDF'},lastHeader=null
 for(let idx=0;idx<pages.length;idx++){
  let lines=idx?linesOf(pages[idx]):first,page=idx+1,msg='第 '+page+' 页'
  let head=lines.findIndex(l=>!!locate(l))
  assert(head>=0,msg+' 未找到完整表头。请使用文字版 PDF，或改用标准 CSV。')
  let cols=locate(lines[head]),schema=cols.map(c=>c.k||'?').join(',')
  assert(!lastHeader||lastHeader===schema,msg+' 表头改变，请分账户导入。');lastHeader=schema
  let top=lines.slice(0,head).map(l=>l.text).join(' ')
  let bank=banks.find(b=>top.includes(b))
  if(bank){assert(!meta.bank||bank===meta.bank,'存在不同银行的页面。');meta.bank=bank}
  assert(!/外币|美元|欧元|港币|USD|HKD|EUR|日元|英镑|多币种/i.test(top),'检测到外币或多币种信息，请导入单一人民币账户。')
  let owner=top.match(/(?:客户姓名|户名|账户名称|客户名称|姓名|客户名)\s*:\s*([\u4e00-\u9fff·*]{2,40}?)(?=\s|账号|卡号|账户|币种|日期|查询|$)/)?.[1]
  let acct=top.match(/(?:卡号|账号|账户|账 号)\s*:\s*([\d*]{6,30})/)?.[1]
  for(let [k,v] of Object.entries({owner,acct}))if(v){assert(!meta[k]||meta[k]===v,msg+' 户名或账号不一致。');meta[k]=v}
  let range=clean(top).match(/(?:查询期间|起止日期|起止时间|交易区间|交易期间|查询日期|交易日期|查询区间|查询时间|账单周期):?(\d{4}[./-]?\d\d[./-]?\d\d)(?:至|到|~|—|--?)(\d{4}[./-]?\d\d[./-]?\d\d)/)
  if(range){
   let from=asDate(range[1]).date,to=asDate(range[2]).date
   assert(!meta.from||meta.from===from&&meta.to===to,msg+' 查询期间变化。')
   Object.assign(meta,{from,to})
  }
  let pn=lines.map(l=>clean(l.text).match(/第(\d+)页[,/]?共(\d+)页|^(?:页码:?)?(\d+)\/(\d+)$/)).find(Boolean)
  if(pn&&!pn[1])pn=[pn[0],pn[3],pn[4]]
  if(pn)assert(+pn[1]===page&&+pn[2]===pages.length,msg+' 页码不符，请核对原文件。')
  let n=0,prev
  for(let row of lines.slice(head+1)){
   if(/^(?:第\d+页|合计|本页合计|本页小计|小计|页码|总计|收入合计|支出合计|交易合计|温馨提示|说明:|打印时间|打印日期|本页收入|期初余额|期末余额)/.test(row.text))continue
   let fields=cols.map(()=>''),hasDate=false
   for(let t of row.items){
    let choices=cols.map((c,i)=>[i,Math.min(Math.abs(c.mid-t.x-t.w/2),Math.abs(c.x-t.x)+1,Math.abs(c.x+c.w-t.x-t.w)+1)])
    let ix=choices.sort((a,b)=>a[1]-b[1])[0][0]
    if(/^(?:19|20)\d\d[./年-]?\d\d[./月-]?\d\d/.test(clean(t.s))&&Math.abs(t.x-cols.find(c=>c.k==='date').x)<36){
     ix=cols.findIndex(c=>c.k==='date');hasDate=true
    }
    fields[ix]+=t.s
   }
   let x=pack(cols.map(c=>c.k),fields,msg)
   if(!hasDate&&!x.date){
    if(x.time&&/^\d{2}:\d{2}:\d{2}$/.test(x.time)&&prev&&!prev.x.time&&prev.y-row.y<=15)prev.x.time=x.time
    assert(![x.amount,x.inc,x.out,x.bal].some(v=>/\d/.test(v))&&!/(?:19|20)\d\d[./年-]?\d\d[./月-]?\d\d/.test(row.text),msg+' 存在无法定位的日期或金额。')
    if(prev&&row.items.every(t=>t.y>prev.y-15)&&!x.bal&&!x.amount&&!x.inc&&!x.out){
     for(let k of ['type','peer','note','channel','time'])if(x[k])prev.x[k]=(prev.x[k]||'')+x[k]
    }
    continue
   }
   if(!hasDate&&/^\d{2}:\d{2}:\d{2}$/.test(x.date)&&prev&&!x.bal){prev.x.time=x.date;continue}
   if(!hasDate&&!/\d{4}/.test(x.date)&&!x.amount&&!x.bal&&!x.out&&!x.inc)continue
   prev={x,page,line:++n,y:row.y};input.push(prev)
  }
  assert(n,msg+' 没有找到可核对的明细。')
 }
 return finalise(input,meta)
}
