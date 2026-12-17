let busy=false,lib
class Offline{
 async fetch({kind,filename}){
  if(kind!=='cMapUrl'||!Object.hasOwn(maps,filename))throw Error('未包含的字体数据')
  return Uint8Array.from(atob(maps[filename]),ch=>ch.charCodeAt(0))
 }
}
async function pdfLib(){
 if(lib)return lib
 try{
  const api=await import('./pdf.js')
  api.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.js',document.baseURI).href
  return lib=api
 }catch{throw Error('无法启动 PDF 解析器，请检查组件或更新 WebView2。')}
}
function clearData(){
 toggleHeader(false)
 $('app').hidden=$('error').hidden=true
 for(const note of $('app').querySelectorAll('details'))note.open=false
 for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close()
 for(const note of document.querySelectorAll('dialog details'))note.open=false
 $('transactionInfo').textContent=''
 window.scrollTo(0,0)
 $('start').hidden=false
 manual.clear();custom.clear();resetFilter();data=result=monthly=null;exportRows=[]
 $('scene').selectedIndex=0;$('mask').checked=true;$('owner').value=''
 for(let id of ['monthTitle','monthFields','source','comparison','averages','priorityCount','monthRange','meta','cards','bar','chart','filters','table','breakdown','review','footer','hint','pages','manual','summary','removed','features','warn','metricsTitle','verify','priority','balances','checklist','checkCount'])$(id).textContent=''
 $('file').value=''
}
$('clear').onclick=()=>{clearData();window.scrollTo(0,0)}
$('replace').onclick=$('choose').onclick=()=>$('file').click()
$('file').onchange=e=>openFile(e.target.files[0])
const zone=$('drop')
zone.ondragover=e=>{e.preventDefault();zone.classList.add('over')}
zone.ondragleave=()=>zone.classList.remove('over')
zone.ondrop=e=>{e.preventDefault();zone.classList.remove('over');if(e.dataTransfer.files.length!==1){$('error').hidden=false;$('error').textContent='每次仅分析一个账户、一份账单。';return}openFile(e.dataTransfer.files[0])}
$('template').onclick=()=>download('单账户流水模板',[['交易日期','交易时间','交易金额','余额','摘要','对方户名','附言','本方户名'],['2026-01-02','09:00:00',10000,11000,'代发工资','示例单位','','示例客户'],['2026-01-02','10:30:00',-1200,9800,'消费','示例商户','','示例客户']])
$('demo').onclick=()=>openFile(new File([Uint8Array.from(atob(demo),ch=>ch.charCodeAt(0))],'模拟.pdf'),true)
async function openFile(file,example=false){
 if(!file||busy)return
 busy=true;clearData();$('choose').disabled=$('demo').disabled=true
 let task
 try{
  assert(/\.(pdf|csv)$/i.test(file.name),'请选择 PDF 或 CSV 文件。')
  $('prompt').textContent='正在读取账单…'
  let bytes=new Uint8Array(await file.arrayBuffer())
  if(/\.csv$/i.test(file.name)){
   let text
   try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{text=new TextDecoder('gb18030').decode(bytes)}
   loadData(readCSV(text));return
  }
  const pdf=await pdfLib()
  task=pdf.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:false,disableFontFace:true,enableXfa:false,useWorkerFetch:false,BinaryDataFactory:Offline,cMapPacked:true,cMapUrl:'local/'})
  let doc=await task.promise,items=[]
  for(let i=1;i<=doc.numPages;i++){
   $('prompt').textContent='正在解析第 '+i+' / '+doc.numPages+' 页'
   let page=await doc.getPage(i),content=await page.getTextContent()
   items.push(content.items.filter(i=>i.str?.trim()).map(i=>[i.transform[4],i.transform[5],i.str,i.width]))
   page.cleanup()
  }
  let d=readBank(items)
  if(example)d.bank='模拟演示 · '+d.bank
  loadData(d)
 }catch(err){
  clearData()
  $('error').hidden=false;$('error').textContent=err.name==='PasswordException'?'此文件有密码，请使用无密码的文字版账单。':(err.message||'无法识别文件，请检查文件格式。').slice(0,190)
 }finally{
  busy=false;$('choose').disabled=$('demo').disabled=false;$('prompt').textContent='拖入一份 PDF 或 CSV'
  if(task)await task.destroy().catch(()=>{})
 }
}
clearData()
