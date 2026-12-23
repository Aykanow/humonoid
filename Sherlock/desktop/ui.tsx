import {Article,type NewsItem} from './article'
import {cityIntent} from './city'
import {Eye} from './eye'
import {Intel} from './intel'
import {Atlas} from './atlas'
import {Room} from './room'
import React,{useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {Mic,Send,Volume2,VolumeX,Orbit,Focus,Plus,Minus,Square,AudioLines,Hexagon,Activity} from 'lucide-react'
import {scene} from './scene'

const call=async(op:string,data:object={})=>{
 const r=await (window as any).sherlock.call({op,...data})
 if(r.error)throw Error(r.error)
 return r.value
}
const gestures=['El salla','Sol el salla','Sağa bak','Sola bak','Gülümse','Başını salla','Başlangıç']
function App(){
 const [news,setNews]=useState(false)
 const [article,read]=useState<NewsItem|null>(null)
 const [place,locate]=useState<any>(null),[notice,report]=useState('')
 const [initial,mode]=useState('')
 const [page,go]=useState(0),[epoch,bump]=useState(0)
 const host=useRef<HTMLDivElement>(null),view=useRef<ReturnType<typeof scene>|null>(null)
 const log=useRef<HTMLDivElement>(null),version=useRef(0)
 const [messages,setMessages]=useState<[string,string,NewsItem[]?][]>([['Sherlock','Merhaba, ben Sherlock. “Gize Piramitlerine git” veya “Tokyo’da hava nasıl?” diyebilirsin.']])
 const [text,input]=useState(''),[sound,audio]=useState(true),[busy,status]=useState(''),[online,health]=useState(false)
 const [servo,tab]=useState(false),[board,setBoard]=useState<any>(null),[pending,lock]=useState(false)
 const [angles,update]=useState([0,0,0,0]),[motion,move]=useState(''),[error,warn]=useState('')
 const add=(name:string,msg:string,links?:NewsItem[])=>setMessages(m=>[...m,[name,msg,links]])
 useEffect(()=>{
   try{
    const v=scene(host.current!);view.current=v
    v.update=(p,y,m)=>{update([p[0],p[2],p[3],y].map(Math.round));move(m)}
   }catch(e){warn('3B görünüm açılamadı. WebGL desteğini kontrol et.')}
   const probe=()=>call('health').then(health).catch(()=>health(false))
   probe();const timer=setInterval(probe,15000)
   const key=(e:KeyboardEvent)=>{if(e.key==='Escape')stop()}
   window.addEventListener('keydown',key)
   return ()=>{clearInterval(timer);window.removeEventListener('keydown',key)}
 },[])
 useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[messages,busy,servo])
 const stop=()=>{
   read(null);bump(x=>x+1);version.current++;status('');view.current?.play([])
   call('stop').then(b=>{if('active'in b)setBoard(b)}).catch(()=>{setBoard(null);warn('Kart sinyali doğrulanamadı.')})
 }
 async function submit(raw:string,manual=false){
   const message=raw.trim()
   if(!message)return
   if(/^dur(dur)?[!.]?$/i.test(message)){stop();input('');return}
   if(busy)return
   const key=message.toLocaleLowerCase('tr')
   const research=!manual&&(news||/haberler|haberleri|son dakika|gündem|gelişmeler|araştır/.test(key))
   const target=cityIntent(message)
   if(!manual&&!research&&(target||/göz sistemi|gözü aç|göz ekranı/.test(key))){
     mode(target||'city');input('');go(4);return
   }
   if(!manual&&!research&&/(istihbarat|yangınları göster|uçuşları göster|uyduları göster|depremleri göster)/.test(key)){
     mode(key.includes('türkiye')?'turkey':key.includes('yangın')?'fire':key.includes('uçuş')?'air':key.includes('uydu')?'orbit':key.includes('deprem')?'quake':'')
     input('');go(3);return
   }
   const id=++version.current
   read(null);tab(false);input('');add('Sen',message);status(research?'Haber kaynakları taranıyor…':'Düşünüyor…')
   try{
     const r=await call(manual?'location':'chat',{text:message,sound,place,news:!manual&&news,...(view.current?.state()||{pose:[0,0,0,0,0]})})
     if(id!==version.current)return
     if(r.stopped){view.current?.play([]);return}
     if(r.place){locate(r.place);go(1)}
     else if(page===1&&!manual)go(0)
     report(r.reply)
     add('Sherlock',r.reply,r.sources);if(r.moves.length)view.current?.play(r.moves)
   }catch(e){if(id===version.current){go(0);add('Sistem','Yanıt alınamadı. '+String(e))}}
   finally{if(id===version.current)status('')}
 }
 async function listen(){
   if(busy){stop();return}
   const id=++version.current
   status('Dinliyorum…')
   try{
     const phrase=await call('listen')
     if(id!==version.current)return
     status('');if(phrase)submit(phrase);else {report('Ses anlaşılmadı.');add('Sistem','Ses anlaşılmadı.')}
   }catch(e){if(id===version.current){status('');report(String(e));add('Sistem',String(e))}}
 }
 async function command(cmd:string){
   if(pending)return
   if(cmd==='start'&&!confirm('Servo mekanizmadan ayrılmış ve yüksüz mü? Merkeze hareket edecek.'))return
   lock(true);warn('')
   try{const b=await call('servo',{cmd});if('active'in b)setBoard(b)}
   catch{setBoard(null);warn('Kart bağlantısı yok. Sinyal durumu bilinmiyor.')}
   finally{lock(false)}
 }
 useEffect(()=>{
   if(!board||pending)return
   const timer=setTimeout(()=>command('status'),1000)
   return ()=>clearTimeout(timer)
 },[board,pending])
 return <>
 <header><strong><Hexagon/> SHERLOCK</strong><nav className="modes">{['Asistan','Dünya','Toplantı','İstihbarat','Göz'].map((s,i)=><button key={s} className={page===i?'active':''} onClick={()=>{read(null);mode("");go(i)}}>{s}</button>)}</nav><span/>
 <small className={online?'on':''}>● {online?'Model erişilebilir':'Model çevrimdışı'}</small>
 <small>ESP32  ·  {board?'Bağlı':'Bağlı değil'}</small>
 <button className="stop" onClick={stop}><Square size={13} fill="currentColor"/> Dur <kbd>Esc</kbd></button></header>
 {page===4&&<Eye call={call} initial={initial} epoch={epoch}/>}
 {page===3&&<Intel call={call} initial={initial} open={(i:any)=>{locate({point:i.point,name:i.name,zoom:4});report(i.detail);go(1)}}/>}
 {page===1&&<Atlas call={call} place={place} locate={locate} notice={notice} report={report} busyText={busy} listen={listen} search={(q:string)=>submit(q,true)} send={(t:string)=>{go(0);if(busy)input(t);else submit(t)}}/>}
 <div style={{display:page===2?'contents':'none'}}><Room call={call} epoch={epoch}/></div>
 <main style={{display:page===0?'grid':'none'}}>{article&&page===0&&<Article item={article} call={call} close={()=>read(null)}/>}<section style={{display:article?'none':'flex'}}><div className="tools"><b><Activity size={16}/>{motion||'Simülasyon'}</b><span/>
 <button title="Otomatik dönüş" onClick={()=>view.current?.orbit()}><Orbit/></button>
 <button title="Önden" onClick={()=>view.current?.home()}><Focus/></button>
 <button title="Uzaklaştır" onClick={()=>view.current?.zoom(.9)}><Minus/></button>
 <button title="Yaklaştır" onClick={()=>view.current?.zoom(1.1)}><Plus/></button></div>
 <div className="stage"><div className="ring"/><div ref={host} className="viewport"/><small>SH–04<br/>650 MM</small><small className="hint">Sürükle ve döndür</small></div>
 <div className="meters">{['Baş','Sağ kol','Sol kol','Kamera'].map((s,i)=><div key={s}><small>{s}</small>{angles[i]}°</div>)}</div></section>
 <aside><nav><button className={!servo?'active':''} onClick={()=>tab(false)}>Sohbet</button><button className={servo?'active':''} onClick={()=>tab(true)}>Servo testi</button></nav>
 {servo?<article><h2>ESP32 · Kanal 0</h2><p>Pit-Servo ağına bağlan. Yalnızca mekanizmadan ayrılmış tek servoyu dene.</p>
 <h3>{board?(board.active?board.pulse+' µs':'Sinyal kapalı'):'Kart bağlı değil'}</h3>
 {['connect','start','minus','plus'].map((c,i)=><button key={c} disabled={pending||(i===0?!!board:!board||(i===1?board.active:!board.active))} onClick={()=>command(c)}>{['Kartı bul','Merkeze getir','−25 µs','+25 µs'][i]}</button>)}
 <button className="stop" onClick={stop}>Sinyali kes</button><p>Sinyal kesildiğinde elektrik beslemesi devam eder.</p></article>:<>
 <div className="model"><AudioLines/><small>GPT-OSS 20B</small><span/><button title={sound?'Sesi kapat':'Sesi aç'} onClick={()=>{if(sound)call('mute');audio(!sound)}}>{sound?<Volume2/>:<VolumeX/>}</button></div>
 <button className={news?'active':'news-switch'} aria-pressed={news} onClick={()=>setNews(!news)}>{news?'Haberlerde ara · Açık':'Haberlerde ara'}</button>
 {news&&<small className="notice">Konu kelimeleri Google Haberler’e gider. Özel bilgi yazma.</small>}
 <div className="log" ref={log}>{messages.map(([name,msg,links],i)=><div key={i} className={name==='Sen'?'me':''}><small>{name}</small><p>{msg}</p>{!!links?.length&&<div className="citations">{links.map((r,j)=><button key={r.url} onClick={()=>read(r)}><b>[{j+1}] {r.source}</b>{r.title}<small>{r.date} TSİ · {r.summary?'RSS özeti':'Başlık'}</small></button>)}</div>}</div>)}{busy&&<b>{busy}</b>}</div>
 <form onSubmit={e=>{e.preventDefault();submit(text)}}><button type="button" title="Konuş" onClick={listen}>{busy?<Square/>:<Mic/>}</button>
 <input placeholder={news?'Hangi haberi araştırayım?':'Sherlock’a yaz…'} value={text} maxLength={1000} onChange={e=>input(e.target.value)}/><button disabled={!!busy} title="Gönder" className="active"><Send/></button></form></>}
 </aside></main>
 {error&&<div role="alert">{error}</div>}
 <footer style={{display:page===0?"flex":"none"}}>{gestures.map(m=><button disabled={!!busy} className={motion===m?'active':''} key={m} onClick={()=>submit(m)}>{m}</button>)}</footer></>
}
createRoot(document.querySelector('#root')!).render(<App/>)
