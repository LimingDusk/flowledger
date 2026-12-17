"use strict";
function assert(ok,msg){if(!ok)throw Error(msg)}
function cents(s){
 assert(/^[+-]?\d+\.\d{2}$/.test(s),'检测到无法识别的金额或余额，已停止统计。')
 const v=Number(s.replace('.',''))
 assert(Number.isSafeInteger(v),'金额超过可处理范围。')
 return v
}
function day(s){return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8)}
function readPages(pages){
 let rows=[], meta, identity
 pages.forEach((items,index)=>{
  let page=index+1,fail='第 '+page+' 页'
  let header=items.filter(i=>i[1]>730).map(i=>i[2]).join(' ').replace(/\s/g,'')
  let field=prefix=>items.find(([x,y,str])=>y>730&&str.startsWith(prefix))?.[2].slice(prefix.length).trim()
  let owner=field('户名：'), acc=field('账户：'), range=field('起止日期：')
  assert(header.includes('中国农业银行账户活期交易明细清单')&&header.includes('币种：人民币')&&owner&&acc&&/^\d{8}-\d{8}$/.test(range),fail+' 无法识别表头。请使用与样本同版的农行人民币文字版 PDF。')
  let id=[owner,acc,range].join('|')
  if(!index){identity=id;meta={owner,tail:acc.slice(-4),from:day(range.slice(0,8)),to:day(range.slice(-8)),pages:pages.length}}
  assert(identity===id,fail+' 与首页的账户或期间不一致。')
  assert(items.some(i=>i[2].replace(/\s/g,'')==='第'+page+'页，共'+pages.length+'页'),fail+' 页码不符，请核实是否有缺页或重复页。')
  let cols=items.filter(i=>Math.abs(i[1]-716.5)<1).sort((a,b)=>a[0]-b[0])
  assert(cols.length===9&&cols.map(t=>t[2]).join('').replace(/\s/g,'')==='交易日期交易时间交易摘要交易金额本次余额对手信息日志号交易渠道交易附言',fail+' 栏位与样本不同。')
  let fields=[]
  for(let [x,y,s] of items.filter(i=>i[1]>69&&i[1]<710&&!i[2].startsWith('该交易明细因')).sort((a,b)=>b[1]-a[1]||a[0]-b[0])){
   let c=cols.findIndex(h=>Math.abs(x-h[0])<1)
   assert(c>=0,fail+' 存在无法定位的单元格。')
   if(!c)fields.push(Array(9).fill(''))
   assert(fields.length,fail+' 存在无法定位的交易。')
   fields.at(-1)[c]+=s.trim()
  }
  assert(fields.length,fail+' 未找到流水。')
  fields.forEach(([d,t,type,value,balance,peer,log,channel,note],ix)=>{
   let date=day(d),time=t?t.slice(0,2)+':'+t.slice(2,4)+':'+t.slice(4):''
   let ts=Date.parse(date+'T'+(time||'00:00:00')+'Z')
   assert(/^\d{8}$/.test(d)&&(!t||/^\d{6}$/.test(t))&&type&&Number.isFinite(ts)&&new Date(ts).toISOString().startsWith(date)&&date>=meta.from&&date<=meta.to&&/^[+-]/.test(value),fail+' 第 '+(ix+1)+' 行内容异常。')
   rows.push({date,time,type,amount:cents(value),bal:cents(balance),peer,log,channel,note,page,line:ix+1,ts:time?ts:null})
  })
 })
 rows.reverse()
 rows.forEach((r,i)=>{
  r.id=i
  if(i)assert(rows[i-1].date<=r.date&&rows[i-1].bal+r.amount===r.bal,'第 '+r.page+' 页第 '+r.line+' 行附近的日期或余额不连续，请检查原文件。')
 })
 return {...meta,rows,opening:rows[0].bal-rows[0].amount,closing:rows.at(-1).bal}
}
function sum(rows){
 let a=0,b=0,inc=0,out=0
 for(let r of rows){if(r.amount>0){a+=r.amount;inc++}if(r.amount<0){b-=r.amount;out++}}
 assert(Number.isSafeInteger(a)&&Number.isSafeInteger(b),'累计金额过大。')
 return {a,b,net:a-b,n:rows.length,inc,out,zero:rows.length-inc-out}
}
function compute(data,o,manual=new Map()){
 const rs=data.rows.map(r=>({...r})),groups=[]
 for(let r of rs){
  let same=!!data.owner&&clean(r.peer)===clean(data.owner)&&!/[＊*•×]/.test(data.owner)
  r.self=!!(o.self&&same&&(/^(转存|转支|转账|汇入|汇出|跨行转账|网银转账|手机银行转账|跨行汇款|转账汇款|转入|转出|汇款)$/.test(r.type)||/提现|充值|转账/.test(r.note)||o.allSelf))
  r.unclear=same&&!r.self
 }
 function mark(members,kind){
  let g={members,kind,no:groups.length+1,...sum(members),dt:(members.at(-1).ts-members[0].ts)/1000}
  groups.push(g)
  members.forEach(r=>r.group=g)
 }
 if(o.rev)for(let i=1;i<rs.length;i++){
  let r=rs[i],p=rs[i-1]
  if(r.type==='冲正'&&!p.group&&p.peer&&p.peer!=='--'&&p.peer===r.peer&&p.amount===-r.amount&&p.amount&&r.ts&&p.ts&&r.ts>=p.ts&&r.ts-p.ts<=60000)mark([p,r],'冲正')
 }
 if(o.fast&&rs.some(r=>r.ts)){
  // Consecutive same-side transactions may be combined. No transaction is used twice.
  let candidates=[],limit=o.hours*3600000,max=o.merge?5:1
  for(let i=0;i<rs.length;i++){
   if(rs[i].type==='冲正'||rs[i].amount<=0||!rs[i].ts||rs[i].group)continue
   let a=0,dayLimit=new Date(rs[i].ts+limit).toISOString().slice(0,10)
   const combine=(x,y)=>x.peer&&x.peer!=='--'&&x.peer===y.peer&&[x,y].every(r=>/^(转支|转存|转账|银联入账|代付|汇入|汇出)$/.test(r.type))
   for(let k=i;k<Math.min(i+max,rs.length);k++){
    let t=rs[k]
    if(k>i&&!combine(rs[i],t))break
    if(t.amount<=0||!t.ts||t.group||t.ts<rs[i].ts||t.ts-rs[i].ts>limit)break
    a+=t.amount
    for(let j=k+1;j<rs.length;j++){
     if(rs[j].date>dayLimit)break
     if(rs[j].ts&&rs[j].ts-rs[i].ts>limit)break
     let b=0
     for(let l=j;l<Math.min(j+(k===i?max:1),rs.length);l++){
      let u=rs[l]
      if(l>j&&!combine(rs[j],u))break
      if(u.amount>=0||!u.ts||u.type==='冲正'||u.group||u.ts<=t.ts||u.ts-rs[i].ts>limit)break
      b-=u.amount
      if(BigInt(Math.abs(a-b))*10000n<=BigInt(a)*BigInt(Math.round(o.tol*100))){
       let members=rs.slice(i,k+1).concat(rs.slice(j,l+1))
       assert(candidates.length<150000,"候选组过多，请缩短匹配窗口或分期导入。");if(!members.every(r=>r.self))candidates.push({members,err:Math.abs(a-b)/a,dt:u.ts-rs[i].ts})
      }
     }
    }
   }
  }
  candidates.sort((a,b)=>a.members.length-b.members.length||a.err-b.err||a.dt-b.dt)
  for(let c of candidates)if(c.members.every(r=>!r.group))mark(c.members,'快进快出')
 }
 for(let r of rs){
  r.reason=r.group?.kind||(r.self?'同名划转':'计入')
  r.auto=r.reason==='计入'
  r.keep=manual.get(r.id)??r.auto
  r.label=r.keep===r.auto?r.reason:(r.keep?'手动计入':'手动剔除')
 }
 return {rs,groups,kept:rs.filter(r=>r.keep),excluded:rs.filter(r=>!r.keep)}
}
