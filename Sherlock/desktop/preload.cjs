const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('sherlock',{onExit:fn=>{const cb=()=>fn();ipcRenderer.on('exit-media',cb);return ()=>ipcRenderer.removeListener('exit-media',cb)},call:data=>ipcRenderer.invoke('call',data)})
