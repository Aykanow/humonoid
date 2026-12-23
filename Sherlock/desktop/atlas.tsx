import {Satellite} from './satellite'
import React,{useState,useEffect,useRef} from 'react'
import {geoOrthographic,geoPath,geoGraticule10,geoDistance} from 'd3-geo'
import {feature} from 'topojson-client'
import {RefreshCw,Plus,Minus,LocateFixed,Pause,Play,Mic,Search,Square} from 'lucide-react'
const map=require('world-atlas/countries-110m.json')
const grid=geoGraticule10()
const countries=feature(map,map.objects.countries)
type Point=[number,number]
type Quake={id:string,point:Point,depth:number,name:string,mag:number,time:number}
const date=(time:number)=>new Date(time).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
export function Atlas({call,send,place,locate,notice,report,busyText,listen,search}:any){
 const [layer,switchTo]=useState<'globe'|'traffic'|'satellite'>('globe')
 const satellite=layer==='satellite', traffic=layer==='traffic'
 const toggle=(on:boolean)=>switchTo(on?'satellite':'globe')
 const [revision,reload]=useState(0)
 useEffect(()=>{if(!place)toggle(false);else if(place.traffic)switchTo('traffic')},[place])
 const [query,type]=useState('')
 useEffect(()=>{
   if(place){focus(place.point);scale(place.zoom);select('');region(false)}
 },[place])
 const ref=useRef<HTMLCanvasElement>(null)
 const [feed,set]=useState<{events:Quake[],generated:number}>({events:[],generated:0})
 const [error,fail]=useState(''),[loading,busy]=useState(false),[size,resize]=useState([800,600])
 const [center,focus]=useState<Point>([29,28]),[zoom,scale]=useState(1),[min,filter]=useState(2.5)
 const [id,select]=useState(''),[near,region]=useState(false)
 const markers=useRef<[number,number,Quake][]>([])
 const drag=useRef<number[]|null>(null)
 const [spin,setSpin]=useState(true)
 const resumeAt=useRef(0)
 const rotating=spin&&!place&&!near&&!id&&zoom<=1.25&&layer==='globe'
 useEffect(()=>{
   if(!rotating)return
   let last=performance.now(),frame=0
   function step(now:number){
     frame=requestAnimationFrame(step)
     if(document.hidden||drag.current||now<resumeAt.current){last=now;return}
     if(now-last<33)return
     const delta=Math.min(now-last,100)*.002
     last=now
     focus(([lon,lat])=>[((lon+delta+540)%360)-180,lat])
   }
   frame=requestAnimationFrame(step)
   return ()=>cancelAnimationFrame(frame)
 },[rotating])
 async function refresh(){
  busy(true)
  try{set(await call('quakes'));fail('')}catch{fail('USGS bağlantısı kurulamadı.')}finally{busy(false)}
 }
 useEffect(()=>{
  refresh();const timer=setInterval(refresh,300000)
  const ro=new ResizeObserver(([e])=>resize([e.contentRect.width,e.contentRect.height]))
  ro.observe(ref.current!)
  return ()=>{clearInterval(timer);ro.disconnect()}
 },[])
 const list=feed.events.filter(q=>q.mag>=min&&(!near||geoDistance(q.point,[35,39])*6371<1100))
 const current=list.find(q=>q.id===id)
 function choose(q:Quake){toggle(false);select(q.id);focus(q.point);scale(Math.max(zoom,1.35))}
 useEffect(()=>{
  const [w,h]=size,canvas=ref.current!
  if(!w||!h)return
  const d=devicePixelRatio
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)
  }
  const ctx=canvas.getContext('2d')!
  ctx.setTransform(d,0,0,d,0,0)
  ctx.clearRect(0,0,w,h)
  ctx.shadowBlur=0
  const r=Math.min(w,h)*.425*zoom,x=w/2,y=h/2
  const projection=geoOrthographic().translate([x,y]).rotate([-center[0],-center[1]]).scale(r)
  const path=geoPath(projection,ctx)
  const ocean=ctx.createRadialGradient(x,y,0,x,y,r)
  ocean.addColorStop(0,'#041524');ocean.addColorStop(.88,'#08253d');ocean.addColorStop(1,'#146889')
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=ocean;ctx.shadowColor='#21beff';ctx.shadowBlur=36;ctx.fill();ctx.shadowBlur=0
  ctx.beginPath();path(countries);ctx.fillStyle='#0c5366';ctx.fill();ctx.strokeStyle='#4ec9c7';ctx.lineWidth=.65;ctx.stroke()
  ctx.beginPath();path(grid);ctx.strokeStyle='#72e4ff40';ctx.stroke()
  ctx.beginPath();ctx.arc(x,y,r+10,0,Math.PI*2);ctx.setLineDash([1,6]);ctx.lineWidth=4;ctx.strokeStyle='#268ead';ctx.stroke();ctx.setLineDash([])
  markers.current=[]
  for(const q of list){
   if(geoDistance(q.point,center)>Math.PI/2)continue
   const [u,v]=projection(q.point)!
   const color=q.mag>=5?'#ff7866':'#ffd288'
   markers.current.push([u,v,q])
   ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=9
   ctx.beginPath();ctx.arc(u,v,Math.max(3,q.mag-1),0,Math.PI*2);ctx.fill();ctx.shadowBlur=0
   ctx.beginPath();ctx.arc(u,v,q.id===id?16:q.mag+3,0,Math.PI*2);ctx.strokeStyle=q.id===id?'white':color+'91';ctx.lineWidth=1;ctx.stroke()
  }
  if(place&&geoDistance(place.point,center)<=Math.PI/2){
   const [px,py]=projection(place.point)!
   ctx.strokeStyle='#eaffff';ctx.lineWidth=2;ctx.shadowColor='#14ffff';ctx.shadowBlur=9
   for(const r of [6,15]){ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.stroke()}
   ctx.fillStyle='#fff';ctx.font='bold 15px Segoe UI';ctx.textAlign='center'
   ctx.fillText(place.name.split(',')[0],px,py-26,w*.65)
  }
 },[size,feed,center,zoom,min,id,near,place])
 const clamp=(v:number)=>scale(Math.min(6,Math.max(.75,v)))
 const stale=Date.now()-feed.generated>1800000
 return <main className="atlas">{satellite&&place&&<Satellite place={place} back={()=>toggle(false)}/>}{traffic&&place&&<section className="sat">
 <div className="tools"><b>Trafik · Waze</b><span/><button onClick={()=>reload(n=>n+1)}><RefreshCw/>Yenile</button><button onClick={()=>toggle(false)}>Küreye dön</button></div>
 <iframe key={revision} title="Waze trafik haritası" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" style={{flex:1,width:'100%',border:0,borderRadius:12}} src={'https://embed.waze.com/tr/iframe?zoom=14&lat='+place.point[1]+'&lon='+place.point[0]+'&pin=1'}/>
 <div className="credit">Waze · Trafik verisi bölgeye göre değişir. İşaret olmaması yolun açık olduğunu göstermez.</div>
 </section>}<section style={{display:(traffic||satellite)&&place?'none':'flex'}}>
 <div className="tools"><b>{place?'Dünya · Konum':'Depremler · Son 24 saat'}</b><span/>
 <button title={rotating?'Dönüşü durdur':'Dönüşü başlat'} aria-label={rotating?'Dönüşü durdur':'Dönüşü başlat'} onClick={()=>{
   if(rotating){setSpin(false);return}
   if(place){locate(null);report('')}
   region(false);select('');scale(1);resumeAt.current=0;setSpin(true)
 }}>{rotating?<Pause/>:<Play/>}</button>
 <button onClick={()=>{locate(null);report("");region(!near);focus([35,39]);scale(near?1:3.5);select('')}}><LocateFixed/>{near?'Tüm dünya':'Türkiye çevresi'}</button>
 <button title="Uzaklaştır" onClick={()=>clamp(zoom/1.25)}><Minus/></button><button title="Yaklaştır" onClick={()=>clamp(zoom*1.25)}><Plus/></button></div>
 <div className="stage">
 {zoom<=1.25&&<div className="atmosphere" style={{width:Math.min(...size)*.85*zoom,animationPlayState:spin?"running":"paused"}}/>}
 <canvas ref={ref} data-longitude={center[0].toFixed(3)} onWheel={e=>clamp(zoom*(e.deltaY>0?.9:1.1))}
 onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current=[e.clientX,e.clientY,...center]}}
 onPointerMove={e=>{if(drag.current){const [x,y,a,b]=drag.current;focus([a+(x-e.clientX)*.28/zoom,Math.min(89,Math.max(-89,b+(e.clientY-y)*.28/zoom))])}}}
 onLostPointerCapture={()=>{drag.current=null;resumeAt.current=performance.now()+3500}}
 onPointerUp={e=>{if(!drag.current||Math.hypot(e.clientX-drag.current[0],e.clientY-drag.current[1])>5)return
 const p=markers.current.find(([x,y])=>Math.hypot(x-e.nativeEvent.offsetX,y-e.nativeEvent.offsetY)<12);if(p)choose(p[2])}}/>
 <small>{near?'35°D 39°K · 1100 KM':'KÜRESEL'}<br/>USGS / M{min}+</small><small className="hint">Sürükle · Yakınlaştır · Nokta seç</small></div>
 <div className="meters"><div><small>Olay</small>{feed.generated?list.length:'—'}</div><div><small>En büyük</small>{list.length?'M '+Math.max(...list.map(q=>q.mag)).toFixed(1):'—'}</div><div><small>Kaynak zamanı</small>{feed.generated?date(feed.generated):'—'}</div></div></section>
 <aside className="geo">
 <form onSubmit={e=>{e.preventDefault();if(query.trim()){search(query);type('')}}}>
 <button type="button" title="Konuş" onClick={listen}>{busyText?<Square/>:<Mic/>}</button>
 <input aria-label="Yer adı" placeholder="Yer adı veya yapı ara" value={query} onChange={e=>type(e.target.value)} maxLength={100}/>
 <button className="active" title="Bul" disabled={!!busyText}><Search/></button></form>
 <small>Yer arama · © OpenStreetMap katkıcıları</small>
 {(busyText||notice)&&<p>{busyText||notice}</p>}
 {place&&<div className="selected"><b>{place.name}</b>
 <p>{place.point[1].toFixed(4)}°, {place.point[0].toFixed(4)}°</p>
 {place.time&&<p>Open-Meteo · {place.time}</p>}
 <div className="tools"><button className={satellite?'active':''} onClick={()=>toggle(!satellite)}>{satellite?'Küre':'Uydu'}</button><button className={traffic?'active':''} onClick={()=>switchTo(traffic?'globe':'traffic')}>{traffic?'Küre':'Trafik'}</button></div>
 {!!place.choices?.length&&<details><summary>Diğer eşleşmeler</summary>{place.choices.map((p:any,i:number)=><button key={i} onClick={()=>{locate(p);report('')}}>{p.name}</button>)}</details>}
 <button onClick={()=>{toggle(false);locate(null);report('');scale(1)}}>Konumu temizle</button></div>}
 <div className="tools"><b>USGS · 24 saat</b><span/><button title="Yenile" disabled={loading} onClick={refresh}><RefreshCw/></button></div>
 <nav>{[2.5,4,5].map(n=><button key={n} className={min===n?'active':''} onClick={()=>filter(n)}>M{n}+</button>)}</nav>
 <p>{error|| (loading?'Güncelleniyor…':stale?'Veri güncel olmayabilir.':'5 dakikada bir yenilenir.')} Uyarı sistemi değildir.</p>
 {current&&<div className="selected"><b>M{current.mag.toFixed(1)} · {current.name}</b><p>{date(current.time)} · {current.depth.toFixed(1)} km derinlik</p>
 <button onClick={()=>send('Bu USGS kaydını kısaca açıkla. Tahmin yapma. '+JSON.stringify(current))}>Sherlock’a sor</button></div>}
 <div className="log">{list.length===0&&feed.generated>0&&<p>Bu filtreye uyan kayıt yok.</p>}{list.map(q=><button key={q.id} className="quake" onClick={()=>choose(q)}><strong style={{color:q.mag>=5?'#ff7866':'#ffd288'}}>{q.mag.toFixed(1)}</strong><span>{q.name}<br/><small>{date(q.time)}</small></span></button>)}</div></aside></main>
}
