# Pıt V4 kontrol merkezi

Pit-Python.cmd dosyasını çift tıkla. Bu bilgisayarda Codex ile gelen Python kullanılır. Başka bilgisayarda Tk içeren Python 3.10+ ve PATH içinde python gerekir. HOLO 2050 görünümü Pillow kullanır. Bu bilgisayarda hazırdır. Başka bilgisayarda python -m pip install Pillow ile kurabilirsin. F11 tam ekranı açıp kapatır. Fare tekerleği yakınlığı ayarlar. Işıklı halkalar ve dalga çizgileri görsel efektlerdir. AI erişilebilir göstergesi modelin yerel sunucunun listesinde olduğunu belirtir.

Başlatıcı LM Studio'nun yerel sunucusunu açmayı dener. Serbest cümleler için LM Studio'da openai/gpt-oss-20b modelini yükle ve 127.0.0.1 üzerinde 1234 portunu kullan. Uygulama kapanınca LM Studio çalışmaya devam edebilir. Sohbetin son üç turu bellekte tutulur.

“Sağa bak, gülümse, el salla” gibi hazır komutlar model olmadan çalışır. “Bana sol elinle selam verir misin?” gibi istekleri model yorumlar. En fazla sekiz hareket kabul edilir. Görünümü fareyle döndür. Başlangıç pozu sıfırlar. Dur veya Esc animasyonu durdurur, bekleyen model yanıtını yok sayar ve bağlı karta sinyali kesme isteği gönderir.

## Kart geldiğinde

Kurulum.md içindeki mevcut PitServo kart yazılımı ve tek yüksüz servo denemesi için hazırlanmıştır. Pit-Servo ağına bağlanıp kartı bul düğmesini kullan. Uygulama 192.168.4.1 adresini varsayar. Kartı bulmak yalnızca durumu okur. Merkez komutu onay ister. Paneldeki değer kartın bildirdiği darbe süresidir. Gerçek konum ölçülmez.

Yapay zekâ ve animasyon düğmeleri servo hareketi başlatamaz. Kontrol kartı komutsuz beş saniye sonunda sinyali kapatır. Bağlantı kaybında durdurma isteği ulaşmayabilir. Sinyal kesme güç kesme işlevi görmez.

## Kapsam

Model V4 ölçülerinden çizilen basitleştirilmiş bir önizlemedir. Çarpışma, yük ve denge hesabı yoktur. Çoklu servo için kanal eşlemesi, eklem yönleri, merkez ve uç değerlerin ölçülmesi, kart yazılımı ve geri bildirim tasarımı gerekir. Mevcut kart yazılımı sadece kanal 0 içindir.

Testler için bu klasörde python -B test_pit.py çalıştır.
Türkçe sesli yanıtlar Windows Tolga sesiyle açılır. Sohbet sekmesindeki Ses açık düğmesi sesi kapatır. Esc sesi ve hareketi durdurur. Sol kol 60 derece dursun ve ardından biraz daha yukarı yazmayı dene. Biraz için 15 derece kullanılır. Pozlar yalnızca simülasyondadır.
