import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export function scene(host:HTMLDivElement){
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.6))
 host.append(renderer.domElement)
 const world=new T.Scene(), camera=new T.OrthographicCamera(-400,400,400,-400,1,3000)
 camera.position.set(0,170,1100); camera.lookAt(0,0,0)
 const resize=new ResizeObserver(()=>{
   const w=host.clientWidth,h=host.clientHeight
   if(!w||!h)return
   camera.left=-395*w/h;camera.right=-camera.left;camera.updateProjectionMatrix()
   renderer.setSize(w,h)
 })
 resize.observe(host)
 function group(parent:T.Object3D,x=0,y=0,z=0){
   const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g
 }
 const robot=group(world), head=group(robot,0,282), arms:T.Group[]=[], elbows:T.Group[]=[]
 const shell=new T.ShaderMaterial({
   vertexShader:`varying vec3 n;varying vec3 p;void main(){n=normalMatrix*normal;p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`varying vec3 n;varying vec3 p;void main(){
     float rim=pow(1.-abs(normalize(n).z),2.);
     float lines=.5+.5*sin(p.y*1.65);
     vec3 c=vec3(.014,.19,.32)+vec3(.02,.21,.25)*lines+vec3(.23,.8,.94)*rim;
     gl_FragColor=vec4(c+vec3(.0,.09,.12)*normalize(n).y,1.);
   }`})
 const dark=new T.MeshBasicMaterial({color:0x03192c}),light=new T.MeshBasicMaterial({color:0x99ffff})
 const wire=new T.LineBasicMaterial({color:0x58eaff,transparent:true,opacity:.72})
 function part(g:T.Object3D,x:number,y:number,z:number,w:number,h:number,d:number,mat:T.Material=shell,r=7){
   const geo=new RoundedBoxGeometry(w,h,d,2,Math.min(w/3,h/3,d/3,r))
   const m=new T.Mesh(geo,mat);m.position.set(x,y,z);g.add(m)
   if(mat!==light)m.add(new T.LineSegments(new T.EdgesGeometry(geo,16),wire))
   return m
 }
 part(head,0,0,0,116,85,76,shell,16);part(head,0,0,38,96,57,9,dark,12)
 const mouth:T.Mesh[]=[]
 for(let j=-4;j<=4;j++)mouth.push(part(head,j*4,-14,44,4,3,2,light))
 part(robot,0,150,0,166,180,100,shell,18)
 part(robot,0,28,0,156,61,92)
 part(robot,0,156,51,90,108,6,dark)
 for(let i=0;i<3;i++){
   const ring=new T.Mesh(new T.TorusGeometry(18+i*6,1.3,6,64),i===1?shell:light)
   ring.position.set(0,163,56);robot.add(ring)
 }
 for(let i=-3;i<=3;i++)part(robot,i*6,118,56,3,5+Math.cos(i)*3,2,light)
 for(const s of [-1,1]){
   part(head,s*20,6,44,10,17,3,light)
   part(head,s*59,0,0,9,38,38,dark)
   part(robot,s*66,151,50,5,106,4,light)
   const a=group(robot,s*122,216),e=group(a,0,-104)
   arms.push(a);elbows.push(e)
   part(a,0,-36,0,70,118,62);part(a,0,-102,0,52,26,52,dark)
   part(e,0,-57,0,68,96,61);part(e,0,-92,0,70,5,63,light)
   part(e,0,-125,0,48,36,36,dark)
   for(let j=-15;j<=15;j+=10)part(e,j,-154,0,8,24,17)
   part(robot,s*40,-67,0,73,123,66)
   part(robot,s*40,-135,0,64,25,58,dark)
   part(robot,s*40,-203,0,72,115,66)
   part(robot,s*40,-235,0,74,4,68,light)
   part(robot,s*40,-294,13,77,58,131)
   part(robot,s*40,-318,13,78,10,132,dark)
 }
 const deck=group(world,0,-326)
 for(let i=0;i<10;i++){
   const ring=new T.Mesh(new T.RingGeometry(110+i*18,111+i*18+(i%4?0:3),128,1,0,i%3?6.283:4.9),
    new T.MeshBasicMaterial({color:0x26ddff,side:T.DoubleSide,transparent:true,opacity:i%3?.28:.88}))
   ring.rotation.x=-Math.PI/2;ring.rotation.z=i;deck.add(ring)
 }
 let yaw=-.32,spin=false,drag=false,pose=[0,0,0,0,0,0,0],last:number|null=null
 let queue:string[]=[],current='',start=0,from=pose,prev=0,stamp=0
 const rad=Math.PI/180
 host.onpointerdown=e=>{drag=true;spin=false;host.setPointerCapture(e.pointerId)}
 host.onpointermove=e=>{if(drag)yaw+=e.movementX*.009}
 host.onlostpointercapture=()=>drag=false
 function zoom(f:number){camera.zoom=T.MathUtils.clamp(camera.zoom*f,.6,1.85);camera.updateProjectionMatrix()}
 host.onwheel=e=>zoom(e.deltaY<0?1.08:1/1.08)
 const api={zoom,home(){yaw=0;spin=false;camera.zoom=1;zoom(1)},orbit(){spin=!spin},
  state(){return {pose:pose.slice(),last}},
  play(m:string[]){queue=m.slice();current=''},
  update:(_p:number[],_y:number,_m:string)=>{}}
 renderer.setAnimationLoop(now=>{
   if(!host.clientWidth){prev=now;return}
   if(spin)yaw+=Math.min(now-prev,50)*.0005
   prev=now
   if(!current&&queue.length){current=queue.shift()!;start=now;from=pose.slice()}
   if(current){
     const wave=current.toLowerCase().includes('el salla')
     const t=Math.min(1,(now-start)/(wave?2300:current==='Başını salla'?1300:750))
     const k=(1-Math.cos(Math.PI*t))/2,target=from.slice()
     target[1]=target[5]=target[6]=0
     const angle=current.match(/^(Sol|Sağ) kol (\d+)$/)
     if(angle){last=angle[1]==='Sol'?3:2;target[last]=Number(angle[2])}
     if(current==='Başlangıç'){target.fill(0);last=null}
     if(current==='Gülümse')target[4]=1
     if(current==='Sağa bak')target[0]=-48
     if(current==='Sola bak')target[0]=48
     pose=from.map((v,i)=>v+(target[i]-v)*k)
     if(current==='Başını salla')pose[1]+=12*(1-Math.cos(4*Math.PI*t))
     if(wave){
       const i=current.startsWith('Sol')?1:0,lift=(1-Math.cos(Math.PI*Math.min(1,t*4,4-4*t)))/2
       pose[2+i]+=(68-from[2+i])*lift
       pose[5+i]+=(95+22*Math.sin(6*Math.PI*t))*lift
     }
     if(t>=1)current=''
   }
   head.rotation.set(pose[1]*rad,pose[0]*rad,0)
   arms.forEach((a,i)=>{a.rotation.z=(i?1:-1)*pose[i+2]*rad;elbows[i].rotation.z=(i?1:-1)*pose[i+5]*rad})
   mouth.forEach((m,i)=>m.position.y=-14+pose[4]*.42*(i-4)**2)
   robot.rotation.y=yaw;deck.rotation.y=now*.00016
   if(now-stamp>80){api.update(pose,Math.round(yaw/rad)%360,current);stamp=now}
   renderer.render(world,camera)
 })
 return api
}

