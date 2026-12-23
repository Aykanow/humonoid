import {BrowserWindow, WebContentsView, session} from 'electron'

const sources:Record<string,string>={
 sahil:'turkey/marmara/istanbul/gumusyaka',
 meydan:'turkey/marmara/istanbul/gumusyaka-meydan',
 istanbul:'turkey/marmara/istanbul/golden-horn',
 paris:'france/ile-de-france/paris/paris-tour-eiffel',
 roma:'italia/lazio/roma/fontana-di-trevi',
 newyork:'united-states/new-york/new-york/times-square',
 londra:'united-kingdom/england/london/london-abbey-road'
}
const newsHosts=['news.google.com','trthaber.com','bbc.com','cnnturk.com','aa.com.tr','ntv.com.tr','haberturk.com','dha.com.tr','hurriyet.com.tr','sozcu.com.tr','cumhuriyet.com.tr','euronews.com','dw.com','milliyet.com.tr','haberglobal.com.tr','t24.com.tr']
function isArticle(u:URL){
 return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&newsHosts.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))
}
function destination(mode:string,city:string){
 if(mode==='news'&&isArticle(new URL(city)))return city
 if(mode==='eminonu')return 'https://www.youtube.com/watch?v=yXptztXLHp4'
 if(mode==='bogaz')return 'https://www.youtube.com/watch?v=r8fVJJSUGv0'
 if(mode==='tokyo')return 'https://www.youtube.com/watch?v=DYufbu9KfMI'
 if(Object.hasOwn(sources,mode))return 'https://www.skylinewebcams.com/en/webcam/'+sources[mode]+'.html'
 if(!['live','videos'].includes(mode)||!city.trim()||city.length>90)throw Error('Geçersiz arama')
 const url=new URL('https://www.youtube.com/results')
 url.searchParams.set('search_query',city.trim()+(mode==='live'?' live webcam':' city walk 4K'))
 url.searchParams.set('sp',mode==='live'?'EgJAAQ%3D%3D':'EgIQAQ%3D%3D')
 url.searchParams.set('hl','tr')
 return url.href
}
export function viewer(win:BrowserWindow){
 const partition='sherlock-city-media'
 const isolated=session.fromPartition(partition)
 isolated.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false))
 isolated.setPermissionCheckHandler(()=>false)
 isolated.on('will-download',event=>event.preventDefault())
 let view:WebContentsView|undefined
 let key=''
 function close(){
   const old=view;view=undefined
   if(!old)return
   if(!win.isDestroyed())win.contentView.removeChildView(old)
   if(!old.webContents.isDestroyed())old.webContents.close()
 }
 win.on('close',close)
 win.webContents.on('did-start-navigation',(_event,_url,_same,main)=>{if(main)close()})
 win.webContents.on('render-process-gone',close)
 function resize(bounds:number[]){
   if(!view||!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))return
   const [x,y,width,height]=bounds.map(Math.round)
   if(width<20||height<20){view.setVisible(false);return}
   view.setBounds({x,y,width,height});view.setVisible(true)
 }
 return async(data:any)=>{
   if(data.action==='open'){
     const url=destination(data.mode,data.city)
     close();key=data.key
     const child=new WebContentsView({webPreferences:{partition,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}})
     view=child
     const wc=child.webContents
     if(process.argv.includes('--media-test')){
       wc.setAudioMuted(true)
       wc.on('did-fail-load',(_,code,reason,url,main)=>{if(main) console.log('Media fail',code,reason,url)})
       wc.on('page-title-updated',(_,t)=>console.log('Title',t))
       wc.on('media-started-playing',()=>console.log('Playing',wc.getTitle()))
       wc.on('did-navigate',(_,url,code)=>console.log('Navigation',code,url))
     }
     wc.setWindowOpenHandler(()=>({action:'deny'}))
     function allowed(raw:string){
       const u=new URL(raw)
       if(data.mode==='news')return isArticle(u)
       return u.protocol==='https:'&&['www.youtube.com','youtube.com','consent.youtube.com','www.skylinewebcams.com','skylinewebcams.com'].includes(u.hostname)
     }
     wc.on('will-navigate',(event,url)=>{if(!allowed(url))event.preventDefault()})
     wc.on('will-redirect',(event,url,_same,main)=>{if(main&&!allowed(url))event.preventDefault()})
     wc.on('before-input-event',(event,k)=>{
       if(k.type==='keyDown'&&k.key==='Escape'){event.preventDefault();win.webContents.focus();win.webContents.send('exit-media')}
     })
     win.contentView.addChildView(child);resize(data.bounds)
     wc.setZoomFactor(.85)
     try{
       await wc.loadURL(url)
       if(view===child&&process.argv.includes('--media-test')){
         console.log('Media',wc.getURL(),wc.getTitle())
       }
     }catch{
       if(view===child){close();throw Error('Kaynak yüklenemedi. Başka bir yayın dene.')}
     }
     return true
   }
   if(data.key!==key)return false
   if(data.action==='close')close()
   if(data.action==='resize')resize(data.bounds)
   if(data.action==='back'&&view?.webContents.navigationHistory.canGoBack())view.webContents.navigationHistory.goBack()
   if(data.action==='reload')view?.webContents.reload()
   return true
 }
}
