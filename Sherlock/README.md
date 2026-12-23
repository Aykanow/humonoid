# Sherlock • HOLO 2050

Sherlock.cmd dosyasını aç. Başlatıcı bu bilgisayardaki Python 3.12 ve LM Studio kurulumunu kullanır. Yerel sohbet modeli openai/gpt-oss-20b, sunucu 127.0.0.1 port 1234. F11 tam ekranı, Esc animasyonu ve konuşmayı kontrol eder.

Konuş düğmesi tek bir Türkçe cümleyi en fazla 12 saniye dinler. Ses dosyası oluşturulmaz. Vosk Türkçe küçük model 0.3 sesi yerel olarak metne çevirir. İptal veya Esc ile kesebilirsin. Yanıtlar Windows Tolga sesiyle okunur. Ses açık düğmesi okumayı kapatır.

- “Hatırla: en sevdiğim renk mavi” ile bir tercih ekle. “Notlarım” kayıtları gösterir. “Notu sil 1” onayla ilk kaydı siler.
- Notlar %LOCALAPPDATA%\Sherlock2050\hafiza.json dosyasında düz metin tutulur ve yerel modele bağlam olarak verilir. Parola veya gizli bilgi ekleme.
- “Hesap makinesini aç” ve “Not defterini aç” işlemleri onay ister. Model çıktısı program çalıştıramaz.
- “Sol kol 60 derece dursun” ve “biraz daha yukarı” yalnızca 3B simülasyonu etkiler. Servo sekmesi mevcut Pıt kartının tek yüksüz servo testi içindir. Kurulum için ana projede Pit-Yazilim/Kurulum.md dosyasını oku.

Mikrofon kitaplıkları vendor klasöründe Windows x64 Python 3.12 için hazırdır. Model kaynağı https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip

## TypeScript masaüstü sürümü

Sherlock.cmd, Electron ile React ve Three.js arayüzünü açar. Eski arayüz Sherlock-Klasik.cmd ile çalışır. Python servisi bridge.py üzerinden özel bir işlem kanalı kullanır. Mikrofon yalnızca düğmeye basıldığında dinler. Ses çıkışı için Türkçe Tolga gerekir.

Geliştirme için desktop klasöründe npm ci ve npm run build çalıştır. Uygulamanın kurulu kopyası için yeniden derleme gerekmez. Electron önizleme testi, desktop içinde npm start -- --preview ile iki kol komutunu dener ve preview.png oluşturur.

## Dünya ve toplantı

Dünya sekmesi açıldığında USGS 2.5_day.geojson verisi alınır ve sekme açıkken beş dakikada bir yenilenir. Son 24 saatteki M2.5+ deprem kayıtları gösterilir. Nokta veya liste satırı seçerek derinliği görebilir, kaydı yerel modele sorabilirsin. Türkiye çevresi 35°D, 39°K merkezli 1100 km yarıçaplı bir filtredir. Bu ekran bir erken uyarı hizmeti değildir. Harita world-atlas / Natural Earth sınırlarını kullanır.

Toplantı sekmesinde bir konu yaz. Atlas öneri geliştirir, Vega eleştirir, Sherlock karar önerir. Üç yanıtı aynı yerel model sırayla üretir. Ses simgeleri metni okur. Tutanak panoya kopyalanabilir. Dur düğmesi kalan turları iptal eder. Başlamış bir model isteği arka planda tamamlanabilir.

## Dünya çapında konum arama

Sohbette “Tokyo’ya git” veya “Gize Piramitlerine git” yaz ya da mikrofonu kullan. “Orada hava nasıl?” son seçili noktayı kullanır. Dünya ekranındaki arama kutusuna doğrudan bir yer adı yazabilirsin. Birden çok eşleşmede alternatifler konum kartında gösterilir. Geniş bölgelerde veriler seçili noktayı temsil eder. Yer adları sesle hatalı tanınabilir.

Konuşma tanıma ve niyet çıkarma yereldir. Harita araması gerektiğinde yer adı OpenStreetMap Nominatim'e, hava sorgularında koordinatlar Open-Meteo'ya gider. Özel adresleri veya kişisel bilgileri arama kutusuna yazma. Uydu düğmesi seçilen noktayı Sherlock içinde Esri World Imagery katmanında gösterir. Görüntüler internet üzerinden yüklenir ve canlı değildir. 85,05° üzerindeki kutup enlemleri için küreyi kullan. Trafik düğmesi seçilen koordinatları Waze'e iletir ve haritayı Sherlock içinde gösterir. Sherlock trafik yoğunluğunu okuyamaz.

Kaynaklar: https://www.openstreetmap.org/copyright · https://open-meteo.com/ · https://developers.google.com/waze/iframe



## Göz

Göz sekmesindeki haritada veya listede bir kamu kamerası seç. US National Park Service (Büyük Kanyon ve Rainier) ile Australian Antarctic Program (Davis, Mawson, Casey) son fotoğraflarını yayımlar. Sherlock beş dakikada bir kontrol eder. Son yükleme zamanı çekim zamanı değildir. Kaynaklar gecikebilir. Harita işaretleri yaklaşık konumları gösterir.

Bilgisayar kameram sekmesinde Kamerayı aç düğmesine basınca sadece video istenir. EfficientDet Lite0, görüntüdeki nesneleri cihaz üzerinde yaklaşık olarak etiketler. Görüntüler kaydedilmez. Seslendir, son nesne listesini okur. Sekme değişikliği, Esc veya Kamerayı kapat akışı durdurur. Kamera açılmazsa Windows kamera gizlilik izinlerini kontrol et.

Kaynaklar: https://www.antarctica.gov.au/antarctic-operations/webcams/ · https://www.nps.gov/grca/learn/photosmultimedia/webcams.htm · https://www.nps.gov/mora/learn/photosmultimedia/webcams.htm · https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector
## Şehir videoları ve canlı yayınlar

Göz sekmesi şehir aramasıyla açılır. Şehir veya meydan yaz ve Canlı ya da Videolar düğmesine bas. YouTube sonuçlarını Sherlock penceresinde seç, oynatma işlemi sağlayıcının kendi oynatıcısında gerçekleşir. Kaynak erişimi ve yayın durumu değişebilir. Bazı içerikler oturum veya onay isteyebilir. Canlı olduğu yalnızca yayının kendi göstergesinden anlaşılır. Bir yayın bulunamazsa alternatif şehir adı veya İngilizce yer adı dene.

İstanbul için Haliç ve Gümüşyaka yayın bağlantıları ile Eminönü ve Boğaz video kısayolları var. “İstanbul canlı yayın aç” ve “Tokyo videolarını göster” istekleri asistan üzerinden de verilebilir. Şehir aramaları YouTube’a, doğrudan yayınlar ilgili sağlayıcıya gider. Göz sayfasından çıkışta oynatıcı kapanır. İstasyon fotoğrafları ve yerel kamera ayrı seçeneklerdir.
## Haber araştırması

Asistan bölümünde “Bugün İstanbul’da neler oldu?” veya “Gündemi özetle” gibi haber soruları otomatik taranır. Başka sorularda Haberlerde ara düğmesini açabilirsin. Mikrofonla da çalışır. Kapatana kadar haber modu açık kalır.

TRT Haber, BBC Türkçe ve CNN Türk RSS akışları kullanılır. Konulu aramalarda soru içinden çıkarılan kelimeler Google Haberler’e gönderilebilir. Özel bilgi yazma. Hafıza ve sohbet geçmişi haber aramasına eklenmez. Genel arama varsayılan olarak son üç günlük yayınları tarar. Bugün ve dün filtreleri Türkiye saatine göredir. Yayın saati, olayın yaşandığı saat olmayabilir.

Kaynak kartları, yerel modelin görebildiği başlık veya RSS özetini belirtir. Tam metin özetlenmez. Kartı seçerek kaynağı Sherlock içinde açabilirsin. Yayıncı erişimi kısıtlayabilir. Atıf numarası ve sayı denetimleri her yorumun doğruluğunu garanti etmez.
