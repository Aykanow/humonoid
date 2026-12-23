import {viewer} from './media'
import {app,BrowserWindow,ipcMain} from 'electron'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {writeFileSync} from 'node:fs'

const sources = {
  fire:'https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=100',
  air:'https://opensky-network.org/api/states/all',
  orbit:'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=JSON'
}
type Source=keyof typeof sources
const cache=new Map<Source,{until:number,task:Promise<any>}>()
async function fetchFeed(kind:Source){
 const res=await fetch(sources[kind],{signal:AbortSignal.timeout(20000)})
 if(!res.ok)throw Error(String(res.status))
 const raw=await res.json(),time=Date.now()
 if(kind==='orbit')return {time,rows:raw.filter((row:any)=>[25544,48274].includes(row.NORAD_CAT_ID))}
 if(kind==='fire'){
   return {time,rows:raw.events.flatMap((e:any)=>{
     const g=e.geometry.filter((a:any)=>a.type==='Point').at(-1)
     return g?[{id:e.id,name:e.title,point:g.coordinates,time:Date.parse(g.date),detail:'NASA EONET · Açık kayıt'}]:[]
   })}
 }
 const bins=new Map<string,any>()
 for(const a of raw.states||[]){
   const x=a[5],y=a[6]
   if(a[8]||!Number.isFinite(x)||!Number.isFinite(y)||!a[3]||raw.time-a[3]>120)continue
   const lon=Math.floor(x/2)*2+1,lat=Math.floor(y/2)*2+1,key=lat+','+lon
   if(!bins.has(key))bins.set(key,{id:'air'+key,point:[lon,lat],time:raw.time*1000,count:0})
   bins.get(key).count++
 }
 return {time:raw.time*1000,rows:Array.from(bins.values()).sort((a,b)=>b.count-a.count)}
}
function feed(kind:Source){
 const prev=cache.get(kind)
 if(prev&&prev.until>Date.now())return prev.task
 const task=fetchFeed(kind)
 const record={task,until:Date.now()+(kind==='orbit'?7200000:kind==='air'?120000:300000)}
 cache.set(kind,record)
 task.catch(()=>{record.until=Date.now()+60000})
 return task
}

async function station(id:string){
 const parks:Record<string,string>={grca:'webcams-grca/camera.jpg',mora:'webcams-mora/east.jpg'}
 if(Object.hasOwn(parks,id))return 'https://www.nps.gov/'+parks[id]+'?v='+Math.floor(Date.now()/300000)
 if(!['casey','davis','mawson'].includes(id))throw Error('source')
 const r=await fetch('https://www.antarctica.gov.au/antarctic-operations/webcams/'+id+'/',{signal:AbortSignal.timeout(10000)})
 const src=(await r.text()).match(/https:\/\/images\.antarctica\.gov\.au\/webcams\/[a-z]+\/[0-9/]+[A-Z]\d+s\.jpg/)?.[0]
 if(!src||!src.includes('/'+id+'/'))throw Error('camera')
 return src
}

app.whenReady().then(async()=>{
 const worker=spawn(process.env.SHERLOCK_PYTHON||'python',['-B','-X','utf8','bridge.py'],{cwd:join(__dirname,'..'),windowsHide:true})
 let seq=0,dead=false
 const waiting=new Map<number,(v:unknown)=>void>()
 const fail=()=>{dead=true;for(const cb of waiting.values())cb({error:'Python hizmeti kapandı.'});waiting.clear()}
 worker.on('error',fail).on('exit',fail)
 worker.stderr.pipe(process.stderr)
 createInterface({input:worker.stdout}).on('line',line=>{
   try{const res=JSON.parse(line);waiting.get(res.id)?.(res);waiting.delete(res.id)}catch{console.error(line)}
 })
 ipcMain.handle('call',(event,data)=>new Promise(resolve=>{
    if(event.senderFrame!==win.webContents.mainFrame)return resolve({error:'Geçersiz pencere'})
    if(data.op==='media'){
      media(data).then(value=>resolve({value})).catch(()=>resolve({error:'Yayın açılamadı.'}))
      return
    }
    if(data.op==='station'){
      station(data.id).then(value=>resolve({value})).catch(()=>resolve({error:'Kamera yanıt vermedi.'}))
      return
    }
    if(data.op==='feed'&&Object.hasOwn(sources,data.kind)){
      feed(data.kind).then(value=>resolve({value})).catch(()=>resolve({error:'Kaynağa erişilemedi.'}))
      return
    }
    if(data.op==='quakes'){
      fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',{signal:AbortSignal.timeout(12000)})
        .then(r=>r.json()).then(doc=>resolve({value:{generated:doc.metadata.generated,
          events:doc.features.filter((f:any)=>f.properties.type==='earthquake'&&Number.isFinite(f.properties.mag)).map((f:any)=>({
            id:f.id,point:f.geometry.coordinates.slice(0,2),depth:f.geometry.coordinates[2],
            mag:f.properties.mag,name:f.properties.place||f.id,time:f.properties.time
          }))}})).catch(()=>resolve({error:'USGS bağlantısı kurulamadı.'}))
      return
    }
    if(dead)return resolve({error:'Python başlatılamadı.'})
    const id=++seq
    waiting.set(id,resolve)
    worker.stdin.write(JSON.stringify({...data,id})+'\n')
 }))
 const win=new BrowserWindow({width:1320,height:840,minWidth:970,minHeight:660,autoHideMenuBar:true,backgroundColor:'#050e18',webPreferences:{backgroundThrottling:false,offscreen:process.argv.includes("--preview"),preload:join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 const media=viewer(win)
 const ses=win.webContents.session
 ses.setPermissionRequestHandler((wc,perm,cb,info)=>{
   cb(perm==='media'&&wc===win.webContents&&info.isMainFrame&&info.requestingUrl===wc.getURL()&&
      'mediaTypes' in info&&info.mediaTypes?.length===1&&info.mediaTypes[0]==='video')
 })
 ses.setPermissionCheckHandler((wc,perm,origin,info)=>perm==='media'&&wc===win.webContents&&origin.startsWith('file:')&&info.mediaType==='video')
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.on('closed',()=>{worker.stdin.end();app.quit()})
 win.webContents.on('before-input-event',(_,key)=>{if(key.type==='keyDown'&&key.key==='F11')win.setFullScreen(!win.isFullScreen())})
 await win.loadFile(join(__dirname,'index.html'))
 if(process.argv.includes('--preview')){
   const test = async (s:string)=>win.webContents.executeJavaScript(s)
   if(process.argv.includes('--news-test')){
     await test("document.querySelector('.model button').click()")
     await test("document.querySelector('.news-switch').click()")
     await test("(()=>{const i=document.querySelector('main input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Bugün İstanbul’da neler oldu?');i.dispatchEvent(new Event('input',{bubbles:true}))})()")
     await test("document.querySelector('main form').requestSubmit()")
     for(let i=0;i<160;i++){
       await new Promise(r=>setTimeout(r,1000))
       if(await test("document.querySelector('.log').children.length>=3&&!document.querySelector('main form button:last-child').disabled"))break
     }
     console.log(await test("document.querySelector('.log').innerText.slice(-950)"))
     await test("document.querySelector('.citations button')?.click()")
     await new Promise(r=>setTimeout(r,4000))
     console.log('Reader',win.contentView.children.length)
     win.close();return
   }
   if(process.argv.includes('--media-test')){
     await test("document.querySelectorAll('.modes button')[4].click()")
     await test("document.querySelector('.shortcuts button').click()")
     await new Promise(r=>setTimeout(r,9000))
     console.log('View count',win.contentView.children.length)
     await test("document.querySelectorAll('.shortcuts button')[3].click()")
     await new Promise(r=>setTimeout(r,9000))
     await test("document.querySelector('.city form button').click()")
     await new Promise(r=>setTimeout(r,9000))
     await test("document.querySelector('.modes button').click()")
     await new Promise(r=>setTimeout(r,300))
     console.log('Closed count',win.contentView.children.length)
     win.close();return
   }
   if(process.argv.includes('--eye')){
     win.webContents.on('console-message',(_,level,message)=>console.log(message))
     await test("document.querySelectorAll('.modes button')[4].click()")
     for(const n of [0,1,2,3,4]){
       await test("document.querySelectorAll('.eye .log button')["+n+"].click()")
       for(let j=0;j<24;j++){
         await new Promise(r=>setTimeout(r,500))
         if(await test("document.querySelector('.eye img')?.naturalWidth>0"))break
       }
       console.log('station',n,await test("document.querySelector('.eye img')?.naturalWidth"))
     }
     await test("document.querySelector('.eye aside button').click()")
     await test("navigator.mediaDevices.getUserMedia=async()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const g=canvas.getContext('2d');window.mock=setInterval(()=>{g.fillStyle='navy';g.fillRect(0,0,640,360)},150);window.sample=canvas.captureStream(5);return window.sample};document.querySelector('.eye section button').click()")
     await new Promise(r=>setTimeout(r,9000))
     console.log('analysis',await test("document.querySelector('.eye section').innerText"))
     await test("document.querySelectorAll('.modes button')[0].click()")
     await new Promise(r=>setTimeout(r,200))
     console.log('release',await test("window.sample?.getTracks()[0].readyState"))
     win.close()
     return
   }
   if(process.argv.includes('--intel')){
     await test("document.querySelectorAll('.modes button')[3].click()")
     await new Promise(r=>setTimeout(r,6500))
     console.log(await test("document.querySelector('.intel').innerText.slice(0,600)"))
     writeFileSync(join(__dirname,'intel.png'),(await win.webContents.capturePage()).toPNG())
     await test("document.querySelectorAll('.layers button')[3].click()")
     await new Promise(r=>setTimeout(r,180))
     await test("document.querySelector('.intel .quake')?.click()")
     await new Promise(r=>setTimeout(r,350))
     console.log('Orbit',await test("document.querySelector('.intel .selected')?.innerText"))
     await test("document.querySelectorAll('.layers button')[3].click();document.querySelector('.intel>.tools button').click()")
     await new Promise(r=>setTimeout(r,250))
     console.log('Region',await test("document.querySelector('.intel .stage small').innerText"))
     win.close()
     return
   }
   if(process.argv.includes('--atlas')||process.argv.includes('--room')){
     const room=process.argv.includes('--room')
     await test("document.querySelectorAll('.modes button')["+(room?2:1)+"].click()")
     if(room){
       await test("document.querySelector('.room .tools button').click()")
       await test("document.querySelector('.room form').requestSubmit()")
     }
     if(room){for(let i=0;i<110;i++){await new Promise(r=>setTimeout(r,1000));if(await test('!document.querySelector(".room form button").disabled'))break}}
     else {
       const sample=()=>test("JSON.stringify([document.querySelector('.atlas canvas').dataset.longitude,getComputedStyle(document.querySelector('.atmosphere')).opacity])")
       const start=await sample()
       await new Promise(r=>setTimeout(r,2700))
       const end=await sample()
       await test("document.querySelector('.atlas .tools button').click()")
       await new Promise(r=>setTimeout(r,120))
       const paused=await sample()
       await new Promise(r=>setTimeout(r,1100))
       console.log('Orbit test',start,end,paused,await sample())
     }
     console.log(await test("document.querySelector('.room,.atlas').innerText.slice(0,1000)"))
     writeFileSync(join(__dirname,room?'room.png':'atlas.png'),(await win.webContents.capturePage()).toPNG())
     win.close()
     return
   }
   await test("document.querySelector('.model button').click()")
   const sat=process.argv.includes('--sat')
   const traffic=process.argv.includes('--traffic')
   const geo=traffic||sat||process.argv.includes('--geo')
   for(const phrase of traffic?['İstanbul köprüsüne git']:geo?['Mısır piramitlerine git']:['Sol kol 60 derece dursun','Biraz daha yukarı']){
     await test(`(()=>{const i=document.querySelector('main input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${phrase}');i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
     await test("document.querySelector('main form').requestSubmit()")
     await new Promise(r=>setTimeout(r,1400))
   }
   if(traffic){
     await test("document.querySelectorAll('.selected .tools button')[1].click()")
     await new Promise(r=>setTimeout(r,5000))
   }
   if(sat){
     await test("document.querySelector('.selected .tools button').click()")
     await new Promise(r=>setTimeout(r,9000))
     console.log('tiles',await test("document.querySelectorAll('.leaflet-tile-loaded').length"))
   }
   setTimeout(async()=>{
    console.log(await win.webContents.executeJavaScript('document.body.innerText.slice(0,800)'))
    writeFileSync(join(__dirname,traffic?'trafik.png':sat?'uydu.png':geo?'gezi.png':'preview.png'),(await win.webContents.capturePage()).toPNG())
    win.close()
   },1000)
 }
})





