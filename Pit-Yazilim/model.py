from holo import project
from math import sin, cos, radians, pi
from itertools import product
from kontrol import MOVES, arm


def rotate(x, y, angle):
    c, s = cos(radians(angle)), sin(radians(angle))
    return c*x-s*y, s*x+c*y


def animate(start, name, t):
    start = list(start) + [0]*(7-len(start))
    turn, nod, right, left, smile = start[:5]
    k = (1-cos(pi*t))/2
    target = [turn, 0, right, left, smile, 0, 0]
    if arm(name):
        index, angle = arm(name)
        target[index] = angle
        return [a+(b-a)*k for a,b in zip(start,target)]
    i = MOVES.index(name)
    if i in (2, 3):
        target[0] = -48 if i == 2 else 48
    if i == 4:
        target[4] = 1
    if i == 6:
        target = [0]*7
    pose = [a+(b-a)*k for a,b in zip(start,target)]
    if i == 5:
        pose[1] += 12*(1-cos(4*pi*t))
    if i < 2:
        lift = (1-cos(pi*min(1,4*t,4*(1-t))))/2
        pose[5+i] = pose[5+i]*(1-lift)+lift*.59*(155+19*sin(6*pi*t))
        pose[2+i] = pose[2+i]*(1-lift)+lift*(155+19*sin(6*pi*t))
    return pose


def draw(canvas, pose, yaw, zoom=1):
    width, height = canvas.winfo_width(), canvas.winfo_height()
    scale = min(width/740, height/785)*zoom
    cx, cy = width/2, height/2
    canvas.delete('all')
    faces = []
    turn, nod, right, left, smile = pose[:5]

    def box(center, size, color='#dceafa', transform=lambda x,y,z:(x,y,z), layer=0):
        points = []
        for signs in product((-1,1), repeat=3):
            x,y,z = transform(*(p+s*d/2 for p,s,d in zip(center,signs,size)))
            z,x = rotate(z,x,yaw)
            y,z = rotate(y,z,-9)
            points.append((cx+x*scale,cy+y*scale,z))
        for ids in ((0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)):
            verts = [points[j] for j in ids]
            (x,y,_),(u,v,_),(a,b,_) = verts[:3]
            area = (u-x)*(b-y)-(v-y)*(a-x)
            if area <= 0:
                continue
            faces.append((sum(p[2] for p in verts)/4+layer,verts,color))
    blue = '#569cda'
    ink = '#11283c'
    mint = '#65ffe2'

    def head(x,y,z):
        y,z = rotate(y,z,nod)
        z,x = rotate(z,x,turn)
        return x,y-282.5,z

    box((0,0,0),(116,85,76),transform=head)
    if cos(radians(turn+yaw)) > .08:
        box((0,0,39),(94,60,3),ink,head,70)
        for s in (-1,1):
            box((19*s,-8,42),(10,18-smile*9,2),mint,head,105)
        for j in range(-4,5):
            box((j*4,17-smile*j*j*.46,42),(4,4,2),mint,head,105)
    box((0,-150,0),(166,180,100))
    if cos(radians(yaw)) > .05:
        for j in range(-3,4):
            box((0,-177+j*6,51),(46-abs(j)*6,3,2),ink,layer=95)
        box((0,-106,51),(24,7,2),mint,layer=95)
        for s in (-1,1):
            box((s*65,-146,51),(6,95,2),blue,layer=95)
            box((s*65,-192,53),(6,20,2),mint,layer=105)
        box((0,-106,50),(48,18,2),ink,layer=90)
    box((0,-27.5,0),(156,65,92),blue)
    for side,angle in ((-1,right),(1,left)):
        bend = pose[5 if side<0 else 6] if len(pose)>5 else 0
        def arm(x,y,z):
            x,y = rotate(x,y,-side*(angle-bend))
            return x+119*side,y-216,z
        def forearm(x,y,z):
            x,y = rotate(x,y-104,-side*bend)
            return arm(x,y+104,z)
        box((0,40,0),(72,128,61),transform=arm)
        box((0,159,0),(70,110,61),transform=forearm)
        box((0,109,0),(71,10,62),ink,forearm)
        box((0,202,0),(71,12,62),blue,forearm)
        box((0,231,0),(49,34,30),blue,forearm)
        for j in (-15,-5,5,15):
            box((j,260,0),(8,24,18),transform=forearm)
        for y,w,h,d in ((70,76,130,66),(200,74,130,66),(295,78,60,132)):
            box((39*side,y,0),(w,h,d),blue if y==295 else '#dceafa')
        box((39*side,135,0),(75,14,67),ink)
        box((39*side,237,0),(75,8,67),blue)
        box((39*side,316,0),(79,16,133),ink)
    project(canvas,faces,scale,yaw,pose)
