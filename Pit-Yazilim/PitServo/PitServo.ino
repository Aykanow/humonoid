#include <WiFi.h>
#include <WebServer.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include <esp_system.h>

WebServer server(80);
Adafruit_PWMServoDriver pwm(0x40);
bool active = false;
int pulse = 1500;
unsigned long lastCommand = 0;
String token;

const char page[] PROGMEM = R"HTML(
<!doctype html><html lang="tr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pıt | Servo testi</title>
<style>
body{background:#102234;color:#edfaff;font:18px system-ui;margin:8vh auto;padding:20px;max-width:420px}
button{padding:18px 10px;margin:6px 0;border:0;border-radius:12px;font:bold 17px system-ui;width:100%;background:#89e6d4;color:#12263b}
div{display:flex;gap:12px}#off{background:#ffac96}output{display:block;font-size:25px;padding:20px 0}
</style>
<small>PIT  /  KANAL 0</small><h1>Tek servo testi</h1>
<p>Servo kolunu mekanizmadan ayır. Başlatınca motor merkeze dönebilir.</p>
<output id="state">Bağlanıyor…</output>
<button id="start" onclick="sendCmd('start')">Merkezde başlat</button>
<div><button id="minus" onclick="sendCmd('minus')">−25 µs</button>
<button id="plus" onclick="sendCmd('plus')">+25 µs</button></div>
<button id="off" onclick="sendCmd('off')">Sinyali kes</button>
<p>5 saniye komut gelmezse sinyal kesilir. Gücü kesmek için harici beslemeyi kapat.</p>
<script>
let busy=false;
async function sendCmd(cmd){
 if(busy && cmd==='status')return;
 busy=true;
 try{
 const r=await fetch('/control',{method:'POST',headers:{'X-Pit':'TOKEN'},body:new URLSearchParams({cmd})});
 if(!r.ok)throw Error();
 const s=await r.json();
 document.getElementById('state').textContent=s.active?s.pulse+' µs':'Sinyal kapalı';
 document.getElementById('start').disabled=s.active;
 for(const id of ['minus','plus'])document.getElementById(id).disabled=!s.active;
 }catch(e){document.getElementById('state').textContent='Bağlantıyı kontrol et';}
 finally{busy=false;}
}
sendCmd('status');setInterval(()=>sendCmd('status'),1000);
</script></html>
)HTML";

void stopSignal(){
  pwm.setPWM(0,0,4096);
  active=false;
}

void control(){
  if(server.header("X-Pit")!=token){
    server.send(403,"text/plain","Yeniden baglan");
    return;
  }
  String cmd=server.arg("cmd");
  if(cmd=="off") stopSignal();
  else if(cmd=="start" && !active){
    pulse=1500;
    pwm.writeMicroseconds(0,pulse);
    active=true;
    lastCommand=millis();
  }else if(active && (cmd=="plus" || cmd=="minus")){
    pulse=constrain(pulse+(cmd=="plus"?25:-25),1350,1650);
    pwm.writeMicroseconds(0,pulse);
    lastCommand=millis();
  }
  String reply=String("{\"active\":")+(active?"true":"false")+",\"pulse\":"+String(pulse)+"}";
  server.send(200,"application/json",reply);
}

void setup(){
  Serial.begin(115200);
  Wire.begin(21,22);
  if(!pwm.begin()){
    while(true){Serial.println("PCA9685 bulunamadi. 0x40 ve kablolari kontrol et.");delay(1500);}
  }
  pwm.setPWMFreq(50);
  for(int i=0;i<16;i++) pwm.setPWM(i,0,4096);
  WiFi.mode(WIFI_AP);
  char password[13];
  snprintf(password,sizeof(password),"%08lx%04lx",(unsigned long)esp_random(),(unsigned long)(esp_random()&0xffff));
  token=String(esp_random(),HEX)+String(esp_random(),HEX);
  if(!WiFi.softAP("Pit-Servo",password,1,false,1)){
    Serial.println("Wi-Fi baslatilamadi");
    return;
  }
  Serial.printf("Pit-Servo | Sifre: %s\n",password);
  Serial.println(WiFi.softAPIP());
  const char* keys[]={"X-Pit"};
  server.collectHeaders(keys,1);
  server.on("/",HTTP_GET,[](){
    String html(page);
    html.replace("TOKEN",token);
    server.sendHeader("Cache-Control","no-store");
    server.send(200,"text/html; charset=utf-8",html);
  });
  server.on("/control",HTTP_POST,control);
  server.begin();
}
void loop(){
  if(active && (millis()-lastCommand>=5000 || WiFi.softAPgetStationNum()==0)) stopSignal();
  server.handleClient();
  delay(2);
}
