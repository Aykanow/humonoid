import React,{useEffect,useRef,useState} from 'react'
import {X} from 'lucide-react'

export type NewsItem={title:string,url:string,source:string,date:string,summary:string}
export function Article({item,call,close}:{item:NewsItem,call:Function,close:()=>void}){
 const element=useRef<HTMLDivElement>(null)
 const [note,set]=useState('Yükleniyor…')
 useEffect(()=>{
  const key=crypto.randomUUID(),el=element.current!
  const op=(action:string)=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return call('media',{mode:'news',city:item.url,key,action,bounds:[x,y,width,height]})
  }
  op('open').then(()=>set('')).catch(()=>set('Yayıncının sayfası açılamadı.'))
  const observer=new ResizeObserver(()=>op('resize'))
  observer.observe(el)
  const exit=(window as any).sherlock.onExit(close)
  return ()=>{observer.disconnect();op('close');exit()}
 },[item])
 return <section className="reader"><div className="tools"><b>{item.source}</b><span/><small>{item.date} TSİ</small><button onClick={close}><X/>Kapat</button></div>
 <div ref={element}>{note}</div></section>
}
