# NEXUS • Mark 8

## Mark 8 kullanımı

Mevcut ortamda `python -m pip install -r requirements.txt` çalıştırın.
Metin için `ollama pull qwen2.5:7b`, görseller için ayrıca
`ollama pull moondream:latest` gerekir. Görsel model `NEXUS_VISION_MODEL`
değişkeniyle seçilebilir.

- **Dosya analizi** PDF, DOCX, UTF-8 TXT/MD, JPG, PNG ve WebP kabul eder.
  Üst sınır 8 MB, görselde 12 megapiksel, belge metninde 6.500 karakter,
  PDF'de 25 sayfadır. Şifreli PDF ve taramalarda OCR desteklenmez.
  Moondream görseli betimler, Qwen bu betimlemeyi kullanarak yanıt verir.
  Görsel ayrıntıları eksik olabilir. Dosyayı ve sonucu SQLite'a kaydetmez.
- **Zamanlayıcı** tarayıcı kapalıyken çalışır, sunucu açık olmalıdır.
  Hatırlatma, yerel AI isteği, sistem raporu veya son haber bülteni seçin.
  Tek seferlik veya 15 dakika, bir saat, 24 saat aralıklı seçenekler vardır.
  Görevler sırayla yürütülür. Gecikmiş tekrarlar tek çalışmaya indirgenir.
  Kesilmiş iş yeniden başlatılmaz. Sıradaki tekrar varsa korunur.
- **Bildirimler** son 50 sonucu gösterir, görünür sekmede 10 saniyede
  yenilenir. Plan içeriği, profil ve bildirimler SQLite'a kaydedilir.
- **Ajan adı** düğmesinden isim, yanıt tarzı ve anlatım tercihi seçilir.
- **Pıt** isteğe bağlıdır. Güvenilen yerel ağda kendi cihazınızın özel IPv4
  adresini `NEXUS_PIT_HOST`, yetkili oturum anahtarını `NEXUS_PIT_TOKEN`
  ortam değişkenine ayarlayıp sunucuyu başlatın. Anahtarı depoya yazmayın.
  İletişim düz HTTP üzerinden yalnızca POST /control ile cmd=status gönderir.
  Hareket komutları yoktur. Pıt donanımı olmadan diğer işlevler çalışır.

## Mark 7 kullanımı

- **Konuş** düğmesi Türkçe metni komut alanına yazar. Metni kontrol edip
  Gönder'e basın. Tarayıcıya bağlı olarak ses çevrimiçi işlenebilir.
  Sesli yanıt varsayılan olarak kapalıdır. Tarayıcının ses ve mikrofon
  desteğine, işletim sisteminin yüklü seslerine ve mikrofon iznine bağlıdır.
- **Yönet** ile kalıcı hafızada arayın, kayıt ekleyin ve içerik, kategori
  veya önem değerini düzenleyin. Silme onay gerektirir. Sohbet ve görev
  geçmişindeki kopyalar korunur.
- **Filtrele** ile görevleri başlık ve durum üzerinden bulun. Sayfa başına
  20 kayıt gösterilir. Sunucu yeniden açıldığında bitmemiş görevler
  “Yarım kaldı” olarak gösterilir. Aynı veritabanı için tek sunucu kullanın.
- Başarılı haber özeti, içerik aynı kaldıkça çalışan sunucuda yeniden
  kullanılır. Ollama'ya son istekten sonra 90 saniye bellekte kalması
  bildirilir. Sonraki ilk yanıt model yüklenirken gecikebilir.

Yeni bilgisayara geçiş için [AGENTS.md](AGENTS.md) dosyasını okuyun.
Bağlantı koptuğunda panel 1, 2, 4, 8, 16 ve ardından 30 saniyelik aralıklarla
yeniden dener. Açık sayfanın oturumu korunur. Gönderilen komut tekrarlanmaz.
Sunucudan gelen tüm WebSocket iletileri `core/events.py` şemasını kullanır.
İçerik, başlangıç durumu dahil, `data` alanındadır.
Terminalde yukarı ve aşağı okları önceki komutları getirir. İptal düğmesi
bu sekmenin etkin ajan görevini durdurur. Şematik harita, haber başlıklarında
geçen tanımlı yer adlarına göre filtreleme sağlar.

Python 3.11+ ile Windows'ta start.bat çalıştırın. Diğer sistemlerde sanal ortamda
`python -m pip install -r requirements.txt` ve `python main.py` çalıştırın.
http://127.0.0.1:8000 adresini açın. Sunucuyu Ctrl+C ile durdurabilirsiniz.

- Hatırla: Robotumun adı Pıt
- /ara robot
- /durum

Sohbet için yerel Ollama servisinde qwen2.5:7b gerekir. Başka bir model için
NEXUS_MODEL değişkenini ayarlayın. NEXUS_PORT ile portu değiştirebilirsiniz.
Önizleme tek kullanıcı içindir. Sekmeler kalıcı hafızayı ve görev geçmişini paylaşır.
Komutlar data/nexus.sqlite3 içinde düz metin olarak saklanır. Gizli bilgi girmeyin.
Panel her iki saniyede sistem ölçümlerini gösterir. BBC Dünya ve Türkçe RSS
akışları beş dakika arayla yenilenir. Ollama açıksa bülten özeti üretilir.
`/haber robotik` komutu model gerektirmez. DuckDuckGo sonuçları beş dakika
saklanır. Arama çalışmazsa Google Haberler RSS, ardından son yerel başlıklar kullanılır.
AI da güncel bilgi için arama aracını seçebilir. Arama sorguları DuckDuckGo
ve gerektiğinde Google Haberler servisine gönderildiğinden gizli bilgi paylaşmayın.

Testler: `python -m unittest discover -s tests -v`.
Gerçek Ollama denemesi için `python check_model.py` çalıştırın.
Bu komut geçici bir SQLite dosyasında planlama, akış ve yanıt kaydını sınar.
