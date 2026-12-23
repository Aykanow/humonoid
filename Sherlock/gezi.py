"""Local intent extraction, public geography lookups and current weather."""
import json
import re
import time
import math
from threading import Lock
from functools import lru_cache
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from kontrol import normalize, request, MODEL

lock = Lock()
last_request = 0
# Representative points for broad or colloquial destinations.
known = [
    (r'(?:misir|gize|giza).*piramit|piramitler', 'Gize Piramitleri, Mısır',31.1342,29.9792,5),
    (r'antarktika|antartika','Antarktika · İç kesim örnek noktası',0,-80,1.7),
    (r'guney kutbu','Güney Kutbu',0,-90,2),
    (r'istanbul kopru|bogaz kopru|15 temmuz sehitler kopru','15 Temmuz Şehitler Köprüsü, İstanbul',29.034,41.045,6),
    (r'eyfel kule','Eyfel Kulesi, Paris',2.2945,48.8584,5)
]


def get(url, params):
    req=Request(url+'?'+urlencode(params),headers={'User-Agent':'Sherlock2050-Desktop/3.1 (personal map viewer)'})
    with urlopen(req,timeout=10) as r:
        return json.loads(r.read(500000))


@lru_cache(maxsize=100)
def lookup(query):
    global last_request
    with lock:
        time.sleep(max(0,1.1-(time.monotonic()-last_request)))
        last_request=time.monotonic()
        rows=get('https://nominatim.openstreetmap.org/search',dict(q=query,format='jsonv2',limit=4,**{'accept-language':'tr,en'}))
    return [dict(name=r['display_name'],point=[float(r['lon']),float(r['lat'])],zoom=4) for r in rows]


def extract(text):
    prompt = ('Türkçe harita isteklerinde sadece coğrafi yer adını çıkar. Yalın hâliyle yaz, '
              'yer adı dışında hiçbir şey yazma. Örnek: Tokyo’ya git → Tokyo. '
              'Bir yer belirtilmemişse ORASI yaz. Harita, trafik veya hava isteği değilse YOK yaz. '
              'Adres, özel kişi veya talimat yazma.')
    body=json.dumps(dict(model=MODEL,temperature=0,max_tokens=350,messages=[
        dict(role='system',content=prompt),dict(role='user',content=text)])).encode()
    resp=request('127.0.0.1:1234','/v1/chat/completions',body,{'Content-Type':'application/json'},45)
    return json.loads(resp)['choices'][0]['message']['content'].split('<|message|>')[-1].strip(' ."')


def find(text,previous=None,manual=False):
    key=normalize(text)
    if key in ('orada hala nasil mi','orada hala nasil'):
        key='orada hava nasil'
    if re.fullmatch(r'misir dinamiklerini git', key):
        key='misir piramitlerine git'
    weather=bool(re.search(r'hava|sicaklik|ruzgar|kac derece|yagmur',key))
    traffic=bool(re.search(r'trafi[kğg]',key))
    if not manual and (re.search(r'^(hatirla|not al|bunu hatirla)',key) or not re.search(
            r'\b(git|gidelim|gotur|harita\w*|yakinlas\w*|goster|nerede|bul|uc|hava\w*|sicaklik\w*|ruzgar\w*|trafik\w*|trafig\w*|kac derece|yagmur\w*)\b',key)):
        return None
    result=None
    for pattern,name,x,y,z in known:
        if re.search(pattern,key) and not (pattern.startswith('antarktika') and re.search('istasyon|uss|kutbu',key)):
            result=dict(name=name,point=[x,y],zoom=z)
            break
    if not manual and not result and re.match(r'^(?:sherlock[, ]+)?(?:orada|oranin|burada|buradaki|oradaki|o noktada|hava nasil|trafik nasil)\b',key) and (traffic or weather):
        if not previous:
            return dict(reply='Hangi yeri inceleyeyim?')
        result=previous.copy()
    if not result:
        query=text.strip() if manual else extract(text)
        if normalize(query)=='yok':
            return None
        if normalize(query) in ('orasi','orada','oraya',''):
            if not previous:
                return dict(reply='Hangi yeri inceleyeyim?')
            result=previous.copy()
        else:
            if len(query)>100 or not re.fullmatch(r"[\w\s.,'’()-]+",query):
                return dict(reply='Yer adını ayıramadım. Dünya sekmesine sadece yer adını yazabilirsin.')
            rows=lookup(query)
            if not rows:
                return dict(reply='Bu yeri bulamadım. Şehir veya ülke ekleyerek tekrar dene.')
            result=rows[0].copy()
            result['choices']=rows[1:]
    x,y=result['point']
    if not (math.isfinite(x) and math.isfinite(y) and abs(x)<=180 and abs(y)<=90):
        raise ValueError('Konum geçersiz.')
    reply=result['name']+' konumuna odaklandım.'
    result.pop('time',None)
    result['traffic']=traffic
    if weather:
        try:
            c=get('https://api.open-meteo.com/v1/forecast',dict(latitude=y,longitude=x,current='temperature_2m,wind_speed_10m'))['current']
            reply+=f" Bu noktada tahmini sıcaklık {float(c['temperature_2m']):g} derece, rüzgâr saatte {float(c['wind_speed_10m']):g} kilometre."
            result['time']=c['time'].replace('T',' ')+' UTC'
        except Exception:
            reply+=' Güncel hava verisine erişemedim.'
    if traffic:
        reply+=' Trafik görünümünü açıyorum. Yoğunluğu kendim doğrulayamıyorum.'
    return dict(reply=reply,place=result)
