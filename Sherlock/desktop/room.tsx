import React,{useState,useRef,useEffect} from 'react'
import {Send,Copy,Volume2} from 'lucide-react'
const roles=['Atlas','Vega','Sherlock'],titles=['Öneri','Eleştiri','Karar ve ilk adım']
export function Room({call,epoch}:any){
 const [text,input]=useState(''),[topic,set]=useState(''),[answers,show]=useState<string[]>([])
 const [active,run]=useState(false),[error,fail]=useState(''),[copied,mark]=useState(false)
 const token=useRef(0)
 useEffect(()=>{token.current++;run(false)},[epoch])
 async function begin(){
   if(!text.trim()||active)return
   const id=++token.current
   set(text);show([]);run(true);fail('');mark(false)
   const turns:string[]=[]
   try{
     for(let role=0;role<3;role++){
       const answer=await call('debate',{topic:text,role,turns})
       if(id!==token.current)return
       turns.push(answer);show(turns.slice())
     }
   }catch(e){if(id===token.current)fail('Toplantı yanıtı alınamadı. '+String(e))}
   finally{if(id===token.current)run(false)}
 }
 return <div className="room"><small>YEREL TOPLANTI  /  GPT-OSS 20B</small>
 <h1>{topic||'Hangi fikri tartışalım?'}</h1>
 <p>Tek model üç rolü sırayla canlandırır. Her rol önceki görüşleri okur.</p>
 <div className="roles">{roles.map((r,i)=><article key={r} className={active&&answers.length===i?'thinking':''}>
 <div className="tools"><strong>{r}</strong><span/>{answers[i]&&<button title="Sesli oku" onClick={()=>call('read',{text:answers[i]})}><Volume2/></button>}</div>
 <small>0{i+1} / {titles[i]}</small>
 <p>{answers[i]||(active&&answers.length===i?'Düşünüyor…':['Fikri geliştirecek bir plan sunar.','Varsayımları sorgular ve alternatif önerir.','Görüşleri karşılaştırıp uygulanabilir bir sonraki adımı seçer.'][i])}</p></article>)}</div>
 {error&&<p>{error}</p>}
 <div className="tools">{!active&&['Sherlock’a hangi özelliği ekleyelim?','Robot projesini nasıl test edelim?'].map(t=><button key={t} onClick={()=>input(t)}>{t}</button>)}<span/>
 {answers.length===3&&<button onClick={async()=>{await navigator.clipboard.writeText(topic+'\n\n'+answers.map((a,i)=>roles[i]+'\n'+a).join('\n\n'));mark(true)}}><Copy/>{copied?'Kopyalandı':'Tutanağı kopyala'}</button>}</div>
 <form onSubmit={e=>{e.preventDefault();begin()}}><input value={text} onChange={e=>input(e.target.value)} placeholder="Karar vermek istediğin konuyu yaz…" maxLength={500}/><button disabled={active||!text.trim()} className="active"><Send/>{active?'Toplantı sürüyor':'Toplantıyı başlat'}</button></form></div>
}
