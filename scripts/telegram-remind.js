"use strict";
/**
 * Нагадування в Telegram про відключення світла (Полтаваобленерго).
 * Запуск: GitHub Actions. Секрети й змінні лише з оточення, без хардкоду.
 */
var DATA_URLS = [
  "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
  "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json"
];
var QUEUES = ["1.1","1.2","2.1","2.2","3.1","3.2","4.1","4.2","5.1","5.2","6.1","6.2"];
var CODES = {
  yes:["on","on"], no:["off","off"], first:["off","on"], second:["on","off"],
  mfirst:["maybe","on"], msecond:["off","maybe"], mfirst_no:["maybe","off"],
  yes_msecond:["on","maybe"], maybe:["maybe","maybe"]
};
var fs = require("fs");
var path = require("path");
var LOG = process.env.SVITLO_SENT_LOG || path.join(process.cwd(), ".svitlo-sent.json");

function kyivParts(d){
  var fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone:"Europe/Kyiv", year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"
  });
  var o = {};
  fmt.formatToParts(d).forEach(function(p){ o[p.type] = p.value; });
  return { date:o.year+"-"+o.month+"-"+o.day, h:+o.hour, m:+o.minute, s:+o.second };
}
function pad(n){ return (n<10?"0":"")+n; }
function hhmm(slot){
  if(slot===48) return "24:00";
  var m = slot*30;
  return pad(Math.floor(m/60)%24)+":"+pad(m%60);
}
function shiftDate(iso, n){
  var d = new Date(iso+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
function slotsOf(group){
  var arr = [];
  for(var h=1;h<=24;h++){
    var pair = CODES[group && group[String(h)]];
    if(pair) arr.push(pair[0], pair[1]);
    else arr.push("none","none");
  }
  return arr;
}
function daysForQueue(json, q){
  var out = {}, data = (json && json.fact && json.fact.data) || {};
  Object.keys(data).forEach(function(ts){
    var g = data[ts]["GPV"+q];
    if(!g) return;
    out[kyivParts(new Date(+ts*1000)).date] = slotsOf(g);
  });
  return out;
}
function parseQueues(raw){
  return String(raw||"").split(",").map(function(s){ return s.trim(); }).filter(function(q){
    return QUEUES.indexOf(q) >= 0;
  });
}
function leadMinutes(raw){
  var n = parseInt(raw, 10);
  if(!n || n < 1 || n > 180) return 30;
  return n;
}
/** Попередження: від (подія − lead − 5 хв) до самої події. Пізній cron ще встигає, дублі ріже журнал. */
function inWarnWindow(nowMs, eventMs, leadMin){
  var start = eventMs - (leadMin + 5) * 60000;
  return nowMs >= start && nowMs < eventMs;
}
/** Повернення світла: від 2 хв до події і 10 хв після — cron може запізнитись. */
function inBackWindow(nowMs, eventMs){
  return nowMs >= eventMs - 2*60000 && nowMs < eventMs + 10*60000;
}
function eventsFor(arrToday, arrTom, kyivDate){
  var seq = (arrToday||[]).concat(arrTom||[]);
  var out = [];
  for(var i=1;i<seq.length;i++){
    var prev = seq[i-1], cur = seq[i];
    if(prev==="none" || cur==="none" || prev===cur) continue;
    var dayOff = i >= 48 ? 1 : 0;
    var date = dayOff ? shiftDate(kyivDate, 1) : kyivDate;
    var slot = i % 48;
    if((cur==="off" || cur==="maybe") && prev==="on"){
      out.push({ kind:"out", st:cur, date:date, slot:slot, idx:i });
    }
    if(cur==="on" && (prev==="off" || prev==="maybe")){
      out.push({ kind:"back", st:cur, date:date, slot:slot, idx:i });
    }
  }
  return out;
}
function eventMs(date, slot, kyivNow){
  // date+slot у Києві → UTC мс. Беремо «сьогодні» як якір і зсуваємо на різницю днів і півгодин.
  var anchor = kyivNow.date;
  var dayDelta = (Date.parse(date+"T12:00:00Z") - Date.parse(anchor+"T12:00:00Z")) / 86400000;
  var nowSlot = kyivNow.h*2 + (kyivNow.m>=30?1:0);
  var nowSec = kyivNow.h*3600 + kyivNow.m*60 + kyivNow.s;
  var targetSec = slot*1800;
  return Date.now() + (dayDelta*86400 + (targetSec - nowSec)) * 1000;
}
function loadLog(){
  try{ return JSON.parse(fs.readFileSync(LOG, "utf8")); }
  catch(e){ return { sent:{}, sched:{} }; }
}
function saveLog(log){
  var cut = Date.now() - 3*86400000;
  Object.keys(log.sent).forEach(function(k){ if(log.sent[k] < cut) delete log.sent[k]; });
  fs.writeFileSync(LOG, JSON.stringify(log));
}
function stamp(j){
  var t = j && j.lastUpdated ? Date.parse(j.lastUpdated) : 0;
  return isNaN(t) ? 0 : t;
}
function ndays(j){ return Object.keys((j && j.fact && j.fact.data) || {}).length; }
async function fetchJson(url){
  var r = await fetch(url + "?t=" + Date.now(), { cache:"no-store" });
  if(!r.ok) throw new Error("HTTP "+r.status);
  return r.json();
}
async function freshest(){
  var list = await Promise.all(DATA_URLS.map(function(u){ return fetchJson(u).catch(function(){ return null; }); }));
  var ok = list.filter(function(j){ return j && j.fact && j.fact.data; });
  if(!ok.length) throw new Error("Жодне джерело графіка не відповіло");
  ok.sort(function(a,b){ return (stamp(b)-stamp(a)) || (ndays(b)-ndays(a)); });
  return ok[0];
}
async function sendTelegram(token, chat, text){
  var r = await fetch("https://api.telegram.org/bot"+token+"/sendMessage", {
    method:"POST",
    headers:{ "content-type":"application/json" },
    body: JSON.stringify({ chat_id: chat, text: text, disable_web_page_preview: true })
  });
  if(!r.ok){
    var body = await r.text();
    throw new Error("Telegram HTTP "+r.status+" "+body.slice(0,180));
  }
}
function diffSlots(prev, next){
  var notes=[], i=0;
  if(!prev || !next || prev.length!==48 || next.length!==48) return notes;
  while(i<48){
    if(prev[i]===next[i]){ i++; continue; }
    var os=prev[i], ns=next[i], a=i;
    while(i<48 && prev[i]===os && next[i]===ns) i++;
    var range=hhmm(a)+"–"+hhmm(i);
    var mins=(i-a)*30, h=Math.floor(mins/60), m=mins%60;
    var extra=ns==="off"?" (+"+(h?h+" год"+(m?" "+m+" хв":""):m+" хв")+")":"";
    if(ns==="off" && os!=="off") notes.push("Додано відключення "+range+extra);
    else if(ns==="maybe" && os!=="maybe") notes.push("Додано можливе відключення "+range);
    else if(os==="maybe") notes.push("Скасовано можливе відключення "+range);
    else if(os==="off" && ns==="on") notes.push("Скасовано відключення "+range);
    else notes.push("Зміна "+range);
  }
  return notes;
}
function messageFor(ev, q){
  var t = hhmm(ev.slot);
  if(ev.kind==="out" && ev.st==="maybe") return "Можливе вимкнення о "+t+", черга "+q+".";
  if(ev.kind==="out") return "За графіком вимкнуть о "+t+", черга "+q+".";
  return "За графіком о "+t+" має з’явитися світло, черга "+q+".";
}
async function main(){
  var token = process.env.TELEGRAM_BOT_TOKEN || "";
  var chat = process.env.TELEGRAM_CHAT_ID || "";
  var test = process.env.SVITLO_TEST === "true" || process.env.SVITLO_TEST === "1";
  if(!token || !chat){
    console.error("Потрібні секрети TELEGRAM_BOT_TOKEN і TELEGRAM_CHAT_ID");
    process.exit(1);
  }
  if(test){
    await sendTelegram(token, chat, "Тест: нагадування «Світло» працює. Це перевірка бота, не графік.");
    console.log("тестове повідомлення надіслано");
    return;
  }
  var queues = parseQueues(process.env.SVITLO_QUEUE);
  if(!queues.length){
    console.error("Змінна SVITLO_QUEUE порожня або без відомих черг (наприклад 6.2 або 3.2,6.2)");
    process.exit(1);
  }
  var lead = leadMinutes(process.env.LEAD_MINUTES);
  var json = await freshest();
  var now = new Date();
  var kp = kyivParts(now);
  var log = loadLog();
  var sentN = 0;
  for(var qi=0; qi<queues.length; qi++){
    var q = queues[qi];
    var days = daysForQueue(json, q);
    var today = days[kp.date] || null;
    var tom = days[shiftDate(kp.date, 1)] || null;
    var hash = JSON.stringify(today||[])+"|"+JSON.stringify(tom||[]);
    var prev = log.sched[q];
    if(prev && prev.hash && prev.hash !== hash && prev.today){
      var notes = diffSlots(prev.today, today||[]);
      if(prev.tom && tom) notes = notes.concat(diffSlots(prev.tom, tom).map(function(n){ return "Завтра: "+n; }));
      var ck = "sched|"+q+"|"+kp.date+"|"+hash.slice(0,32);
      if(notes.length && !log.sent[ck]){
        await sendTelegram(token, chat, "Черга "+q+", графік змінився: "+notes.join("; "));
        log.sent[ck] = Date.now();
        sentN++;
      }
    }
    log.sched[q] = { hash:hash, today:today, tom:tom };
    if(!today) continue;
    var evs = eventsFor(today, tom, kp.date);
    for(var i=0;i<evs.length;i++){
      var ev = evs[i];
      var ms = eventMs(ev.date, ev.slot, kp);
      var id = ev.kind+"|"+q+"|"+ev.date+"|"+hhmm(ev.slot);
      if(log.sent[id]) continue;
      var hit = ev.kind==="out" ? inWarnWindow(now.getTime(), ms, lead) : inBackWindow(now.getTime(), ms);
      if(!hit) continue;
      await sendTelegram(token, chat, messageFor(ev, q));
      log.sent[id] = Date.now();
      sentN++;
    }
  }
  saveLog(log);
  console.log("надіслано "+sentN+", черги "+queues.join(","));
}
module.exports = {
  inWarnWindow: inWarnWindow, inBackWindow: inBackWindow, parseQueues: parseQueues,
  leadMinutes: leadMinutes, eventsFor: eventsFor, slotsOf: slotsOf, hhmm: hhmm, diffSlots: diffSlots
};
if(require.main === module){
  main().catch(function(e){ console.error(e.message || e); process.exit(1); });
}
