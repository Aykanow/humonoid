import json
from kontrol import request, MODEL

ROLES = [
    'Atlas olarak somut bir öneri sun. Nedenini ve gereken kaynakları belirt.',
    'Vega olarak Atlas’ın önerisindeki en önemli varsayımı sorgula. Somut bir alternatif veya test öner.',
    'Sherlock olarak iki görüşü karşılaştır, gerekçeli karar ver. İlk adımı ve başarı ölçütünü yaz.'
]


def discuss(topic, role, turns):
    if type(role) is not int or not 0 <= role < 3 or len(turns) != role:
        raise ValueError('Geçersiz toplantı sırası.')
    prompt = ('Proje bilgisi: Sherlock bir Windows masaüstü asistanı. Electron, React, Three.js, Python ve yerel GPT-OSS 20B kullanıyor. '
              'Türkçe Vosk mikrofon girişi, sesli cevap, kalıcı notlar, 3B robot, USGS deprem küresi ve üç rollü toplantı zaten var. '
              'Sherlock konusunda mevcut özellikleri yeniden önerme. Ücretsiz yerel çözümlere öncelik ver. '
              'Türkçe bir proje toplantısındasın. '+ROLES[role]+
              ' En fazla 65 kelime, düz Türkçe metin yaz. Sadece kendi görüşünü yaz. '
              'Araç erişimin yok, işlem yaptığını iddia etme. Bilmediğin donanım özelliklerini uydurma.')
    context = 'Konu: '+topic[:500]
    for name, opinion in zip(('Atlas','Vega'),turns):
        context += '\n'+name+': '+opinion[:1200]
    body = json.dumps(dict(model=MODEL,temperature=.35,max_tokens=950,
        messages=[dict(role='system',content=prompt),dict(role='user',content=context)])).encode()
    raw = request('127.0.0.1:1234','/v1/chat/completions',body,{'Content-Type':'application/json'},150)
    answer = json.loads(raw)['choices'][0]['message']['content'].strip()
    if '<|channel|>final' in answer:
        answer = answer.split('<|channel|>final')[-1].split('<|message|>')[-1].strip()
    if not answer or '<|' in answer:
        raise ValueError('Yanıt tamamlanmadı. Daha kısa bir konu dene.')
    return answer.replace("**", "")

