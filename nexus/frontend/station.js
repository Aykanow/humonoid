;(()=>{
 const modal=$('#station'),feedback=$('#stationFeedback')
 const titles={files:'Dosya analizi',planner:'Zamanlayıcı',persona:'Ajan kişiliği',robot:'Pıt / Telemetri',inbox:'Bildirim merkezi'}
 let current='',lastId=0,revision=0
 const date=seconds=>new Date(seconds*1000).toLocaleString('tr-TR')
 async function post(path,body,headers={}){
  const response=await fetch(path,{method:'POST',body,headers})
  const data=await response.json()
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Alanları kontrol et.')
  return data
 }
 const request=data=>post('/station',JSON.stringify(data),{'Content-Type':'application/json'})
 function render(data,fill){
  $('#agentName').textContent=data.profile.name
  $('#count').textContent=data.alerts.filter(a=>!a.seen).length
  lastId=data.alerts[0]?.id||0
  if(fill){
   $('#agentTitle').value=data.profile.name
   $('#tone').value=data.profile.tone
   $('#instructions').value=data.profile.instructions
  }
  if(current==='planner'){
   $('#jobs').replaceChildren()
   if(!data.jobs.length)line($('#jobs'),'Planlanmış görev yok.','dim')
   for(const j of data.jobs){
    const card=document.createElement('section')
    const kind=Array.from($('#kind').options).find(o=>o.value===j.kind).text
    line(card,kind+' · '+date(j.due),'ok')
    line(card,j.prompt||kind)
    line(card,j.running?'Çalışıyor':Array.from($('#period').options).find(o=>+o.value===j.period).text,'dim')
    if(!j.running)action(card,'Kaldır',()=>{if(confirm('Bu plan kaldırılsın mı?'))update({action:'remove',key:j.id})})
    $('#jobs').append(card)
   }
  }
  if(current==='inbox'){
   $('#alerts').replaceChildren()
   if(!data.alerts.length)line($('#alerts'),'Henüz bildirim yok.','dim')
   for(const a of data.alerts){
    const card=document.createElement('section')
    if(!a.seen)card.className='unread'
    line(card,a.title+' · '+date(a.created),a.seen?'dim':'ok')
    line(card,a.body)
    $('#alerts').append(card)
   }
  }
 }
 async function update(payload={action:'list'},fill=false){
  const id=++revision
  try{
   const data=await request(payload)
   if(id!==revision)return
   render(data,fill)
   if(payload.action!=='list')feedback.textContent='Kaydedildi.'
  }catch(err){feedback.textContent=err.message}
 }
 for(const btn of document.querySelectorAll('#dock button'))btn.onclick=()=>{
  current=btn.dataset.open
  for(const id in titles)$('#'+id).hidden=id!==current
  $('#stationTitle').textContent=titles[current];feedback.textContent=''
  if(!$('#due').value){
   const now=new Date(Date.now()+120000)
   $('#due').value=new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  modal.showModal();update({action:'list'},true)
 }
 $('#dismiss').onclick=()=>modal.close()
 modal.onclose=()=>{current=''}
 $('#savePersona').onclick=()=>update({action:'save',name:$('#agentTitle').value,tone:$('#tone').value,instructions:$('#instructions').value})
 $('#kind').onchange=()=>$('#promptLabel').hidden=['news','report'].includes($('#kind').value)
 $('#schedule').onclick=()=>update({action:'add',kind:$('#kind').value,prompt:$('#promptLabel').hidden?'':$('#jobText').value,
  due:Math.floor(new Date($('#due').value).getTime()/1000),period:Number($('#period').value)})
 $('#seen').onclick=()=>update({action:'seen',key:lastId})
 $('#readRobot').onclick=async()=>{
  const out=$('#robotResult');out.textContent='Bağlanıyor…'
  try{const r=await request({action:'robot'});out.textContent=r.active?'Sinyal açık · '+r.pulse+' µs':'Sinyal kapalı'}
  catch(err){out.textContent=err.message}
 }
 $('#runFile').onclick=async()=>{
  const file=$('#upload').files[0]
  if(!file||file.size>8388608||!file.size){feedback.textContent='Geçerli bir dosya seç (en çok 8 MB).';return}
  const ext=file.name.split('.').pop().toLowerCase()
  if(!['txt','md','pdf','docx','jpg','jpeg','webp','png'].includes(ext)){feedback.textContent='Biçim desteklenmiyor.';return}
  const question=$('#question').value.replace(/[\r\n]/g,' ')
  $('#runFile').disabled=true;modal.close()
  const output=line(feed,file.name+' · İnceleniyor…','dim');feed.scrollTop=feed.scrollHeight
  try{
   const result=await post('/analyze/'+ext,new Blob([question+'\n',file]))
   if(!output.isConnected)feed.append(output)
   output.className='ok'
   output.textContent=file.name+(result.limited?' · Kısmi analiz':'')+'\n'+result.answer
   readAnswer(result.answer);update()
  }catch(err){output.className='warn';output.textContent=err.message}
  finally{$('#runFile').disabled=false;$('#upload').value='';feed.scrollTop=feed.scrollHeight}
 }
 update()
 setInterval(()=>{if(!document.hidden)update()},10000)
})()
