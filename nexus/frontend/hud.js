const traces={cpu:[],memory:[],disk:[]}
function charts(d){
 const box=$('#metrics')
 box.replaceChildren()
 for(const [name,key] of [['CPU','cpu'],['RAM','memory'],['DİSK','disk']]){
  const el=document.createElement('span'),trace=traces[key]
  trace.push(d[key].percent)
  if(trace.length>60)trace.shift()
  el.textContent=name+' · %'+d[key].percent
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 60 104')
  svg.setAttribute('preserveAspectRatio','none')
  const path=document.createElementNS(svg.namespaceURI,'polyline')
  path.setAttribute('points',trace.map((y,i)=>(60-trace.length+i)+','+(102-y)).join(' '))
  svg.append(path);el.append(svg);box.append(el)
 }
 const el=document.createElement('span'),count=document.createElement('strong')
 el.textContent='AKTİF GÖREV';count.textContent=d.agent.active_tasks
 el.append(count);box.append(el)
}

const locations=[
 ['Türkiye',39,35,'turkey|türkiye|ankara|istanbul'],['ABD',38,-97,'abd|usa|us|united states|washington'],
 ['Kanada',56,-106,'canada|kanada'],['Brezilya',-10,-52,'brazil|brezilya'],
 ['Arjantin',-35,-64,'argentina|arjantin'],['Meksika',23,-102,'mexico|meksika'],
 ['Britanya',54,-2,'uk|britain|england|ingiltere|london|londra'],
 ['Fransa',46,2,'france|fransa|paris'],['Almanya',51,10,'germany|almanya|berlin'],
 ['İspanya',40,-4,'spain|ispanya'],['İtalya',42,12,'italy|italya'],
 ['Ukrayna',49,31,'ukraine|ukrayna|kyiv|kiev'],['Rusya',60,95,'russia|rusya|moscow|moskova'],
 ['Çin',35,104,'china|çin|beijing|pekin'],['Japonya',36,138,'japan|japonya|tokyo'],
 ['Hindistan',22,79,'india|hindistan'],['Pakistan',30,69,'pakistan'],
 ['İran',32,53,'iran|tehran|tahran'],['İsrail',31,35,'israel|israil'],
 ['Gazze',31.5,34.45,'gaza|gazze'],['Suriye',35,38,'syria|suriye'],
 ['Mısır',27,30,'egypt|mısır'],['Sudan',15,30,'sudan'],['Nijerya',9,8,'nigeria|nijerya'],
 ['Avustralya',-25,134,'australia|avustralya'],['Güney Afrika',-30,25,'south africa|güney afrika']
]
function atlas(rows){
 const pins=$('#pins'),places=$('#places'),articles=$('#articles')
 pins.replaceChildren();places.replaceChildren()
 function filter(label,list){
  const button=document.createElement('button')
  button.textContent=label+' · '+list.length
  button.setAttribute('aria-pressed',String(list===rows))
  button.onclick=()=>{
   for(const other of places.children)other.setAttribute('aria-pressed',String(other===button))
   articles.replaceChildren();links(articles,list)
  }
  places.append(button)
 }
 filter('Tümü',rows)
 for(const [name,lat,lon,pattern] of locations){
  const regex=new RegExp('(?:^|[^\\p{L}])(?:'+pattern+')(?:$|[^\\p{L}])','u')
  const hits=rows.filter(r=>regex.test(r.title.replace(/İ/g,'i').toLowerCase()))
  if(!hits.length)continue
  const pin=document.createElementNS('http://www.w3.org/2000/svg','circle')
  pin.setAttribute('cx',360+lon*2);pin.setAttribute('cy',180-lat*2);pin.setAttribute('r',5)
  const title=document.createElementNS(pin.namespaceURI,'title')
  title.textContent=name;pin.append(title);pins.append(pin);filter(name,hits)
 }
 if(!pins.childElementCount)line(places,'Tanımlı yer adlarıyla eşleşme yok.','dim')
}
