import {City} from './city'
import React,{useEffect,useRef,useState} from 'react'
import {Camera,CameraOff,ScanEye,RefreshCw,Volume2,Globe} from 'lucide-react'
import {geoNaturalEarth1,geoPath} from 'd3-geo'
import {feature} from 'topojson-client'
import {ObjectDetector,FilesetResolver} from '@mediapipe/tasks-vision'

const atlas=require('world-atlas/countries-110m.json')
const land=feature(atlas,atlas.objects.countries)
const projection=geoNaturalEarth1().fitSize([360,178],{type:'Sphere'})
const outline=geoPath(projection)(land) || ''
type Station={id:string,name:string,region:string,point:[number,number]}
export const stations:Station[]=[
 {id:'grca',name:'Büyük Kanyon',region:'Arizona · ABD',point:[-112.11,36.06]},
 {id:'mora',name:'Rainier Dağı',region:'Washington · ABD',point:[-121.74,46.79]},
 {id:'davis',name:'Davis',region:'Antarktika',point:[77.97,-68.58]},
 {id:'mawson',name:'Mawson',region:'Antarktika',point:[62.87,-67.60]},
 {id:'casey',name:'Casey',region:'Antarktika',point:[110.53,-66.28]}
]
const labels='insan|bisiklet|otomobil|motosiklet|uçak|otobüs|tren|kamyon|tekne|trafik ışığı|yangın musluğu|dur levhası|parkmetre|bank|kuş|kedi|köpek|at|koyun|inek|fil|ayı|zebra|zürafa|sırt çantası|şemsiye|el çantası|kravat|bavul|frizbi|kayak|snowboard|top|uçurtma|beyzbol sopası|beyzbol eldiveni|kaykay|sörf tahtası|tenis raketi|şişe|kadeh|bardak|çatal|bıçak|kaşık|kâse|muz|elma|sandviç|portakal|brokoli|havuç|sosisli sandviç|pizza|çörek|pasta|sandalye|kanepe|saksı bitkisi|yatak|masa|tuvalet|televizyon|dizüstü bilgisayar|fare|kumanda|klavye|telefon|mikrodalga|fırın|tost makinesi|lavabo|buzdolabı|kitap|saat|vazo|makas|oyuncak ayı|saç kurutma makinesi|diş fırçası'.split('|')
const names='person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush'.split(',')
function Local({call}:any){
 const video=useRef<HTMLVideoElement>(null),box=useRef<HTMLCanvasElement>(null)
 const [on,toggle]=useState(false),[result,describe]=useState(''),[error,warn]=useState('')
 useEffect(()=>{
  if(!on)return
  let cancelled=false,stream:MediaStream|undefined,detector:ObjectDetector|undefined,timer=0
  const v=video.current!,c=box.current!
  function release(){stream?.getTracks().forEach(t=>t.stop());v.srcObject=null;detector?.close();detector=undefined;clearTimeout(timer)}
  async function start(){
   try{
    stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960},height:{ideal:540}},audio:false})
    if(cancelled){release();return}
    stream.getVideoTracks()[0].onended=()=>{warn('Kamera bağlantısı kesildi.');toggle(false)}
    v.srcObject=stream
    await v.play()
    if(cancelled)return
    describe('Nesne modeli hazırlanıyor…')
    const wasm=await FilesetResolver.forVisionTasks(new URL('node_modules/@mediapipe/tasks-vision/wasm',location.href).href)
    if(cancelled)return
    detector=await ObjectDetector.createFromOptions(wasm,{baseOptions:{modelAssetPath:new URL('efficientdet.tflite',location.href).href},runningMode:'VIDEO',maxResults:8,scoreThreshold:.48})
    if(cancelled){release();return}
    function scan(){
     if(cancelled||!detector)return
     try{
      const counts=new Map<string,number>()
      c.width=v.videoWidth;c.height=v.videoHeight
      const g=c.getContext('2d')!
      g.font='bold 18px Segoe UI';g.lineWidth=3
      for(const detection of detector.detectForVideo(v,performance.now()).detections){
       const b=detection.boundingBox,cat=detection.categories[0]
       if(!b||!cat)continue
       const title=labels[names.indexOf(cat.categoryName)]||cat.categoryName
       counts.set(title,(counts.get(title)||0)+1)
       g.strokeStyle='#66fff4';g.fillStyle='#66fff4'
       g.strokeRect(b.originX,b.originY,b.width,b.height)
       g.fillText(title+' %'+Math.round(cat.score*100),b.originX+6,b.originY+22)
      }
      describe(counts.size?Array.from(counts,([name,count])=>count+' '+name).join(', '):'Henüz bir nesne tanıyamadım.')
      timer=window.setTimeout(scan,300)
     }catch{warn('Görüntü analizi durdu.');toggle(false)}
    }
    scan()
   }catch(e){
    if(!cancelled){console.error(String(e));warn(stream?'Yerel analiz başlatılamadı.':'Kamera açılamadı. Windows kamera iznini ve cihaz bağlantısını kontrol et.');toggle(false)}
   }
  }
  start()
  return ()=>{cancelled=true;release()}
 },[on])
 return <section><div className="tools"><b><ScanEye/> Yerel nesne analizi</b><span/>
 <button className={on?'stop':'active'} onClick={()=>{warn('');describe('');toggle(!on)}}>{on?<CameraOff/>:<Camera/>}{on?'Kamerayı kapat':'Kamerayı aç'}</button></div>
 <div className="lens">{on?<><video muted autoPlay playsInline ref={video}/><canvas ref={box}/></>:<div><CameraOff size={48}/><h2>Kamera kapalı</h2><p>{error||'Kamerayı açınca Sherlock görüntüdeki nesneleri işaretler.'}</p></div>}</div>
 <div className="tools"><b aria-label="Sonuç">{on?result||'Kamera açılıyor…':'Görüntü kaydedilmez veya internete gönderilmez.'}</b><span/>
 {on&&<button disabled={!result} onClick={()=>call('read',{text:result})}><Volume2/> Seslendir</button>}</div></section>
}

function Source({station,call}:any){
 const [src,image]=useState(''),[error,warn]=useState(''),[time,stamp]=useState(''),[round,retry]=useState(0)
 useEffect(()=>{
   let ignore=false
   async function update(){
    try{
     const url=await call('station',{id:station.id})
     if(!ignore){warn('');image(url)}
    }catch{if(!ignore)warn('Kaynak yanıt vermedi.')}
   }
   update()
   const interval=setInterval(update,300000)
   return ()=>{ignore=true;clearInterval(interval)}
 },[station.id,round])
 return <section><div className="tools"><b><Globe/>{station.name} · {station.region}</b><span/><button onClick={()=>retry(round+1)}><RefreshCw/> Yenile</button></div>
 <div className="lens">{error?<p>{error}</p>:src?<img key={round} alt={station.name} src={src} referrerPolicy="no-referrer" onLoad={()=>stamp(new Date().toLocaleTimeString('tr-TR'))} onError={()=>warn('Görüntü alınamadı. Yeniden dene.')}/>:<p>Kamera görüntüsü alınıyor…</p>}</div>
 <div className="credit">{station.region==='Antarktika'?'Australian Antarctic Program':'US National Park Service'} · {time?'Son yükleme '+time:'Bağlantı bekleniyor'}<br/>Fotoğraf 5 dakikada bir kontrol edilir. Çekim zamanı farklı olabilir.</div></section>
}

export function Eye({call,initial,epoch}:any){
 const [id,select]=useState(initial==='local'?'local':'city')
 const current=stations.find(s=>s.id===id)
 return <main className="eye">
 {id==='city'?<City key={epoch} call={call} initial={initial}/>:current?<Source key={id} station={current} call={call}/>:<Local key={epoch} call={call}/>}
 <aside><b><ScanEye/> GÖZ / KAMERA MERKEZİ</b>
 <button className={id==='local'?'active':''} onClick={()=>select('local')}><Camera/> Bilgisayar kameram</button>
 <button className={id==='city'?'active':''} onClick={()=>select('city')}>Şehir yayınları ve videolar</button>
 <small>Fotoğraflar · 5 istasyon</small>
 <svg viewBox="-8 -8 376 194"><path d={outline} fill="#104b60" stroke="#348396" strokeWidth=".5"/>
 {stations.map(s=>{const [x,y]=projection(s.point)!;return <circle key={s.id} cx={x} cy={y} r={s.id===id?6:4} fill={s.id===id?'#ffb656':'#71fbff'} stroke="#051621" onClick={()=>select(s.id)}><title>{s.name}</title></circle>})}</svg>
 <div className="log">{stations.map(s=><button key={s.id} className={id===s.id?'active':''} onClick={()=>select(s.id)}>{s.name}<span/>{s.region}</button>)}</div>
 </aside></main>
}
