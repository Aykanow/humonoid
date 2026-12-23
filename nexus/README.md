# NEXUS • Mark 7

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
