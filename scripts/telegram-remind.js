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
var { renderSchedulePng, renderWeekPng, totalsLine } = require("./schedule-card");
var LOG = process.env.SVITLO_SENT_LOG || path.join(process.cwd(), ".svitlo-sent.json");
var DEBOUNCE_MS = 10 * 60 * 1000;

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
function dailyAtMinutes(raw){
  var m = String(raw || "07:00").trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!m) return 7*60;
  var h = +m[1], min = +m[2];
  if(h > 23 || min > 59) return 7*60;
  return h*60 + min;
}
function shortDate(iso){ var p = iso.split("-"); return p[2]+"."+p[1]; }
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
async function sendTelegram(token, chat, text, silent){
  var r = await fetch("https://api.telegram.org/bot"+token+"/sendMessage", {
    method:"POST",
    headers:{ "content-type":"application/json" },
    body: JSON.stringify({
      chat_id: chat,
      text: text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      disable_notification: !!silent
    })
  });
  if(!r.ok){
    var body = await r.text();
    throw new Error("Telegram HTTP "+r.status+" "+body.slice(0,180));
  }
}
function keyboard(){
  return {
    inline_keyboard: [
      [
        { text:"Сьогодні", callback_data:"day:today" },
        { text:"Завтра", callback_data:"day:tom" }
      ],
      [
        { text:"Усі черги", callback_data:"queues" },
        { text:"Відкрити сайт", url:"https://bezeza.github.io/svitlo" }
      ]
    ]
  };
}
function inQuiet(kp, spec){
  var m = String(spec || "23-07").match(/(\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?/);
  if(!m) return false;
  var start = (+m[1])*60 + (+m[2]||0);
  var end = (+m[3])*60 + (+m[4]||0);
  var now = kp.h*60 + kp.m;
  if(start === end) return false;
  if(start < end) return now >= start && now < end;
  return now >= start || now < end;
}
function inClockWindow(kp, atMin, lenMin){
  var now = kp.h*60 + kp.m;
  return now >= atMin && now < atMin + lenMin;
}
function hoursOf(slots){
  if(!slots) return null;
  var off = 0, may = 0;
  for(var i=0;i<slots.length;i++){
    if(slots[i]==="off") off++;
    else if(slots[i]==="maybe") may++;
  }
  return { off: off/2, maybe: may/2 };
}
function photoForm(token, method, fields, png){
  var fd = new FormData();
  Object.keys(fields).forEach(function(k){ fd.append(k, fields[k]); });
  fd.append("photo", new Blob([png], { type:"image/png" }), "svitlo.png");
  return fetch("https://api.telegram.org/bot"+token+"/"+method, { method:"POST", body: fd })
    .then(function(r){ return r.json(); });
}
async function sendPhoto(token, chat, png, caption, silent){
  var json = await photoForm(token, "sendPhoto", {
    chat_id: String(chat),
    caption: String(caption).slice(0, 1000),
    parse_mode: "HTML",
    disable_notification: silent ? "true" : "false",
    reply_markup: JSON.stringify(keyboard())
  }, png);
  if(!json.ok) throw new Error("sendPhoto "+(json.description||"fail"));
  return json.result.message_id;
}
async function editPhoto(token, chat, messageId, png, caption){
  var json = await photoForm(token, "editMessageMedia", {
    chat_id: String(chat),
    message_id: String(messageId),
    media: JSON.stringify({ type:"photo", media:"attach://photo", caption: String(caption).slice(0, 1000), parse_mode:"HTML" }),
    reply_markup: JSON.stringify(keyboard())
  }, png);
  return json;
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
function html(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function siteLine(){ return "<a href=\"https://bezeza.github.io/svitlo\">bezeza.github.io/svitlo</a>"; }
function withSite(text){ return text+"\n"+siteLine(); }
function noteLine(n){
  var text = n
    .replace(/^Завтра: Додано відключення /, "Завтра без світла ")
    .replace(/^Завтра: Додано можливе відключення /, "Завтра можливо ")
    .replace(/^Завтра: Скасовано можливе відключення /, "Завтра скасовано можливе ")
    .replace(/^Завтра: Скасовано відключення /, "Завтра скасовано ")
    .replace(/^Додано відключення /, "Без світла ")
    .replace(/^Додано можливе відключення /, "Можливо ")
    .replace(/^Скасовано можливе відключення /, "Скасовано можливе ")
    .replace(/^Скасовано відключення /, "Скасовано ");
  var em = "🔴";
  if(n.indexOf("можлив") >= 0) em = "🟡";
  else if(n.indexOf("Скасовано") >= 0) em = "⚪️";
  return em+" "+html(text);
}
function changeText(q, notes, slots, kp){
  var lines = ["⚡️ <b>Зміни у графіку · Черга "+html(q)+"</b>"];
  (notes||[]).forEach(function(n){ lines.push(noteLine(n)); });
  if(slots && kp){
    var slot = kp.h*2 + (kp.m>=30?1:0);
    var sec = kp.h*3600 + kp.m*60 + kp.s;
    for(var i=slot+1;i<slots.length;i++){
      if(slots[i]==="off" || slots[i]==="maybe"){
        var left = Math.max(1, Math.round((i*1800 - sec)/60));
        lines.push("⏰ "+(slots[i]==="maybe"?"Можливе вимкнення":"Вимкнуть")+" через "+left+" хв");
        break;
      }
    }
    for(var j=slot;j<slots.length;j++){
      if(slots[j]!=="on") continue;
      var k = j;
      while(k<slots.length && slots[k]==="on") k++;
      if(j > slot) lines.push("🟢 Далі світло до "+html(hhmm(k)));
      break;
    }
  }
  lines.push("⚠ Час перемикання черг до 30 хв");
  return lines.join("\n");
}
function reminderText(ev, seq, mins){
  var t = hhmm(ev.slot);
  if(ev.kind === "back"){
    var nextOut = null;
    for(var i=ev.idx+1;i<seq.length;i++){
      if(seq[i]==="off" || seq[i]==="maybe"){ nextOut = i; break; }
    }
    var back = ["🟢 <b>Світло мало з’явитися</b> (за графіком "+html(t)+")"];
    if(nextOut != null) back.push("⏭ Наступне відключення о "+html(hhmm(nextOut%48)));
    return back.join("\n");
  }
  var head = ev.st==="maybe"
    ? "🟡 <b>Можливе вимкнення о "+html(t)+"</b>"
    : "🔴 <b>Вимкнення о "+html(t)+"</b>";
  var lines = [head+" · через "+mins+" хв"];
  for(var j=ev.idx+1;j<seq.length;j++){
    if(seq[j]==="on"){ lines.push("🟢 Світло дадуть о "+html(hhmm(j%48))); break; }
  }
  return lines.join("\n");
}
function summaryText(q, h){
  return [
    "📊 <b>Підсумок дня · Черга "+html(q)+"</b>",
    "🔴 "+html(durHours(h.off)),
    "🟡 "+html(durHours(h.maybe))
  ].join("\n");
}
function cardOpts(q, date, slots, kp, generated){
  var isToday = date === kp.date;
  var nowFrac = null;
  if(isToday) nowFrac = (kp.h*3600 + kp.m*60 + kp.s) / 86400;
  return {
    queueLabel: "Черга "+q,
    dateLabel: (isToday ? "Сьогодні, " : "Завтра, ")+shortDate(date),
    totals: totalsLine(slots),
    slots: slots,
    nowFrac: nowFrac,
    footer: "Згенеровано "+shortDate(kp.date)+", "+pad(kp.h)+":"+pad(kp.m)+" · bezeza.github.io/svitlo"
  };
}
function changeAffectsSoon(prev, next, date, kp){
  if(!prev || !next) return false;
  var dayDelta = (Date.parse(date+"T12:00:00Z") - Date.parse(kp.date+"T12:00:00Z")) / 86400000;
  var nowAbs = kp.h*2 + (kp.m>=30 ? 1 : 0);
  for(var i=0;i<48;i++){
    if(prev[i]===next[i]) continue;
    var abs = dayDelta*48 + i;
    if(abs >= nowAbs && abs < nowAbs + 6) return true;
  }
  return false;
}
async function publishPhoto(token, chat, opts, caption, silent){
  var png = renderSchedulePng(opts);
  if(process.env.SVITLO_OUT){
    var name = (opts.dateLabel||"card").replace(/[^\dA-Za-z.\u0400-\u04FF]+/g, "_")+".png";
    fs.writeFileSync(path.join(process.env.SVITLO_OUT, name), png);
  }
  if(!token) return null;
  return sendPhoto(token, chat, png, caption, silent);
}
async function applyEdit(token, chat, photo, opts, caption, silentFallback){
  var png = renderSchedulePng(opts);
  var edited = await editPhoto(token, chat, photo.message_id, png, caption);
  if(edited.ok) return photo.message_id;
  console.log("editMessageMedia не вдалось, надсилаю нове фото тихо: "+(edited.description||""));
  return sendPhoto(token, chat, png, caption, true);
}
async function renderOnly(){
  var out = process.env.SVITLO_OUT || process.cwd();
  var json = await freshest();
  var kp = kyivParts(new Date());
  var q = (parseQueues(process.env.SVITLO_QUEUE)[0]) || "6.2";
  var days = daysForQueue(json, q);
  var today = days[kp.date];
  var tomDate = shiftDate(kp.date, 1);
  var tom = days[tomDate];
  if(today){
    fs.writeFileSync(path.join(out, "schedule-today.png"), renderSchedulePng(cardOpts(q, kp.date, today, kp)));
  }
  if(tom){
    fs.writeFileSync(path.join(out, "schedule-tomorrow.png"), renderSchedulePng(cardOpts(q, tomDate, tom, kp)));
  }
  console.log("картки записано в "+out);
}
async function main(){
  if(process.env.SVITLO_RENDER_ONLY === "1"){
    await renderOnly();
    return;
  }
  if(process.env.DISABLE_ACTIONS_CRON === "true" || process.env.DISABLE_ACTIONS_CRON === "1"){
    console.log("Actions cron вимкнено (DISABLE_ACTIONS_CRON). Планувальник — Cloudflare Worker.");
    return;
  }
  var token = process.env.TELEGRAM_BOT_TOKEN || "";
  var chat = process.env.TELEGRAM_CHAT_ID || "";
  var test = process.env.SVITLO_TEST === "true" || process.env.SVITLO_TEST === "1";
  if(!token || !chat){
    console.error("Потрібні секрети TELEGRAM_BOT_TOKEN і TELEGRAM_CHAT_ID");
    process.exit(1);
  }
  if(test){
    var sampleQueues = parseQueues(process.env.SVITLO_QUEUE);
    if(!sampleQueues.length) sampleQueues = ["6.2"];
    var sampleJson = await freshest();
    var sampleNow = kyivParts(new Date());
    for(var si=0; si<sampleQueues.length; si++){
      var sq = sampleQueues[si];
      var sdays = daysForQueue(sampleJson, sq);
      var stoday = sdays[sampleNow.date];
      var stomDate = shiftDate(sampleNow.date, 1);
      var stom = sdays[stomDate];
      if(stoday){
        await publishPhoto(token, chat, cardOpts(sq, sampleNow.date, stoday, sampleNow), withSite("⚡️ <b>Тест · Черга "+html(sq)+"</b>"), false);
      }
      if(stom){
        await publishPhoto(token, chat, cardOpts(sq, stomDate, stom, sampleNow), withSite("⚡️ <b>Тест, завтра · Черга "+html(sq)+"</b>"), false);
      }
      if(!stoday && !stom){
        await sendTelegram(token, chat, "Тест: для черги "+sq+" зараз немає графіка.", false);
      }
    }
    console.log("тестові картки надіслано");
    return;
  }
  var queues = parseQueues(process.env.SVITLO_QUEUE);
  if(!queues.length){
    console.error("Змінна SVITLO_QUEUE порожня або без відомих черг (наприклад 6.2 або 3.2,6.2)");
    process.exit(1);
  }
  var lead = leadMinutes(process.env.LEAD_MINUTES);
  var dailyAt = dailyAtMinutes(process.env.SEND_DAILY_AT);
  var json = await freshest();
  var now = new Date();
  var kp = kyivParts(now);
  var log = loadLog();
  log.photos = log.photos || {};
  log.pending = log.pending || {};
  var sentN = 0;
  var generated = "Згенеровано "+shortDate(kp.date)+", "+pad(kp.h)+":"+pad(kp.m)+" · bezeza.github.io/svitlo";
  for(var qi=0; qi<queues.length; qi++){
    var q = queues[qi];
    var days = daysForQueue(json, q);
    var today = days[kp.date] || null;
    var tom = days[shiftDate(kp.date, 1)] || null;
    var hash = JSON.stringify(today||[])+"|"+JSON.stringify(tom||[]);
    log.sched[q] = { hash:hash, today:today, tom:tom, date:kp.date };
    var tomDate = shiftDate(kp.date, 1);
    if(today) sentN += await syncImage({
      token:token, chat:chat, log:log, q:q, kind:"today", date:kp.date, slots:today,
      kp:kp, dailyAt:dailyAt, generated:generated
    });
    if(tom) sentN += await syncImage({
      token:token, chat:chat, log:log, q:q, kind:"tom", date:tomDate, slots:tom,
      kp:kp, dailyAt:null, generated:generated
    });
    if(!today) continue;
    var evs = eventsFor(today, tom, kp.date);
    for(var i=0;i<evs.length;i++){
      var ev = evs[i];
      var ms = eventMs(ev.date, ev.slot, kp);
      var id = ev.kind+"|"+q+"|"+ev.date+"|"+hhmm(ev.slot);
      if(log.sent[id]) continue;
      var hit = ev.kind==="out" ? inWarnWindow(now.getTime(), ms, lead) : inBackWindow(now.getTime(), ms);
      if(!hit) continue;
      var quiet = inQuiet(kp, process.env.QUIET_HOURS || "23-07");
      var urgentOk = process.env.QUIET_URGENT !== "0";
      var soon = ev.kind==="out" && (ms - now.getTime()) <= 30*60*1000;
      var silent = quiet && !(soon && urgentOk);
      var mins = Math.max(1, Math.round((ms - now.getTime())/60000));
      var seq = (today||[]).concat(tom||[]);
      await sendTelegram(token, chat, reminderText(ev, seq, mins), silent);
      log.sent[id] = Date.now();
      sentN++;
    }
    sentN += await maybeSummaries({ token:token, chat:chat, log:log, q:q, today:today, kp:kp, generated:generated });
  }
  saveLog(log);
  console.log("надіслано "+sentN+", черги "+queues.join(","));
}
function weekdayKyiv(d){
  return new Intl.DateTimeFormat("en-US", { timeZone:"Europe/Kyiv", weekday:"short" }).format(d);
}
async function maybeSummaries(ctx){
  var at = dailyAtMinutes(process.env.SUMMARY_AT || "23:30");
  var sent = 0;
  if(ctx.today && inClockWindow(ctx.kp, at, 40)){
    var id = "sum|"+ctx.q+"|"+ctx.kp.date;
    if(!ctx.log.sent[id]){
      var h = hoursOf(ctx.today);
      ctx.log.history = ctx.log.history || {};
      ctx.log.history[ctx.q] = ctx.log.history[ctx.q] || {};
      ctx.log.history[ctx.q][ctx.kp.date] = h;
      await sendTelegram(ctx.token, ctx.chat, summaryText(ctx.q, h), inQuiet(ctx.kp, process.env.QUIET_HOURS || "23-07"));
      ctx.log.sent[id] = Date.now();
      sent++;
    }
  }
  if(weekdayKyiv(new Date()) === "Sun" && inClockWindow(ctx.kp, dailyAtMinutes(process.env.WEEKLY_AT || "18:30"), 40)){
    var wid = "week|"+ctx.q+"|"+ctx.kp.date;
    if(!ctx.log.sent[wid]){
      var hist = (ctx.log.history && ctx.log.history[ctx.q]) || {};
      var names = ["нд","пн","вт","ср","чт","пт","сб"];
      var days = [];
      for(var i=6;i>=0;i--){
        var iso = shiftDate(ctx.kp.date, -i);
        var rec = hist[iso];
        var dt = new Date(iso+"T12:00:00Z");
        var wd = new Intl.DateTimeFormat("en-US", { timeZone:"UTC", weekday:"short" }).format(dt);
        var map = { Sun:"нд", Mon:"пн", Tue:"вт", Wed:"ср", Thu:"чт", Fri:"пт", Sat:"сб" };
        days.push({ name: map[wd] || wd, hours: rec ? rec.off : 0, label: rec ? String(rec.off).replace(".", ",") : "·" });
      }
      var png = renderWeekPng({
        queueLabel: "Черга "+ctx.q,
        days: days,
        footer: ctx.generated
      });
      var cap = withSite("📊 <b>Підсумок тижня · Черга "+html(ctx.q)+"</b>\n🔴 години без світла");
      await sendPhoto(ctx.token, ctx.chat, png, cap, inQuiet(ctx.kp, process.env.QUIET_HOURS || "23-07"));
      ctx.log.sent[wid] = Date.now();
      sent++;
    }
  }
  return sent;
}
function durHours(n){
  if(n == null) return "немає даних";
  var h = Math.floor(n), m = Math.round((n-h)*60);
  if(h && m) return h+" год "+m+" хв";
  if(h) return h+" год";
  return m+" хв";
}
async function syncImage(ctx){
  var key = ctx.q+"|"+ctx.date+"|"+ctx.kind;
  var hash = JSON.stringify(ctx.slots);
  var photo = ctx.log.photos[key];
  var opts = cardOpts(ctx.q, ctx.date, ctx.slots, ctx.kp, ctx.generated);
  if(!photo){
    var nowMin = ctx.kp.h*60 + ctx.kp.m;
    if(ctx.kind==="today" && ctx.dailyAt!=null && nowMin < ctx.dailyAt) return 0;
    var cap = withSite(ctx.kind==="tom"
      ? "⚡️ <b>Графік на завтра · Черга "+html(ctx.q)+"</b>"
      : "⚡️ <b>Графік на сьогодні · Черга "+html(ctx.q)+"</b>");
    var id = await publishPhoto(ctx.token, ctx.chat, opts, cap, false);
    ctx.log.photos[key] = { message_id:id, hash:hash, slots:ctx.slots };
    ctx.log.sent["img|"+key] = Date.now();
    return 1;
  }
  if(photo.hash === hash){
    delete ctx.log.pending[key];
    return 0;
  }
  var pend = ctx.log.pending[key];
  if(!pend || Date.now() - pend.since < DEBOUNCE_MS){
    ctx.log.pending[key] = { since: pend ? pend.since : Date.now() };
    return 0;
  }
  var notes = diffSlots(photo.slots, ctx.slots);
  var caption = withSite(changeText(ctx.q, notes, ctx.slots, ctx.kp));
  var mid = await applyEdit(ctx.token, ctx.chat, photo, opts, caption);
  ctx.log.photos[key] = { message_id:mid, hash:hash, slots:ctx.slots.slice() };
  delete ctx.log.pending[key];
  ctx.log.sent["img-chg|"+key+"|"+hash.slice(0,24)] = Date.now();
  if(changeAffectsSoon(photo.slots, ctx.slots, ctx.date, ctx.kp)){
    await sendTelegram(ctx.token, ctx.chat, changeText(ctx.q, notes, ctx.slots, ctx.kp), true);
  }
  return 1;
}
module.exports = {
  inWarnWindow: inWarnWindow, inBackWindow: inBackWindow, parseQueues: parseQueues,
  leadMinutes: leadMinutes, eventsFor: eventsFor, slotsOf: slotsOf,   hhmm: hhmm, diffSlots: diffSlots, changeText: changeText, reminderText: reminderText, summaryText: summaryText
};
if(require.main === module){
  main().catch(function(e){ console.error(e.message || e); process.exit(1); });
}
