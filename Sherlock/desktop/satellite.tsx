import React,{useEffect,useRef,useState} from 'react'
import * as L from 'leaflet'
import {Globe,LocateFixed,Satellite as Icon} from 'lucide-react'

export function Satellite({place,back}:{place:{point:[number,number],name:string,zoom:number},back:()=>void}){
 const host=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null)
 const [lon,lat]=place.point
 const polar=Math.abs(lat)>85.0511
 const initial=place.zoom<2?4:place.zoom===4?12:15
 const [state,set]=useState('Görüntüler yükleniyor…')
 const [retry,reload]=useState(0)
 useEffect(()=>{
   if(polar){set('Bu haritanın kutup sınırı 85,05°. Seçilen nokta için küre görünümünü kullan.');return}
   const m=L.map(host.current!,{attributionControl:false,minZoom:2,maxZoom:19,worldCopyJump:true}).setView([lat,lon],initial)
   map.current=m
   const layer=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19})
   let failed=false
   layer.on('loading',()=>{failed=false;set('Görüntüler yükleniyor…')})
   layer.on('tileerror',()=>{failed=true;set('Görüntü eksik. Uzaklaştır veya yeniden dene.')})
   layer.on('load',()=>{if(!failed)set('')})
   layer.addTo(m)
   const name=document.createElement('span')
   name.textContent=place.name.split(',')[0]
   L.circleMarker([lat,lon],{radius:8,color:'#fff',weight:2,fillColor:'#00e7ff',fillOpacity:.6})
     .bindTooltip(name,{permanent:true,direction:'top',offset:[0,-10]}).addTo(m)
   L.control.scale({imperial:false}).addTo(m)
   const resize=new ResizeObserver(()=>m.invalidateSize())
   resize.observe(host.current!)
   return ()=>{resize.disconnect();map.current=null;m.remove()}
 },[lon,lat,initial,place.name,retry])
 return <section className="sat">
   <div className="tools"><b><Icon size={18}/>Uydu</b><span/>
   <button disabled={polar} onClick={()=>map.current?.setView([lat,lon],initial)}><LocateFixed/>Konuma dön</button>
   <button onClick={back}><Globe/>Küreye dön</button></div>
   <div className="satview" ref={host}/>
   {state&&<div className="tools">{state}{!polar&&state.includes('eksik')&&<button onClick={()=>reload(retry+1)}>Yeniden dene</button>}</div>}
   <div className="credit">Uydu ve hava görüntüleri · Canlı yayın değildir<br/>Kaynak: Esri, Vantor, Earthstar Geographics, and the GIS User Community · Leaflet</div>
 </section>
}
