"use strict";
/**
 * Пише публічне ім’я бота в telegram.json. Токен у файл не потрапляє.
 * TELEGRAM_BOT_USERNAME має пріоритет. Інакше getMe за TELEGRAM_BOT_TOKEN.
 * Порожнє ім’я ховає кнопку на сайті.
 */
var fs = require("fs");
var path = require("path");

function cleanUser(raw){
  var s = String(raw || "").trim().replace(/^@/, "");
  return /^[A-Za-z0-9_]{5,32}$/.test(s) ? s : "";
}
async function fromApi(token){
  if(!token) return "";
  var r = await fetch("https://api.telegram.org/bot" + token + "/getMe");
  var j = await r.json().catch(function(){ return {}; });
  if(!j.ok) return "";
  return cleanUser(j.result && j.result.username);
}
async function main(){
  var name = cleanUser(process.env.TELEGRAM_BOT_USERNAME);
  if(!name) name = await fromApi(process.env.TELEGRAM_BOT_TOKEN || "");
  var file = path.join(process.cwd(), "telegram.json");
  var body = JSON.stringify({ username: name }, null, 2) + "\n";
  fs.writeFileSync(file, body);
  console.log(name ? "telegram.json: @" + name : "telegram.json: ім’я невідоме, кнопку сховано");
}
if(require.main === module){
  main().catch(function(e){ console.error(e.message || e); process.exit(1); });
}
module.exports = { cleanUser: cleanUser };
