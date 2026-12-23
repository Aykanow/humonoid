# Pıt — tek servo denemesi

1. Arduino IDE 2 ayarlarında Ek Kart Yöneticisi URL’lerine https://espressif.github.io/arduino-esp32/package_esp32_index.json ekle. Kart Yöneticisi'nden esp32 by Espressif Systems, Kütüphane Yöneticisi'nden Adafruit PWM Servo Driver Library ve bağımlılıklarını yükle.
2. Enerji kesikken ESP32 WROOM 32D kartından PCA9685 kartına 3V3 → VCC, GND → GND, GPIO21 → SDA ve GPIO22 → SCL bağla. Adres 0x40. İlk denemede tüm mekanik bağlantıları çıkar. Tek MG90S servoyu kanal 0'a S, V+, GND işaretlerine göre tak. Harici regüleli 5 V 2 A kaynağı servo besleme klemensinin V+ ve GND uçlarına bağla. ESP32 USB ile beslenir. Ortak GND gereklidir. Servo beslemesini kartın 3V3 pininden verme.
3. Servo kaynağı kapalıyken PitServo/PitServo.ino dosyasını aç. ESP32 Dev Module ve doğru COM portunu seç, doğrula ve yükle. Seri Monitörü 115200 baud açıp EN tuşuna bas. Her yeniden başlatmada yeni Wi-Fi şifresi üretilir.
4. Pit-Servo ağına bağlan, internet yok uyarısında bağlantıyı koru. Seri Monitörde yazan IP adresini http:// ile aç. Sinyal kapalı durumunu görünce harici servo beslemesini aç. Merkezde başlat, sonra tek adım dene. Sinyali kes düğmesi elektrik bağlantısını kesmez. Test sonunda beslemeyi kapat.
5. Hareket aralığı 1350–1650 mikrosaniye. Bunlar yaklaşık darbe süreleridir. Mekanik sınırları ve nötr noktayı her servoda ayrıca ölç. Bu yazılımı yüklü veya ayakta duran robotta kullanma. Sinyal kesilince eklem yük altında boşalabilir.

Bu ilk sürüm tüm kart çıkışlarını başlangıçta kapatır, yalnızca kanal 0'ı kontrol eder. Donanım testi yapılmadı.
