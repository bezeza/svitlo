/** Запускає deploy.sh: ставить вебхук Viber і перевіряє, що власника каналу видно. Токен та id не друкуються. */
import { viberApi, viberCall, superAdmin } from "./src/viber.mjs";

var api = viberApi(process.env.VIBER_TOKEN);
for(var attempt = 1; ; attempt++){
  try {
    await viberCall(api, "set_webhook", { url: process.env.URL + "/viber" });
    break;
  } catch(e){
    if(attempt >= 5){ console.error("Viber " + e.message); process.exit(1); }
    await new Promise(function(res){ setTimeout(res, 5000); }); // новий деплой ще розходиться по мережі
  }
}
try { await superAdmin(api); }
catch(e){ console.error("Viber " + e.message); process.exit(1); }
console.log("Viber: вебхук встановлено, канал доступний");
