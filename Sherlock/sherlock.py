import asistan
from threading import Event
from ses import Speaker
from kontrol import direct, describe, arm
from holo import pulse
import json
import tkinter as tk
from tkinter import messagebox
from queue import SimpleQueue
from threading import Thread
from time import monotonic
from kontrol import MOVES, Servo, parse, ask, request, MODEL
from model import draw, animate

BG, PANEL, TEXT, MINT = '#030c15','#061924','#ecf6ff','#74f4ff'
MUTED, ACCENT, TILE = '#83b7c8', '#076377', '#0b3042'


def button(parent, text, fn, color=TILE):
    return tk.Button(parent,text=text,command=fn,bg=color,fg=TEXT,relief='flat',
                     activebackground='#0d6d87',activeforeground=TEXT,cursor='hand2',pady=6)


class App:
    def __init__(self, root):
        self.root = root
        root.title('Sherlock   /   HOLO 2050')
        root.geometry('1240x790')
        root.minsize(930,610)
        root.option_add('*Font','{Segoe UI} 10')
        self.events = SimpleQueue()
        self.pose = [0]*5
        self.yaw = -16
        self.version = 0
        self.history = []
        self.last_arm = None
        self.speaker = Speaker()
        self.audible = True
        self.ai_busy = False
        self.board = Servo()
        self.connected = self.busy = self.stopping = self.closing = False
        self.zoom = 1
        self.turntable = False
        def label(parent,text,size=10,color=TEXT,bold=False):
            return tk.Label(parent,text=text,bg=parent['bg'],fg=color,anchor='w',
                            font=('Consolas',size,'bold' if bold else 'normal'))
        root.configure(bg=BG)
        top = tk.Frame(root,bg=PANEL,padx=20,pady=12)
        top.pack(fill='x')
        label(top,'◈  SHERLOCK',17,MINT,True).pack(side='left')
        label(top,'   /   H O L O    2 0 5 0',12).pack(side='left')
        button(top,'  ■   DUR   ·   Esc  ',self.stop,'#a7344c').pack(side='right')
        self.clock = label(top,'00:00:00',11,'#ffbd69',True)
        self.clock.pack(side='right',padx=15)
        self.link = label(top,'●   ESP32 kapalı',10,MUTED)
        self.link.pack(side='right',padx=18)
        self.ai = label(top,'●   AI kontrol ediliyor',10,MUTED)
        self.ai.pack(side='right')
        bottom = tk.Frame(root,bg=PANEL,padx=14,pady=10)
        bottom.pack(side='bottom',fill='x')
        self.shortcuts = {}
        for i,m in enumerate(MOVES):
            bottom.columnconfigure(i,weight=1,uniform='m')
            b = button(bottom,f'{i+1:02}   {m}',lambda name=m:self.submit(text=name))
            b.grid(row=0,column=i,sticky='ew',padx=3)
            self.shortcuts[m] = b
        panel = tk.Frame(root,bg=PANEL,padx=16,pady=14)
        panel.pack(side='right',fill='y',padx=(0,14),pady=14)
        tabs = tk.Frame(panel,bg=PANEL)
        tabs.pack(fill='x')
        self.pages = []
        self.tabs = []
        def show(i):
            for j,page in enumerate(self.pages):
                self.tabs[j].config(bg=ACCENT if i==j else TILE)
                page.pack_forget()
            self.pages[i].pack(fill='both',expand=True)
            if i==0:
                self.entry.focus_set()
        for i,title in enumerate(('01   /   SOHBET','02   /   SERVO')):
            self.pages.append(tk.Frame(panel,bg=PANEL))
            tab = button(tabs,title,lambda j=i:show(j))
            tab.pack(side='left',expand=True,fill='x',padx=1)
            self.tabs.append(tab)
        chat,hardware = self.pages
        audio = tk.Frame(chat,bg=PANEL)
        audio.pack(fill='x',pady=5)
        label(audio,'GPT-OSS 20B',10,MUTED).pack(side='left')
        self.voice_button = button(audio,'Ses açık',self.toggle_voice,ACCENT)
        self.voice_button.pack(side='right')
        self.recording = None
        self.mic = button(audio,'Konuş',self.listen,ACCENT)
        self.mic.pack(side='right',padx=4)
        self.orb = tk.Canvas(chat,width=120,height=80,bg=PANEL,highlightthickness=0)
        self.orb.pack(fill='x',pady=(0,10))
        row = tk.Frame(chat,bg=BG,padx=5,pady=5)
        row.pack(side='bottom',fill='x',pady=(10,0))
        tk.Label(row,text=' ❯ ',bg=BG,fg=MINT).pack(side='left')
        self.entry = tk.Entry(row,bg=BG,fg=TEXT,insertbackground=MINT,relief='flat',width=23)
        self.entry.pack(side='left',expand=True,fill='both',padx=6)
        self.entry.bind('<Return>',self.submit)
        button(row,' Gönder  ↗ ',self.submit,ACCENT).pack(side='right')
        self.log = tk.Text(chat,width=39,height=4,bg=BG,fg=TEXT,wrap='word',
                           relief='flat',padx=14,pady=12,spacing3=6)
        self.log.pack(fill='both',expand=True)
        self.log.config(highlightthickness=1,highlightbackground='#104459')
        self.log.tag_config('user',foreground='#ffbe73',justify='right')
        self.log.tag_config('pit',foreground=MINT)
        self.write('Sherlock › Merhaba, ben Sherlock. Konuş düğmesine bas veya bana yaz.')
        self.write('“Yardım” yazarak özelliklerimi öğrenebilirsin.')
        label(hardware,'ESP32   /   Kanal 0',14,TEXT,True).pack(anchor='w',pady=16)
        label(hardware,'Pit-Servo ağına bağlan. Yalnızca mekanizmadan\nayrılmış tek servoyu dene.',10,MUTED).pack(anchor='w')
        self.state = label(hardware,'Bağlı değil',11,MINT)
        self.state.pack(pady=14)
        self.connect = button(hardware,'Kartı bul   /   192.168.4.1',lambda:self.send('connect'),ACCENT)
        self.connect.pack(fill='x',pady=4)
        row = tk.Frame(hardware,bg=PANEL)
        row.pack(fill='x')
        self.controls = {}
        for cmd,title in [('start','Merkez'),('minus','−25 µs'),('plus','+25 µs')]:
            b = button(row,title,lambda c=cmd:self.send(c))
            b.pack(side='left',expand=True,fill='x',padx=2)
            self.controls[cmd] = b
        button(hardware,'Sinyali kes',self.stop,'#983e45').pack(fill='x',pady=10)
        label(hardware,'Sinyali kesmek elektriği kesmez.',10,MUTED).pack()
        show(0)
        stage = tk.Frame(root,bg=BG)
        stage.pack(fill='both',expand=True,padx=16,pady=14)
        tools = tk.Frame(stage,bg=BG)
        tools.pack(fill='x')
        self.status = label(tools,'◇   Simülasyon hazır',11,MINT,True)
        self.status.pack(side='left')
        button(tools,'F11  ⛶',lambda:root.attributes('-fullscreen',not root.attributes('-fullscreen'))).pack(side='right',padx=2)
        for title,fn in [(' + ',lambda:self.scale(.1)),(' − ',lambda:self.scale(-.1)),
                         ('Önden',self.front),('360°',self.spin)]:
            button(tools,title,fn).pack(side='right',padx=2)
        stats = tk.Frame(stage,bg=PANEL,padx=12,pady=8)
        stats.pack(side='bottom',fill='x')
        self.stats = []
        for i,title in enumerate(('BAŞ','SAĞ KOL','SOL KOL','KAMERA')):
            stats.columnconfigure(i,weight=1,uniform='a')
            label(stats,title,9,MUTED,True).grid(row=0,column=i)
            value = label(stats,'0°',13,MINT,True)
            value.grid(row=1,column=i)
            self.stats.append(value)
        self.canvas = tk.Canvas(stage,bg=BG,highlightthickness=0,width=200,height=200,cursor='fleur')
        self.canvas.pack(fill='both',expand=True)
        self.canvas.bind('<Configure>',self.render)
        self.canvas.bind('<Button-1>',self.grab)
        self.canvas.bind('<B1-Motion>',self.drag)
        self.canvas.bind('<MouseWheel>',lambda e:self.scale(.1 if e.delta>0 else -.1))
        root.after(100,self.health)
        root.after(80,lambda:pulse(self))
        root.bind('<F11>',lambda e:root.attributes('-fullscreen',not root.attributes('-fullscreen')))
        self.enable(False)
        root.bind('<Escape>',self.stop)
        root.protocol('WM_DELETE_WINDOW',self.close)
        root.after(40,self.poll)
        root.after(1000,self.refresh)

    def health(self):
        if self.closing:
            return
        def check():
            data = json.loads(request('127.0.0.1:1234','/v1/models',timeout=2))
            return any(m['id']==MODEL for m in data['data'])
        def update(result):
            ok = result is True
            text = 'AI erişilebilir' if ok else 'Model bulunamadı' if result is False else 'AI çevrimdışı'
            self.ai.config(text='●   '+text,fg=MINT if ok else '#fac783')
            self.root.after(10000,self.health)
        self.worker(check,update)

    def front(self):
        self.turntable = False
        self.yaw = 0
        self.zoom = 1
        self.render()

    def scale(self,step):
        self.zoom = min(1.8,max(.6,self.zoom+step))
        self.render()

    def spin(self):
        self.turntable = not self.turntable
        if hasattr(self,'rotation_job'):
            self.root.after_cancel(self.rotation_job)
        if self.turntable:
            self.rotate()

    def rotate(self):
        if self.turntable and not self.closing:
            self.yaw = (self.yaw+1.2)%360
            self.render()
            self.rotation_job = self.root.after(40,self.rotate)

    def render(self,event=None):
        draw(self.canvas,self.pose,self.yaw,self.zoom)
        for widget,v in zip(self.stats,[self.pose[0],self.pose[2],self.pose[3],self.yaw%360]):
            widget.config(text=f'{v:.0f}°')

    def grab(self,event):
        self.turntable = False
        self.origin = event.x,self.yaw

    def drag(self,event):
        self.yaw = self.origin[1]+(event.x-self.origin[0])*.6
        self.render()

    def write(self,text):
        self.log.configure(state='normal')
        self.log.insert('end',text+'\n','user' if text.startswith('Sen ›') else 'pit' if text.startswith('Sherlock ›') else '')
        self.log.see('end')
        self.log.configure(state='disabled')

    def worker(self,job,callback):
        def run():
            try:
                result = job()
            except Exception as exc:
                result = exc
            self.events.put((callback,result))
        Thread(target=run,daemon=True).start()

    def poll(self):
        while not self.events.empty():
            callback,result = self.events.get()
            callback(result)
        if not self.closing or self.busy:
            self.root.after(40,self.poll)
        else:
            self.root.destroy()

    def listen(self):
        if self.recording:
            self.recording.set()
            return
        if self.ai_busy:
            self.write('Model yanıtını bekle veya Esc ile durdur.')
            return
        self.speaker.stop()
        cancel = self.recording = Event()
        self.mic.config(text='İptal',bg='#983e45')
        self.write('Dinliyorum… (en fazla 12 saniye)')
        def done(result):
            self.recording = None
            self.mic.config(text='Konuş',bg=ACCENT)
            if cancel.is_set():
                return
            if isinstance(result,Exception):
                self.write('Mikrofon veya Türkçe model kullanılamıyor. '+str(result))
            elif result:
                self.submit(text=result)
            else:
                self.write('Ses anlaşılmadı. Tekrar deneyebilirsin.')
        self.worker(lambda:asistan.listen(cancel),done)

    def toggle_voice(self):
        self.audible = not self.audible
        self.speaker.stop()
        self.voice_button.config(text='Ses açık' if self.audible else 'Sessiz',
                                 bg=ACCENT if self.audible else TILE)

    def answer(self,text,reply,actions,version):
        self.history.extend([dict(role='user',content=text[:500]),
                             dict(role='assistant',content=json.dumps(dict(yanit=reply[:500],
                                  hareketler=actions),ensure_ascii=False))])
        self.history = self.history[-6:]
        self.write('Sherlock › '+reply)
        if actions:
            self.write(' → '.join(actions))
        self.play(actions,version)
        if self.audible and reply:
            try:
                process = self.speaker.speak(reply)
            except OSError:
                self.write('Ses başlatılamadı.')
                return
            def monitor():
                if self.speaker.process is not process:
                    return
                if process.poll() is None:
                    self.root.after(250,monitor)
                elif process.returncode:
                    self.write('Türkçe ses çıkışı açılamadı. Windows ses ayarlarını kontrol et.')
            monitor()

    def submit(self,event=None,text=None):
        if text is None:
            text = self.entry.get().strip()
            self.entry.delete(0,'end')
        if not text:
            return
        if self.recording:
            self.recording.set()
        plan = parse(text)
        if plan == ['Dur']:
            self.stop()
            return
        exact = direct(text,self.last_arm,self.pose)
        if not plan and not exact and self.ai_busy:
            self.write('Model hâlâ çalışıyor. Hazır hareketleri kullanabilirsin.')
            self.entry.insert(0,text)
            return
        self.highlight(None)
        self.version += 1
        version = self.version
        self.write('Sen › '+text)
        self.speaker.stop()
        if plan or exact:
            reply,actions = exact or (describe(plan),plan)
            self.answer(text,reply,actions,version)
            return
        try:
            reply = asistan.local(text,lambda msg:messagebox.askyesno('Sherlock',msg))
            if reply:
                if reply=='Not silindi.':
                    self.history.clear()
                self.answer(text,reply,[],version)
                return
            memory = asistan.notes()
        except (OSError,ValueError) as exc:
            self.write('Yerel işlem tamamlanamadı. '+str(exc))
            return
        self.ai_busy = True
        self.status.config(text='Yerel model düşünüyor…')
        def receive(result):
            self.ai_busy = False
            if version != self.version:
                return
            if isinstance(result,Exception):
                if isinstance(result, OSError):
                    self.write('LM Studio bağlantısını ve 1234 portunu kontrol et.')
                elif isinstance(result, ValueError) and not isinstance(result, json.JSONDecodeError):
                    self.write(str(result))
                else:
                    self.write('Model yanıtı okunamadı. Tekrar dene.')
                self.status.config(text='Hazır hareketler kullanılabilir')
                return
            reply,actions = result
            self.answer(text,reply,actions,version)
        context, pose = self.history[:],self.pose[:]
        self.worker(lambda:ask(text[:1000],context,pose,memory),receive)

    def highlight(self,name):
        for m,b in self.shortcuts.items():
            b.configure(bg=ACCENT if name==m else TILE)

    def play(self,actions,version):
        self.highlight(actions[0] if actions else None)
        if not actions:
            self.status.config(text='◇   Simülasyon hazır')
            return
        name = actions[0]
        if arm(name):
            self.last_arm = arm(name)[0]
        elif name == MOVES[6]:
            self.last_arm = None
        self.status.config(text='Simülasyon   /   '+name)
        start,when = self.pose[:],monotonic()
        duration = 2.3 if 'el salla' in name.lower() else 1.2 if name==MOVES[5] else .65
        def tick():
            if version != self.version:
                return
            t = min(1,(monotonic()-when)/duration)
            self.pose = animate(start,name,t)
            self.render()
            if t<1:
                self.root.after(25,tick)
            else:
                self.play(actions[1:],version)
        tick()

    def enable(self,active):
        self.link.config(text='●   ESP32 bağlı' if self.connected else '●   ESP32 bağlı değil',fg=MINT if self.connected else MUTED)
        self.connect.config(state='disabled' if self.busy or self.connected else 'normal')
        for cmd,b in self.controls.items():
            allowed = self.connected and not self.busy and (active != (cmd=='start'))
            b.config(state='normal' if allowed else 'disabled')

    def send(self,cmd):
        if self.busy or (not self.connected and cmd!='connect'):
            return
        if cmd=='start':
            self.busy = True
            confirmed = messagebox.askokcancel('Tek servo testi',
                'Servo mekanizmadan ayrılmış ve yüksüz mü? Onaylarsan merkez konuma hareket edebilir.')
            self.busy = False
            if not confirmed or self.stopping or self.closing:
                self.stopping = False
                self.stop()
                return
        if cmd!='off' and not self.connected and cmd!='connect':
            return
        if self.busy or self.closing and cmd!='off':
            return
        self.busy = True
        self.enable(False)
        def done(result):
            self.busy = False
            if self.stopping and cmd!='off' and hasattr(self.board,'token'):
                self.connected = True
                self.stopping = False
                self.send('off')
                return
            self.stopping = False
            self.connected = not isinstance(result,Exception)
            active = self.connected and result['active']
            self.enable(active)
            if not self.connected:
                self.state.config(text='Bağlantı yok • Sinyal durumu bilinmiyor')
            else:
                self.state.config(text=f"Kanal 0   /   {result['pulse']} µs" if active else 'Sinyal kapalı')
        self.worker(self.board.connect if cmd=='connect' else lambda:self.board.send(cmd),done)

    def refresh(self):
        if self.connected and not self.closing:
            self.send('status')
        self.root.after(1000,self.refresh)

    def stop(self,event=None):
        if self.recording:
            self.recording.set()
        self.speaker.stop()
        self.highlight(None)
        self.version += 1
        self.status.config(text='Simülasyon durdu')
        if self.busy:
            self.stopping = True
        elif self.connected or hasattr(self.board,'token'):
            self.connected = True
            self.send('off')

    def close(self):
        self.closing = True
        self.stop()


if __name__ == '__main__':
    window = tk.Tk()
    App(window)
    window.mainloop()



