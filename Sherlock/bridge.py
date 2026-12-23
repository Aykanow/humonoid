"""Private stdin/stdout connection to the desktop process."""
import sys
import json
from threading import Event, Lock, Thread
import ctypes

from kontrol import parse, direct, describe, ask, Servo, MODEL, request
from ses import Speaker
import asistan
import gezi
import haber
import re

speaker = Speaker()
board = Servo()
cancel = Event()
output = Lock()
hardware = Lock()
history = []
generation = 0


def confirm(message):
    return ctypes.windll.user32.MessageBoxW(None,message,'Sherlock',0x104|0x20)==6


def handle(msg, version):
    global history, generation, cancel
    op = msg['op']
    if op == 'stop':
        generation += 1
        cancel.set()
        speaker.stop()
        with hardware:
            if hasattr(board, 'token'):
                return board.send('off')
        return {}
    if op == 'mute':
        speaker.stop()
        return {}
    if op == 'debate':
        from toplanti import discuss
        return discuss(msg['topic'],msg['role'],msg['turns'])
    if op == 'read':
        speaker.speak(msg['text'][:1000])
        return {}
    if op == 'health':
        return any(m['id']==MODEL for m in json.loads(request('127.0.0.1:1234','/v1/models',timeout=2))['data'])
    if op == 'servo':
        with hardware:
            if generation != version:
                return {}
            return board.connect() if msg['cmd']=='connect' else board.send(msg['cmd'])
    if op == 'listen':
        speaker.stop()
        cancel = Event()
        return asistan.listen(cancel)
    if op not in ('chat','location'):
        raise ValueError('Bilinmeyen işlem')
    text = msg['text'][:1000]
    speaker.stop()
    plan = parse(text)
    if plan == ['Dur']:
        handle({'op':'stop'},version)
        return dict(stopped=True)
    exact = direct(text,msg.get('last'),msg['pose'])
    if op=='chat' and not plan and not exact and (msg.get('news') or haber.intent(text)):
        result=haber.research(text,lambda:generation!=version)
        if generation!=version or not result:
            return {}
        if msg.get('sound'):
            speaker.speak(re.sub(r'\[\d+\]','',result['reply']))
        return dict(moves=[],**result)
    if not plan and not exact:
        try:
            route=gezi.find(text,msg.get('place'),op=='location')
        except Exception:
            route=dict(reply='Harita araması tamamlanamadı. İnternet bağlantısını kontrol et veya Dünya bölümüne yer adını yaz.')
        if route:
            if generation!=version:
                return {}
            if msg.get('sound'):
                speaker.speak(route['reply'])
            return dict(moves=[],**route)
    if plan or exact:
        reply,moves = exact or (describe(plan),plan)
    else:
        reply = asistan.local(text,confirm)
        moves = []
        if reply == 'Not silindi.':
            history.clear()
        if not reply:
            reply,moves = ask(text,history,msg['pose'],asistan.notes())
    if generation != version:
        return {}
    history = history[-4:] + [dict(role='user',content=text[:500]),
        dict(role='assistant',content=json.dumps(dict(yanit=reply[:500],hareketler=moves),ensure_ascii=False))]
    if msg.get('sound') and reply:
        speaker.speak(reply)
    return dict(reply=reply,moves=moves)


def respond(msg,version):
    try:
        result = dict(value=handle(msg,version))
    except Exception as error:
        result = dict(error=str(error) or 'Bağlantı kurulamadı.')
    with output:
        print(json.dumps(dict(id=msg['id'],**result)),flush=True)


if __name__=='__main__':
    try:
        for line in sys.stdin:
            item=json.loads(line)
            if item['op'] in ('stop','mute'):
                respond(item,generation)
            else:
                Thread(target=respond,args=(item,generation),daemon=True).start()
    finally:
        try:
            handle({'op':'stop'},generation)
        except OSError:
            pass


