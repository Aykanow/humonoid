import React,{useRef,useState,useEffect} from 'react'
import {ArrowLeft,RefreshCw,Search,Radio,Video,X} from 'lucide-react'

const quick=[
 ['istanbul','İstanbul','Haliç'],['tokyo','Tokyo','Shibuya'],['paris','Paris','Eyfel Kulesi'],
 ['roma','Roma','Trevi Çeşmesi'],['newyork','New York','Times Square'],['londra','Londra','Abbey Road']
]
const istanbul=[['istanbul','Haliç'],['sahil','Gümüşyaka'],['meydan','Gümüşyaka Meydanı'],['eminonu','Eminönü turu'],['bogaz','Boğaz turu']]
const isIstanbul=(s:string)=>/istanbul|haliç|gümüşyaka|eminönü/i.test(s.toLocaleLowerCase('tr'))
type Request={city:string,mode:string,key:string}

export function cityIntent(message:string){
 const text=message.trim().toLocaleLowerCase('tr').replace(/[.!?]+$/,'')
 if(!/(kamera|canlı yayın|video|webcam|canli yayin)/.test(text)||!/(aç|izle|göster|ara|bul|bak|getir)/.test(text))return null
 if(/bilgisayar|kameram|yerel kamera/.test(text))return 'local'
 const city=text.replace(/^(?:sherlock|şerlok)[, ]+/,'').replace(/^(?:bana|lütfen) +/,'')
  .split(/\b(?:canlı|canli|vide[oó]|kamera|webcam|şehir kamera|şehir video|yayın)/)[0]
  .replace(/[’'](?:da|de|ta|te|daki|deki|taki|teki|ın|in|un|ün|nın|nin|nun|nün|a|e|ya|ye)$/,'')
  .replace(/\s+(?:da|de|daki|deki|için|ait|şehrinin|şehrindeki|şehir|bir|canlı)$/,'').trim()
 if(city.length>90)return 'city'
 return (text.includes('video')&&!/canlı|canli/.test(text)?'videos:':'live:')+city
}

export function City({call,initial}:any){
 const [kind,...words]=String(initial||'').split(':')
 const start=words.join(':')
 const [city,input]=useState(start||'İstanbul')
 const [req,set]=useState<Request|null>(()=>start?{city:start,mode:kind==='live'&&isIstanbul(start)?'istanbul':kind,key:crypto.randomUUID()}:null)
 const [state,status]=useState('')
 const area=useRef<HTMLDivElement>(null)
 const mode=req?.mode||'live'
 const [choice,choose]=useState(kind==='videos'?'videos':'live')
 function open(name:string,type:string){
   if(!name.trim())return
   input(name.trim())
   set({city:name.trim(),mode:type,key:crypto.randomUUID()})
 }
 useEffect(()=>{
   if(!req||!area.current)return
   const el=area.current
   const bounds=()=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height]}
   const op=(action:string)=>call('media',{...req,action,bounds:bounds()})
   let valid=true
   status('Kaynak yükleniyor…')
   op('open').then(()=>{if(valid)status('')}).catch(()=>{if(valid)status('Kaynağa erişilemedi. Başka bir arama veya yayın dene.')})
   const observer=new ResizeObserver(()=>op('resize'))
   observer.observe(el)
   const resize=()=>op('resize')
   window.addEventListener('resize',resize)
   const exit=(window as any).sherlock.onExit(()=>set(null))
   return ()=>{valid=false;observer.disconnect();window.removeEventListener('resize',resize);exit();op('close')}
 },[req])
 return <section className="city">
 <form onSubmit={e=>{e.preventDefault();open(city,choice)}}>
 <Search size={18}/><input aria-label="Şehir veya meydan" maxLength={90} value={city} onChange={e=>input(e.target.value)} placeholder="Şehir veya meydan yaz…"/>
 <button type="button" className={choice==='live'?'active':''} onClick={()=>{choose('live');open(city,'live')}}><Radio/>Canlı</button>
 <button type="button" className={choice==='videos'?'active':''} onClick={()=>{choose('videos');open(city,'videos')}}><Video/>Videolar</button>
 <button disabled={!city.trim()}>Ara</button></form>
 {isIstanbul(city)&&<div className="shortcuts">{istanbul.map(([code,label],i)=><button className={mode===code?'active':''} key={code} onClick={()=>open('İstanbul',code)}>{i<3?<Radio/>:<Video/>}{label}</button>)}</div>}
 {req?<><div className="tools">
 <button title="Geri" onClick={()=>call('media',{action:'back',key:req.key})}><ArrowLeft/></button>
 <b>{['sahil','meydan'].includes(mode)||quick.some(q=>q[0]===mode&&mode!=='tokyo')?'SkylineWebcams':'YouTube'} · {istanbul.find(([code])=>code===mode)?.[1]||req.city}</b><span/>
 <button title="Aramaya dön" onClick={()=>open(req.city,mode)}>Başa dön</button>
 <button title="Yenile" onClick={()=>call('media',{action:'reload',key:req.key})}><RefreshCw/></button>
 <button title="Yayını kapat" onClick={()=>set(null)}><X/></button>
 </div><div ref={area} className="screen">{state}</div></>:<div className="directory">
 <small>GÖZ   /   ŞEHİR YAYINLARI</small>
 <h2>Nereyi izlemek istiyorsun?</h2>
 <p>Yukarıya şehir adını yaz veya bir yayın sayfası seç.</p>
 <div>{quick.map(([id,name,place])=><button key={id} onClick={()=>open(name,id)}>
 <Radio/><b>{name}</b>{place}<small>{id==='tokyo'?'YouTube · ANN':'SkylineWebcams'}</small></button>)}</div>
 </div>}
 <div className="credit">Canlı arama YouTube’un yayın filtresini kullanır. Yayın durumunu oynatıcıdaki CANLI işaretinden kontrol et. Şehir adı arama sağlayıcısına iletilir.</div>
 </section>
}
