"""Pıt holographic viewport."""
from math import pi, sin, cos
from functools import lru_cache
from random import Random
from PIL import Image, ImageDraw, ImageTk, ImageFilter, ImageChops
from time import monotonic, strftime

ICE = '#7cfaff'
GOLD = '#ffbd69'
DIM = '#20657b'
FONT = 'Consolas'


@lru_cache(maxsize=1)
def field(w,h):
    x,y = w/2,h/2
    r = min(w*.37,h*.445)
    im = Image.new('RGB',(w,h),'#030c15')
    d = ImageDraw.Draw(im)
    for i in range(80,0,-1):
        a = r*i/50
        t = (1-i/80)**1.6
        d.ellipse((x-a,y-a,x+a,y+a),fill=(3,12+int(40*t),21+int(56*t)))
    rng = Random(2050)
    for i in range(w*h//510):
        u,v = rng.randrange(w),rng.randrange(h)
        d.point((u,v),rng.choice(('#164255','#174157','#26637b','#113048')))
    for j in range(-15,16):
        u=x+j*40
        d.line((u,y+h*.31,x+j*80,h),fill='#0a2331')
    for j in range(10):
        v=y+h*.31+j*j*h*.0023
        d.line((0,v,w,v),fill='#0a2331')
    for f in (.77,.91,.94,1,1.09):
        a=r*f
        for start,end in [(10,62),(117,170),(190,247),(293,350)]:
            d.arc((x-a,y-a,x+a,y+a),start,end,fill='#104157' if f==1 else '#0c2e41')
    for i in range(180):
        t=i*pi/90
        if abs(sin(t))>.91: continue
        a=r*1.02
        b=a+(10 if i%5==0 else 3)
        d.line((x+a*cos(t),y+a*sin(t),x+b*cos(t),y+b*sin(t)),fill=DIM if i%5==0 else '#104058')
    for angle in (23,138,202,317):
        d.arc((x-r,y-r,x+r,y+r),angle,angle+18,'#2788a2',3)
        d.arc((x-r,y-r,x+r,y+r),angle+19,angle+21,GOLD,3)
    for sign in (-1,1):
        u=12 if sign==1 else w-12
        for v,k in [(14,1),(h-14,-1)]:
            d.line((u,v+k*20,u,v,u+sign*30,v),fill='#398298',width=2)
        for j in range(-12,13):
            v=y+j*7
            d.line((u,v,u+sign*(12 if j%4==0 else 4),v),fill=DIM)
    return im


def project(c,faces,scale,yaw,pose):
    w,h=c.winfo_width(),c.winfo_height()
    if min(w,h)<10: return
    x,y=w/2,h/2
    base=field(w,h)
    im=Image.new('RGB',(w,h))
    d=ImageDraw.Draw(im)
    floor=y+323*scale
    for j in range(15):
        a=(120+j*14)*scale
        rect=(x-a,floor-a*.16,x+a,floor+a*.16)
        d.ellipse(rect,outline='#095877' if j%3 else '#25c8f0',width=1)
        if j in (6,13):
            for n in range(6):
                t=int(yaw)+60*n
                d.arc(rect,t,t+32,'#8bfaff',3)
    for depth,verts,color in sorted(faces,key=lambda item:item[0]):
        p=[(u,v) for u,v,z in verts]
        a,b,e,f=p
        area=abs((b[0]-a[0])*(f[1]-a[1])-(b[1]-a[1])*(f[0]-a[0]))
        if color=='#65ffe2':
            d.polygon(p,fill='#d3ffff',outline='#76ffff')
            continue
        if color=='#11283c':
            d.polygon(p,fill='#03111f',outline='#257598')
            continue
        light = color=='#dceafa'
        edge = '#67e7ff' if light else '#2bbbe4'
        d.polygon(p,fill='#07334e' if light else '#05233e',outline=edge)
        if area<180: continue
        def at(i,j):
            return (a[0]+i*(b[0]-a[0])+j*(f[0]-a[0]),a[1]+i*(b[1]-a[1])+j*(f[1]-a[1]))
        for k in range(1,10):
            d.line((at(0,k/10),at(1,k/10)),fill='#125775')
        d.line([at(i,j) for i,j in ((.08,.08),(.92,.08),(.92,.92),(.08,.92),(.08,.08))],fill='#2389a4')
        if area>1100:
            for i in (.12,.88):
                for j in (.12,.88):
                    u,v=at(i,j)
                    d.ellipse((u-1,v-1,u+1,v+1),fill=ICE)
    # Bloom at reduced resolution keeps orbiting responsive.
    glow=im.resize((w//4,h//4)).filter(ImageFilter.GaussianBlur(2)).resize((w,h))
    result=ImageChops.add(base,ImageChops.add(im,glow))
    d=ImageDraw.Draw(result,'RGBA')
    for j in range(0,h,4):
        d.line((0,j,w,j),fill=(0,8,16,42))
    c.picture=ImageTk.PhotoImage(result)
    c.create_image(0,0,image=c.picture,anchor='nw')
    def text(u,v,s,fill=ICE,size=10,anchor='w'):
        c.create_text(u,v,text=s,fill=fill,font=(FONT,size,'bold'),anchor=anchor)
    text(25,35,'PIT–04',size=15)
    text(25,57,'650 MM  /  V4','#69a8bd',9)
    text(w-25,35,f'× {scale/min(w/740,h/785):.1f}',GOLD,11,'e')
    text(w-25,56,'YAKINLIK','#69a8bd',9,'e')
    if w>600 and scale<.91:
        for side,off,label,value in ((-1,-265,'BAŞ',pose[0]),(1,-140,'SOL KOL',pose[3])):
            if pose[3]>10 and side>0: continue
            u=x+side*(78 if side<0 else 170)*scale
            v=y+off*scale
            end=x+side*(x-55)
            c.create_line(u,v,u+side*32,v+side*-18,end,v+side*-18,fill='#39859a')
            c.create_oval(u-3,v-3,u+3,v+3,fill=GOLD,outline='')
            text(end,v-side*18-14,f'{label}  {value:.0f}°',ICE,10,'w' if side<0 else 'e')
    text(26,h-31,'3D  /  SİM',GOLD,9)
    text(w-26,h-31,'↔  DÖNDÜR','#72aab9',9,'e')


def pulse(app):
    if app.closing: return
    app.clock.config(text=strftime('%H:%M:%S'))
    c=app.orb
    if c.winfo_ismapped():
        c.delete('all')
        x,y=c.winfo_width()/2,c.winfo_height()/2
        t=monotonic()*(2 if app.ai_busy else 1)
        for i in range(1,24):
            height=2+(6+3*sin(t*3+i))*(1+sin(i*.88+t*3))*(2 if app.ai_busy else .4)
            for s in (-1,1):
                u=x+s*(52+i*4)
                c.create_line(u,y-height,u,y+height,fill='#238695' if i%4 else ICE,width=2)
        for i,r in enumerate((23,29,36,41)):
            for j in range(3):
                a=t*(20+i*6)*(-1)**i+j*120
                c.create_arc(x-r,y-r,x+r,y+r,start=a,extent=86,style='arc',
                             outline=(ICE,DIM,GOLD,DIM)[i],width=2 if i%2==0 else 1)
        c.create_text(x,y,text='AI',font=(FONT,16,'bold'),fill=ICE)
    app.root.after(75,lambda:pulse(app))
