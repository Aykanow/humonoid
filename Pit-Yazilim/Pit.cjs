const readline = require("node:readline/promises");
const base = "http://127.0.0.1:1234/v1";
const actions = new Map([
  ["el salla", "El sallama"], ["dur", "Duruş"], ["gülümse", "Gülümseme"],
  ["sağa bak", "Sağa bakış"], ["sola bak", "Sola bakış"]
]);

async function main() {
  const terminal = readline.createInterface({input:process.stdin,output:process.stdout});
  console.log("Pıt | Bilgisayar simülasyonu • Motor bağlantısı kapalı");
  console.log("El salla, gülümse, sağa bak, sola bak, dur veya bir soru yaz. Çıkış için q.");
  const history = [{role:"system",content:"Sen Pıt adlı robotun Türkçe simülasyonusun. Kısa Türkçe cevap ver. Sensör, kamera ve motor erişimin yok. Fiziksel bir şey yaptığını iddia etme."}];
  try {
    while(true) {
      const input = (await terminal.question("Sen > ")).trim();
      const key = input.toLocaleLowerCase("tr").replace(/^pıt[, ]+/,"").replace(/[.!?]+$/,"").trim();
      if(key==="q" || key==="çıkış") break;
      if(!key) continue;
      if(actions.has(key)){
        console.log("Komut önizlemesi > "+actions.get(key));
        continue;
      }
      try {
        const models = await fetch(base+"/models",{signal:AbortSignal.timeout(4000)});
        if(!models.ok) throw Error("LM Studio HTTP "+models.status);
        const available=(await models.json()).data.filter(m=>!/embed/i.test(m.id));
        const model=available.find(m=>/qwen3.*4b/i.test(m.id)) || available.find(m=>/gpt-oss-20b/i.test(m.id)) || available[0];
        if(!model) throw Error("LM Studio’da bir sohbet modeli aç.");
        console.log("Model > "+model.id);
        const user={role:"user",content:input};
        const result=await fetch(base+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({model:model.id,messages:[...history,user],max_tokens:800,stream:false}),signal:AbortSignal.timeout(120000)});
        if(!result.ok) throw Error("Model yanıt vermedi. HTTP "+result.status+" • LM Studio yükleme durumunu kontrol et.");
        const text=(await result.json()).choices[0].message.content?.trim();
        if(!text) throw Error("Boş yanıt. Daha kısa bir soru dene.");
        console.log("Pıt > "+text);
        history.push(user,{role:"assistant",content:text});
        if(history.length>9) history.splice(1,2);
      } catch (error) {
        console.log(error.message==="fetch failed"?"LM Studio > Developer > Start Server (1234) ile sohbeti aç. Komutlar kullanılabilir.":error.message);
      }
    }
  } finally {terminal.close();}
}
main().catch(e=>{if(e.code!=="ERR_USE_AFTER_CLOSE") console.error(e.message)});
