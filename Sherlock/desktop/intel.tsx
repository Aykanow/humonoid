import React,{useEffect,useMemo,useRef,useState} from 'react'
import {geoOrthographic,geoPath,geoGraticule10,geoDistance} from 'd3-geo'
import {feature} from 'topojson-client'
import {json2satrec} from './node_modules/satellite.js/dist/io.js'
import {gstime,propagate} from './node_modules/satellite.js/dist/propagation.js'
import {eciToGeodetic,degreesLat,degreesLong} from './node_modules/satellite.js/dist/transforms.js'
import {Activity,Plane,Flame,Satellite,Volume2,Pause,Play,RefreshCw,Search,Globe,MapPin} from 'lucide-react'

const earth=require('world-atlas/countries-110m.json')
const land=feature(earth,earth.objects.countries),grid=geoGraticule10()
const layers={
 quake:{label:'Depremler',icon:Activity,color:'#ffba64',source:'USGS',note:'Son 24 saatte M2,5 ve üzeri. Erken uyarı sistemi değildir.'},
 fire:{label:'Yangınlar',icon:Flame,color:'#ff6c6c',source:'NASA EONET',note:'En fazla 100 açık yangın kaydı. Kontrollü yakmalar dahil olabilir. Aktif alev tespiti değildir.'},
 air:{label:'Hava trafiği',icon:Plane,color:'#54deff',source:'OpenSky',note:'Havada görülen uçaklar 2° × 2° hücrelerde toplanır. Kapsama eksik olabilir. İşaret hücre merkezidir.'},
 orbit:{label:'Yörünge',icon:Satellite,color:'#c39aff',source:'CelesTrak',note:'ISS ve Tiangong için SGP4 konum tahmini. Kesikli çizgi seçili istasyonun 90 dakikalık yer izidir.'}
}
type Layer=keyof typeof layers
const kinds=Object.keys(layers) as Layer[]
type Point=[number,number]
type Item={kind:Layer,id:string,name:string,point:Point,time:number,detail:string,count?:number,track?:Point[]}
type Data={time:number,rows:any[]}
const coord=([x,y]:Point)=>Math.abs(y).toFixed(1)+'°'+(y<0?'G':'K')+'  '+Math.abs(x).toFixed(1)+'°'+(x<0?'B':'D')
const timestamp=(n:number)=>new Date(n).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const turkey:Point=[35,39]
function station(row:any,now:number):Item[]{
 try{
  const sat=json2satrec(row)
  const calc=(ms:number)=>{
    const date=new Date(ms),state=propagate(sat,date)
    if(!state)throw Error()
    const p=eciToGeodetic(state.position,gstime(date))
    return {point:[degreesLong(p.longitude),degreesLat(p.latitude)] as Point,h:p.height}
  }
  const p=calc(now),epoch=Date.parse(row.EPOCH+'Z')
  if(!Number.isFinite(p.h)||!Number.isFinite(epoch)||Math.abs(now-epoch)>7*86400000)return []
  return [{kind:'orbit',id:String(row.NORAD_CAT_ID),name:row.NORAD_CAT_ID===25544?'ISS · Uluslararası Uzay İstasyonu':'Tiangong',point:p.point,time:now,
    detail:'Tahmini yükseklik '+Math.round(p.h)+' km · Yörünge verisi '+timestamp(epoch),
    track:Array.from({length:91},(_,i)=>calc(now+i*60000).point)}]
 }catch{return []}
}

function GlobeView({items,selected,choose,near,spin,pause,zoom,setZoom}:any){
 const canvas=useRef<HTMLCanvasElement>(null)
 const center=useRef<Point>([26,24]),drag=useRef<number[]|null>(null)
 const hits=useRef<[number,number,Item][]>([])
 const live=useRef({items,selected,spin,zoom})
 live.current={items,selected,spin,zoom}
 useEffect(()=>{if(near)center.current=turkey},[near])
 useEffect(()=>{if(selected)center.current=selected.point},[selected?.id])
 useEffect(()=>{
  const el=canvas.current!,c=el.getContext('2d')!
  const proj=geoOrthographic(),path=geoPath(proj,c)
  let frame=0,prev=0
  function draw(now:number){
   frame=requestAnimationFrame(draw)
   if(document.hidden||now-prev<42)return
   const {items,selected,spin,zoom}=live.current
   if(spin&&!drag.current)center.current=[(center.current[0]+Math.min(now-prev,100)*.002+540)%360-180,center.current[1]]
   prev=now
   const w=el.clientWidth,h=el.clientHeight,d=Math.min(devicePixelRatio,1.6)
   if(!w||!h)return
   if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d)}
   c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h)
   const r=Math.min(w,h)*.439*zoom,x=w/2,y=h/2,origin=center.current
   proj.translate([x,y]).rotate([-origin[0],-origin[1]]).scale(r)
   const bg=c.createRadialGradient(x,y,0,x,y,r)
   bg.addColorStop(0,'#041326');bg.addColorStop(.9,'#09233b');bg.addColorStop(1,'#19536b')
   c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.shadowBlur=27+12*Math.sin(now/950);c.shadowColor='#00c5ff';c.fillStyle=bg;c.fill();c.shadowBlur=0
   c.beginPath();path(land);c.fillStyle='#0b4252';c.fill();c.strokeStyle='#468a99';c.lineWidth=.7;c.stroke()
   c.beginPath();path(grid);c.strokeStyle='#66d9ff33';c.stroke()
   c.beginPath();c.arc(x,y,r+11,0,Math.PI*2);c.setLineDash([1,6]);c.lineWidth=4;c.strokeStyle='#2c7187';c.stroke();c.setLineDash([])
   if(selected?.track){
    c.beginPath();path({type:'LineString',coordinates:selected.track});c.setLineDash([5,4]);c.lineWidth=2;c.strokeStyle=layers.orbit.color;c.stroke();c.setLineDash([])
   }
   hits.current=[]
   const ordered=(items as Item[]).slice().sort((a,b)=>Number(b.kind==='air')-Number(a.kind==='air'))
   for(const item of ordered){
    if(geoDistance(item.point,origin)>Math.PI/2)continue
    const [u,v]=proj(item.point)!
    if(u<0||u>w||v<0||v>h)continue
    hits.current.push([u,v,item])
    const color=layers[item.kind].color
    const radius=item.kind==='air'?1+Math.min(4,Math.sqrt(item.count!)*.43):item.kind==='orbit'?6:3.5
    c.beginPath();c.arc(u,v,radius,0,Math.PI*2);c.fillStyle=item.kind==='air'?color+'ae':color;c.fill()
    if(item.kind!=='air'||item.id===selected?.id){
     c.strokeStyle=item.id===selected?.id?'white':color+'90';c.lineWidth=1.3
     c.beginPath();c.arc(u,v,radius+(item.id===selected?.id?11:4)+1.4*Math.sin(now/550),0,Math.PI*2);c.stroke()
    }
   }
  }
  frame=requestAnimationFrame(draw)
  return ()=>cancelAnimationFrame(frame)
 },[])
 return <canvas ref={canvas} onWheel={e=>{pause();setZoom(Math.max(.75,Math.min(9,zoom*(e.deltaY>0?.9:1.1))))}}
 onPointerDown={e=>{pause();drag.current=[e.clientX,e.clientY,...center.current];e.currentTarget.setPointerCapture(e.pointerId)}}
 onPointerMove={e=>{if(drag.current){const [x,y,a,b]=drag.current;center.current=[a+(x-e.clientX)*.3/zoom,Math.max(-89,Math.min(89,b+(e.clientY-y)*.3/zoom))]}}}
 onPointerUp={e=>{
  if(!drag.current||Math.hypot(e.clientX-drag.current[0],e.clientY-drag.current[1])>5)return
  const hit=hits.current.slice().reverse().find(([x,y])=>Math.hypot(e.nativeEvent.offsetX-x,e.nativeEvent.offsetY-y)<10)
  if(hit)choose(hit[2])
 }} onLostPointerCapture={()=>drag.current=null}/>
}

export function Intel({call,open,initial}:any){
 const [feeds,save]=useState<Partial<Record<Layer,Data>>>({})
 const [errors,fail]=useState<Partial<Record<Layer,boolean>>>({})
 const [now,tick]=useState(Date.now),[near,region]=useState(initial==='turkey'),[spin,rotate]=useState(initial!=='turkey')
 const [layer,filter]=useState<Layer|null>(kinds.includes(initial)?initial:null)
 const [zoom,scale]=useState(near?4:1),[id,select]=useState(''),[text,search]=useState('')
 const [loading,status]=useState(false),[reading,speak]=useState(false)
 const running=useRef(false)
 async function refresh(){
  if(running.current)return
  running.current=true;status(true)
  await Promise.all(kinds.map(async k=>{
   try{
    const raw=await call(k==='quake'?'quakes':'feed',{kind:k})
    const data=k==='quake'?{time:raw.generated,rows:raw.events}:raw
    save(old=>({...old,[k]:data}));fail(old=>({...old,[k]:false}))
   }catch{fail(old=>({...old,[k]:true}))}
  }))
  running.current=false;status(false)
 }
 useEffect(()=>{
  refresh();const t=setInterval(refresh,120000),s=setInterval(()=>tick(Date.now()),5000)
  return ()=>{clearInterval(t);clearInterval(s)}
 },[])
 const all=useMemo(()=>kinds.flatMap(k=>(feeds[k]?.rows||[]).flatMap((r:any):Item[]=>{
  if(k==='orbit')return station(r,now)
  if(!r.point||!r.point.every(Number.isFinite))return []
  if(k==='air')return [{...r,kind:k,name:coord(r.point),detail:r.count+' uçak · 2° × 2° bölge'}]
  if(k==='quake')return [{...r,kind:k,name:'M'+r.mag.toFixed(1)+' · '+r.name,detail:'Derinlik '+r.depth.toFixed(1)+' km'}]
  return [{...r,kind:k}]
 })).filter(i=>!near||geoDistance(turkey,i.point)*6371<=1100),[now,feeds,near])
 const totals=kinds.map(k=>all.filter(i=>i.kind===k).reduce((n,i)=>n+(i.count||1),0))
 const shown=all.filter(i=>(!layer||layer===i.kind)&&(i.name+' '+i.detail).toLowerCase().includes(text.trim().toLowerCase()))
 const selected=shown.find(i=>i.id===id)
 function choose(i:Item){select(i.id);rotate(false);if(i.kind==='orbit')scale(1)}
 const summary=(near?'Türkiye çevresinde':'Küresel veri akışlarında')+' '+kinds.map((k,i)=>!feeds[k]||errors[k]?layers[k].label+' kaynağına ulaşılamadı':totals[i]+' '+['deprem kaydı','açık yangın kaydı','gözlenen uçak','hesaplanan istasyon konumu'][i]).join(', ')+'. Kapsama ve kayıt zamanları kaynağa göre değişir.'
 return <div className="intel">
 <div className="tools"><strong>İSTİHBARAT</strong><span/>
 <button onClick={()=>{region(!near);rotate(near);scale(near?1:4);select('')}}><Globe/>{near?'Tüm dünya':'Türkiye çevresi'}</button>
 <button onClick={async()=>{speak(true);try{await call('read',{text:summary})}finally{speak(false)}}} disabled={loading||reading}><Volume2/>Özeti dinle</button>
 <button title="Kaynakları yenile" disabled={loading} onClick={refresh}><RefreshCw/></button></div>
 <div className="layers">{kinds.map((k,i)=>{
  const {icon:Icon,color,label,source}=layers[k]
  return <button key={k} style={{borderColor:layer===k?color:undefined}} aria-pressed={layer===k} onClick={()=>{filter(layer===k?null:k);search('');select('')}}>
   <Icon style={{color}}/><span>{label}<small>{source} · {errors[k]?'Bağlantı yok':feeds[k]?timestamp(feeds[k]!.time):'Bekliyor'}</small></span>
   <strong style={{color}}>{feeds[k]?totals[i].toLocaleString('tr-TR'):'—'}</strong></button>
 })}</div>
 <div className="workspace"><section className="stage">
 <GlobeView items={shown} selected={selected} choose={choose} near={near} spin={spin} zoom={zoom} setZoom={scale} pause={()=>rotate(false)}/>
 <small>{near?'35°D 39°K  /  1100 KM':'KÜRESEL'}<br/>{layer?layers[layer].label:'TÜM KATMANLAR'}</small>
 <div className="tools"><button title="Dönüş" onClick={()=>rotate(!spin)}>{spin?<Pause/>:<Play/>}</button>
 <button onClick={()=>scale(Math.max(.75,zoom/1.3))}>−</button><button onClick={()=>scale(Math.min(9,zoom*1.3))}>+</button></div>
 </section>
 <aside>
 <form onSubmit={e=>e.preventDefault()}><Search size={18}/><input placeholder="Kayıtlarda ara…" value={text} onChange={e=>search(e.target.value)}/></form>
 <p>{layer?layers[layer].note:'Bir kartla katmanı ayır. Mavi noktalar 2° × 2° uçuş yoğunluğu, mor noktalar tahmini istasyon konumlarıdır.'}</p>
 {selected&&<div className="selected"><b>{selected.name}</b><p>{selected.detail}<br/>{coord(selected.point)} · {timestamp(selected.time)}</p>
 <button onClick={()=>open(selected)}><MapPin/>Dünya ekranında aç</button></div>}
 <div className="log">{shown.slice(0,150).map(i=><button key={i.id} className="quake" onClick={()=>choose(i)}><span><small style={{color:layers[i.kind].color}}>{layers[i.kind].label} · {timestamp(i.time)}</small><br/>{i.name}{i.count?' · '+i.count+' uçak':''}</span></button>)}
 {!shown.length&&<p>{loading?'Veriler alınıyor…':'Bu görünümde kayıt yok.'}</p>}
 {shown.length>150&&<p>İlk 150 kayıt listelendi. Haritada tüm sonuçlar gösterilir.</p>}</div>
 </aside></div></div>
}

