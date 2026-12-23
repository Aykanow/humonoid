import json
import os
import re
import subprocess
import sys
from pathlib import Path
from datetime import datetime
from functools import lru_cache
from kontrol import normalize

BASE = Path(__file__).resolve().parent
sys.path.append(str(BASE/'vendor'))
MEMORY = Path(os.environ['LOCALAPPDATA'])/'Sherlock2050'/'hafiza.json'


def notes():
    if not MEMORY.exists():
        return []
    data = json.loads(MEMORY.read_text(encoding='utf8'))
    if not isinstance(data,list) or not all(isinstance(x,str) for x in data):
        raise ValueError('Hafıza okunamadı.')
    return data


def save(items):
    MEMORY.parent.mkdir(parents=True,exist_ok=True)
    tmp = MEMORY.with_suffix('.tmp')
    tmp.write_text(json.dumps(items,ensure_ascii=False),encoding='utf8')
    tmp.replace(MEMORY)


def local(text, confirm):
    clean = re.sub(r'^(sherlock|şerlok|şer lok)[, ]+', '', text.strip(), flags=re.I)
    key = normalize(clean)
    if key in ('saat kac','saat','saat kac oldu'):
        return datetime.now().strftime('Şu an saat %H:%M.')
    if key in ('bugun ayin kaci','bugunun tarihi','tarih'):
        return datetime.now().strftime('Bugün %d.%m.%Y.')
    if key in ('yardim','neler yapabilirsin'):
        return ('Ben Sherlock. Sohbet edebilir, hareket gösterebilir ve not tutabilirim. '
                '“Hatırla: en sevdiğim renk mavi”, “notlarım”, “notu sil 1” veya “hesap makinesini aç” diyebilirsin.')
    if key in ('notlarim','hafizam','neleri hatirliyorsun','ne hatirliyorsun'):
        return '\n'.join(f'{i}. {s}' for i,s in enumerate(notes(),1)) or 'Kayıtlı not yok.'
    match = re.fullmatch(r'(?:(?:bunu )?hatırla|hatirla|not al)[:, ]+(.+)',clean,re.I)
    if match:
        item = match[1].strip()
        items = notes()
        if not item or len(item)>200 or len(items)>=20:
            return 'En fazla 20 not ve her notta 200 karakter saklayabilirim.'
        if item not in items:
            items.append(item)
            save(items)
        return 'Bu bilgiyi bilgisayardaki hafızama ekledim.'
    match = re.fullmatch(r'notu sil (\d{1,3})',key)
    if match:
        i = int(match[1])-1
        items = notes()
        if not 0<=i<len(items):
            return 'Bu numarada not yok.'
        if confirm('Not silinsin mi?\n'+items[i]):
            items.pop(i)
            save(items)
            return 'Not silindi.'
        return 'Notu korudum.'
    for label,pattern,exe in [('Hesap makinesi','hesap makinesi(?:ni)?','calc.exe'),
                              ('Not Defteri','not defteri(?:ni)?','notepad.exe')]:
        if re.fullmatch(r'(?:lutfen )?'+pattern+r' (?:ac|acar misin|acabilir misin)',key):
            if confirm(label+' açılsın mı?'):
                subprocess.Popen([str(Path(os.environ['SystemRoot'])/'System32'/exe)])
                return label+' için başlatma isteği gönderdim.'
            return 'İptal ettim.'


@lru_cache(maxsize=1)
def engine():
    import vosk
    vosk.SetLogLevel(-1)
    return vosk.Model(str(BASE/'vosk-model-small-tr-0.3'))


def listen(cancel):
    import sounddevice as sd
    import vosk
    model = engine()
    if cancel.is_set():
        return ''
    rate = int(sd.query_devices(kind='input')['default_samplerate'])
    rec = vosk.KaldiRecognizer(model,rate)
    with sd.RawInputStream(samplerate=rate,channels=1,dtype='int16') as stream:
        for _ in range(120):
            if cancel.is_set():
                return ''
            data,_ = stream.read(rate//10)
            if rec.AcceptWaveform(bytes(data)):
                phrase = json.loads(rec.Result()).get('text','')
                if phrase:
                    return phrase
    return json.loads(rec.FinalResult()).get('text','')
