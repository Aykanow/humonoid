const labels={queued:'Sırada',running:'Çalışıyor',completed:'Tamamlandı',interrupted:'Yarım kaldı',
 cancelled:'İptal edildi',error:'Hata',idle:'Hazır',local:'Yerel mod',offline:'Bağlantı yok',
 planning:'Planlıyor',executing:'Araç çalışıyor',generating:'Yanıtlıyor'}
function mode(state){
 $('#mode').textContent=(labels[state]||state).toLocaleUpperCase('tr')
 $('#orb').dataset.state=state
}

const recognition=window.SpeechRecognition||window.webkitSpeechRecognition
const speaker=window.speechSynthesis
const mic=$('#mic'),say=$('#speak'),notice=$('#voiceStatus')
let listening=false,spoken=false
if(recognition){
 const speech=new recognition()
 speech.lang='tr-TR'
 speech.onstart=()=>{listening=true;mic.textContent='■ Durdur';notice.textContent='Dinleniyor…'}
 speech.onresult=e=>{
  input.value=e.results[0][0].transcript.slice(0,4000)
  input.focus();notice.textContent='Metni kontrol edip Gönder’e bas.'
 }
 speech.onerror=e=>{notice.textContent='Ses alınamadı · '+e.error}
 speech.onend=()=>{
  listening=false;mic.textContent='◉ Konuş'
  if(notice.textContent==='Dinleniyor…')notice.textContent='Dinleme durdu.'
 }
 mic.onclick=()=>{
  if(listening){speech.stop();return}
  if(!confirm('Tarayıcı sesini çevrimiçi tanıma hizmetine iletebilir. Mikrofon açılsın mı?'))return
  speaker?.cancel()
  try{speech.start()}catch{notice.textContent='Mikrofon başlatılamadı.'}
 }
}else{
 mic.disabled=true;notice.textContent='Bu tarayıcıda konuşma tanıma yok.'
}
say.disabled=$('#silent').disabled=!speaker
say.onclick=()=>{
 spoken=!spoken;say.setAttribute('aria-pressed',String(spoken))
 say.textContent=spoken?'Sesli yanıt açık':'Sesli yanıt kapalı'
 if(!spoken)speaker.cancel()
}
$('#silent').onclick=()=>speaker.cancel()
function readAnswer(text){
 if(!spoken||listening)return
 speaker.cancel()
 const speech=new SpeechSynthesisUtterance(text)
 speech.lang='tr-TR'
 speech.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))notice.textContent='Seslendirilemedi · '+e.error}
 speaker.speak(speech)
}

const panel=$('#records'),editor=$('#editor'),filter=$('#filter'),find=$('#find')
let view,offset=0,editing=null,serial=0,timer
filter.add(new Option('Tüm durumlar',''))
for(const key of ['running','queued','completed','interrupted','cancelled','error'])
 filter.add(new Option(labels[key],key))

async function request(data){
 const response=await fetch('/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await response.json()
 if(!response.ok)throw new Error(typeof result.detail==='string'?result.detail:'Kayıt işlemi başarısız.')
 return result
}
function edit(row){
 editing=row?.id??null
 $('#issue').textContent=''
 $('#content').value=row?.content??''
 $('#category').value=row?.category??'general'
 $('#importance').value=row?.importance??0.5
 editor.showModal()
}
function action(box,title,handler){
 const b=document.createElement('button');b.textContent=title;b.onclick=handler;box.append(b)
}
async function changed(){
 if(ws.readyState===WebSocket.OPEN&&!send.disabled)ws.send('/durum')
 await loadRows()
}
async function loadRows(){
 const generation=++serial
 $('#message').textContent=''
 try{
  const result=await request({action:view,query:find.value,state:filter.value,offset})
  if(generation!==serial)return
  if(!result.rows.length&&offset){offset-=20;return loadRows()}
  const box=$('#rows');box.replaceChildren()
  if(!result.rows.length)line(box,'Eşleşen kayıt yok.','dim')
  for(const row of result.rows){
   const card=document.createElement('div');box.append(card)
   const date=new Date(row.created_at).toLocaleString('tr-TR')
   if(view==='tasks'){
    line(card,labels[row.state]+' · %'+row.progress+' · '+date,row.state==='interrupted'?'warn':'dim')
    line(card,row.title)
   }else{
    line(card,row.category+' · '+row.importance+' · '+date,'dim')
    line(card,row.content)
    action(card,'Düzenle',()=>edit(row))
    action(card,'Sil',async()=>{
     if(!confirm('Kalıcı hafızadaki bu kayıt silinsin mi? Sohbet geçmişi korunur.\n'+row.content.slice(0,90)))return
     try{await request({action:'delete',key:row.id});await changed()}
     catch(err){$('#message').textContent=err.message}
    })
   }
  }
  $('#page').textContent='Sayfa '+(offset/20+1)
  $('#prev').disabled=offset===0;$('#next').disabled=!result.more
 }catch(err){if(generation===serial)$('#message').textContent=err.message}
}
function showList(name){
 view=name;offset=0;find.value='';filter.value=''
 $('#heading').textContent=name==='tasks'?'Görev geçmişi':'Kalıcı hafıza'
 filter.hidden=name!=='tasks';$('#newMem').hidden=name==='tasks'
 $('#rows').replaceChildren();panel.showModal();loadRows()
}
$('#manageTasks').onclick=()=>showList('tasks')
$('#manageMem').onclick=()=>showList('memories')
$('#prev').onclick=()=>{offset=Math.max(0,offset-20);loadRows()}
$('#next').onclick=()=>{offset+=20;loadRows()}
$('#refresh').onclick=loadRows
filter.onchange=()=>{offset=0;loadRows()}
find.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{offset=0;loadRows()},200)}
$('#newMem').onclick=()=>edit(null)
$('#discard').onclick=()=>editor.close()
$('#closeList').onclick=()=>panel.close()
$('#entry').onsubmit=async e=>{
 e.preventDefault()
 try{
  await request({action:'save',key:editing,content:$('#content').value,
                 category:$('#category').value,importance:Number($('#importance').value)})
  editor.close();offset=0;find.value='';await changed()
 }catch(err){$('#issue').textContent=err.message}
}
connect()
