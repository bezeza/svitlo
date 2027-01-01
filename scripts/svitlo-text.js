"use strict";
/**
 * Спільні тексти бота і розбір графіка. Без файлів і без Telegram.
 * Стани: 🔴 немає, 🟢 є, 🟡 перемикання (світла може не бути), ⚪️ немає даних.
 * Події: ⚡️ зміна, 🔌 нагадування, ✅ світло назад, ❗️ важливо, 🆕 завтра опубліковано.
 * Час: ⏰ нагадування, ⏳ скільки лишилось, ⏭ далі.
 * 📅 сьогодні/завтра, 📊 підсумок дня, 📈 тиждень, 🌙 тихі години.
 * Мітки: 🏠 дім, 🏢 робота, 📍 черга.
 */
var DATA_URLS = [
  "https://raw.githubusercontent.com/bezeza/svitlo/main/data/poe.json",
  "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
  "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json",
  "https://cdn.jsdelivr.net/gh/yaroslav2901/OE_OUTAGE_DATA@main/data/Poltavaoblenergo.json",
  "https://rawcdn.githack.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
  "https://cdn.jsdelivr.net/gh/findme88/poltava-outage-data@main/data/Poltavaoblenergo.json"
];
var EMERGENCY_URL = "https://raw.githubusercontent.com/bezeza/svitlo/main/data/emergency.json";
var QUEUES = ["1.1","1.2","2.1","2.2","3.1","3.2","4.1","4.2","5.1","5.2","6.1","6.2"];
var CODES = {
  yes:["on","on"], no:["off","off"], first:["off","on"], second:["on","off"],
  mfirst:["maybe","on"], msecond:["off","maybe"], mfirst_no:["maybe","off"],
  yes_msecond:["on","maybe"], maybe:["maybe","maybe"]
};
var DEBOUNCE_MS = 10 * 60 * 1000;
var COMMANDS = {
  start:"start", zaraz:"now", "зараз":"now",
  sohodni:"today", "сьогодні":"today",
  zavtra:"tom", "завтра":"tom",
  cherha:"queue", "черга":"queue",
  tykho:"quiet", "тихо":"quiet",
  pidsumok:"summary", "підсумок":"summary", tyzhden:"summary", "тиждень":"summary",
  nalashtuvannia:"settings", "налаштування":"settings",
  misce:"place", "місце":"place",
  zavchasno:"lead", "завчасно":"lead",
  vyhlyad:"style", "вигляд":"style", style:"style",
  tema:"theme", "тема":"theme",
  stop:"stop", "стоп":"stop",
  users:"users", "користувачі":"users",
  vidkliuchyty:"revoke", revoke:"revoke", "відключити":"revoke",
  vidnovyty:"unrevoke", unrevoke:"unrevoke", "відновити":"unrevoke",
  broadcast:"broadcast", "розсилка":"broadcast",
  eksport:"export", export:"export", "експорт":"export",
  import:"import", "імпорт":"import",
  debug:"debug",
  kanal:"channel", "канал":"channel"
};

/** Меню команд Telegram (setMyCommands). Кожна назва має бути в COMMANDS. */
var MENU = [
  ["start", "Почати, підписатися"],
  ["zaraz", "Що зі світлом зараз"],
  ["sohodni", "Графік на сьогодні"],
  ["zavtra", "Графік на завтра"],
  ["tyzhden", "Підсумок тижня"],
  ["cherha", "Обрати чергу"],
  ["nalashtuvannia", "Налаштування"],
  ["vyhlyad", "Вигляд графіка"],
  ["tema", "Темна чи світла картка"],
  ["zavchasno", "Нагадувати заздалегідь"],
  ["tykho", "Тихі години"],
  ["misce", "Дім чи робота"],
  ["stop", "Вимкнути нагадування"]
];
function menuCommands(){
  return MENU.map(function(c){ return { command:c[0], description:c[1] }; });
}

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
  if(slot>=48) return "24:00";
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
  return String(raw||"").split(/[,\s]+/).map(function(s){ return s.trim(); }).filter(function(q){
    return QUEUES.indexOf(q) >= 0;
  });
}
function oneQueue(raw){
  var parts = parseQueues(raw);
  return parts.length === 1 ? parts[0] : null;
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
function shortDate(iso){ var p = String(iso||"").split("-"); return (p[2]||"")+"."+(p[1]||""); }
function inWarnWindow(nowMs, eventMs, leadMin){
  var start = eventMs - (leadMin + 5) * 60000;
  return nowMs >= start && nowMs < eventMs;
}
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
function eventMs(date, slot, kyivNow, baseMs){
  var dayDelta = (Date.parse(date+"T12:00:00Z") - Date.parse(kyivNow.date+"T12:00:00Z")) / 86400000;
  var nowSec = kyivNow.h*3600 + kyivNow.m*60 + kyivNow.s;
  var targetSec = slot*1800;
  var origin = baseMs == null ? Date.now() : baseMs;
  return origin + (dayDelta*86400 + (targetSec - nowSec)) * 1000;
}
function stamp(j){
  var t = j && j.lastUpdated ? Date.parse(j.lastUpdated) : 0;
  return isNaN(t) ? 0 : t;
}
function ndays(j){ return Object.keys((j && j.fact && j.fact.data) || {}).length; }
function pickFreshest(list){
  var ok = (list||[]).filter(function(j){ return j && j.fact && j.fact.data; });
  if(!ok.length) return null;
  ok.sort(function(a,b){ return (stamp(b)-stamp(a)) || (ndays(b)-ndays(a)); });
  return ok[0];
}
/** Рядок про аварійні відключення (1 — ГАВ, 2 — СГАВ), оголошені на сьогодні, або "". */
function emergencyLine(list, kp){
  var day = kp.date.split("-").reverse().join("-"), now = kp.h*60 + kp.m, from = null, names = [];
  (Array.isArray(list) ? list : []).forEach(function(x){
    var name = x && ({ 1:"ГАВ", 2:"СГАВ" })[x.unloadingtypeid];
    if(!name || x.unloaddata !== day || now >= x.endhour*60 + x.endminute) return;
    var begin = x.beginhour*60 + x.beginminute;
    if(from === null || begin < from) from = begin;
    if(names.indexOf(name) < 0) names.push(name);
  });
  if(from === null) return "";
  return "⚠️ Аварійні відключення ("+names.sort().join(", ")+") з "+pad(Math.floor(from/60))+":"+pad(from%60)+" — графік може не діяти";
}
async function loadEmergency(){
  try {
    var r = await fetch(EMERGENCY_URL + "?t=" + Date.now(), { cache:"no-store" });
    return r.ok ? await r.json() : [];
  } catch(e){ return []; }
}
async function loadSchedule(){
  var emergency = loadEmergency();
  var list = await Promise.all(DATA_URLS.map(function(u){
    return fetch(u + "?t=" + Date.now(), { cache:"no-store" }).then(function(r){
      if(!r.ok) throw new Error("HTTP "+r.status);
      return r.json();
    }).then(function(j){
      if(j) j._source = u.split("/")[3] || u;
      return j;
    }).catch(function(){ return null; });
  }));
  var best = pickFreshest(list);
  if(!best) throw new Error("Жодне джерело графіка не відповіло");
  best.emergency = await emergency;
  return best;
}
function html(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function siteLine(){ return "<a href=\"https://bezeza.github.io/svitlo\">bezeza.github.io/svitlo</a>"; }
function withSite(text){ return text+"\n"+siteLine(); }
function queueMark(q, place){
  var p = place==="home" ? "🏠 " : place==="work" ? "🏢 " : "";
  return p+"📍 Черга "+html(q);
}
function durMin(mins){
  mins = Math.max(0, Math.round(mins));
  var h = Math.floor(mins/60), m = mins%60;
  if(h && m) return h+" год "+m+" хв";
  if(h) return h+" год";
  return m+" хв";
}
/** Відлік: понад годину — годинами, а в дужках усі хвилини. */
function leftText(mins){
  return mins < 60 ? durMin(mins) : durMin(mins)+" ("+mins+" хв)";
}
function durHours(n){
  if(n == null) return "немає даних";
  return durMin(n*60);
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
function merge(slots){
  var res = [], i = 0;
  while(i<slots.length){
    var st = slots[i], j = i+1;
    while(j<slots.length && slots[j]===st) j++;
    res.push({ a:i, b:j, st:st });
    i = j;
  }
  return res;
}
function stateEmoji(st){
  return st==="off"?"🔴":st==="maybe"?"🟡":st==="on"?"🟢":"⚪️";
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
    else if(ns==="maybe" && os!=="maybe") notes.push("Додано перемикання "+range);
    else if(os==="maybe") notes.push("Скасовано перемикання "+range);
    else if(os==="off" && ns==="on") notes.push("Скасовано відключення "+range);
    else notes.push("Зміна "+range);
  }
  return notes;
}
function noteLine(n){
  var em = "⚪️";
  if(n.indexOf("Додано відключення") >= 0) em = "🔴";
  else if(n.indexOf("Додано перемикання") >= 0) em = "🟡";
  else if(n.indexOf("Скасовано") >= 0) em = "🟢";
  var text = n
    .replace(/^Завтра: Додано відключення /, "Завтра без світла ")
    .replace(/^Завтра: Додано перемикання /, "Завтра перемикання ")
    .replace(/^Завтра: Скасовано перемикання /, "Завтра скасовано перемикання ")
    .replace(/^Завтра: Скасовано відключення /, "Завтра скасовано ")
    .replace(/^Додано відключення /, "Без світла ")
    .replace(/^Додано перемикання /, "Перемикання ")
    .replace(/^Скасовано відключення /, "Скасовано ");
  return em+" "+html(text);
}
function changeText(q, notes, slots, kp, place, forDate){
  var lines = ["⚡️ <b>Зміни у графіку · "+queueMark(q, place)+"</b>"];
  (notes||[]).forEach(function(n){ lines.push(noteLine(n)); });
  var sameDay = !forDate || !kp || forDate === kp.date;
  if(slots && kp && sameDay){
    var slot = kp.h*2 + (kp.m>=30?1:0);
    var sec = kp.h*3600 + kp.m*60 + kp.s;
    var nextBad = null;
    for(var i=slot+1;i<slots.length;i++){
      if(slots[i]==="off" || slots[i]==="maybe"){ nextBad = i; break; }
    }
    if(nextBad != null){
      var j = nextBad;
      while(j<slots.length && slots[j]!=="on") j++;
      if(j<slots.length){
        var k = j;
        while(k<slots.length && slots[k]==="on") k++;
        lines.push("🟢 Далі світло до "+html(hhmm(k)));
      }
      var left = Math.max(1, Math.round((nextBad*1800 - sec)/60));
      lines.push("⏳ "+(slots[nextBad]==="maybe"?"Перемикання":"Вимкнуть")+" через "+leftText(left));
    }
  }
  lines.push("❗️ Під час перемикання черг (до 30 хв) світла може не бути");
  return lines.join("\n");
}
function reminderText(ev, seq, mins, q, place){
  var t = hhmm(ev.slot);
  var mark = q ? queueMark(q, place) : "";
  if(ev.kind === "back"){
    var nextOut = null;
    for(var i=ev.idx+1;i<seq.length;i++){
      if(seq[i]==="off" || seq[i]==="maybe"){ nextOut = i; break; }
    }
    var back = ["✅ <b>Світло мало з’явитися</b> (за графіком "+html(t)+")"];
    if(mark) back.push(mark);
    if(nextOut != null) back.push("⏭ Наступне відключення о "+html(hhmm(nextOut%48)));
    return back.join("\n");
  }
  var head = "🔌 <b>"+(ev.st==="maybe"?"Перемикання о ":"Вимкнення о ")+html(t)+"</b> · ⏰ через "+mins+" хв"+(ev.st==="maybe"?"\nСвітла може не бути":"");
  var lines = [head];
  if(mark) lines.push(mark);
  for(var j=ev.idx+1;j<seq.length;j++){
    if(seq[j]==="on"){ lines.push("🟢 Світло дадуть о "+html(hhmm(j%48))); break; }
  }
  return lines.join("\n");
}
function summaryText(q, h, place){
  var lines = ["📊 <b>Підсумок дня · "+queueMark(q, place)+"</b>"];
  if(!h) lines.push("⚪️ Немає даних");
  else {
    lines.push("🔴 "+html(durHours(h.off)));
    lines.push("🟡 "+html(durHours(h.maybe)));
  }
  return lines.join("\n");
}
function dayText(kind, date, q, slots, place){
  var lines = [
    (kind==="tom"
      ? "🆕 <b>Завтра, "+html(shortDate(date))+"</b>"
      : "📅 <b>Сьогодні, "+html(shortDate(date))+"</b>"),
    queueMark(q, place)
  ];
  if(!slots){
    lines.push("⚪️ Немає даних");
    return lines.join("\n");
  }
  merge(slots).forEach(function(r){
    var w = r.st==="off"?"Без світла":r.st==="maybe"?"Перемикання":r.st==="on"?"Світло":"Немає даних";
    lines.push(stateEmoji(r.st)+" "+w+" "+hhmm(r.a)+"–"+hhmm(r.b));
  });
  var h = hoursOf(slots);
  lines.push("🔴 "+durHours(h.off)+" · 🟡 "+durHours(h.maybe));
  return lines.join("\n");
}
function scheduleMessage(kind, date, q, slots, place, notes, kp){
  var body = dayText(kind, date, q, slots, place);
  if(!notes) return body;
  return changeText(q, notes, slots, kp, place, date)+"\n\n"+body;
}
function nowText(q, today, tom, kp, place){
  var lines = ["📅 <b>"+html(shortDate(kp.date))+"</b>", queueMark(q, place)];
  if(!today){
    lines.push("⚪️ Немає даних на сьогодні");
    return lines.join("\n");
  }
  var slot = kp.h*2 + (kp.m>=30?1:0);
  var cur = today[slot];
  var seq = today.concat(tom||[]);
  var nxt = null;
  for(var i=slot+1;i<seq.length;i++){
    if(seq[i]!=="none" && seq[i]!==cur){ nxt = i; break; }
  }
  if(cur==="none") lines.push("⚪️ <b>Немає даних</b>");
  else if(cur==="on" && nxt) lines.push("🟢 <b>Світло є до "+html(hhmm(nxt%48))+"</b>");
  else if(cur==="on") lines.push("🟢 <b>Світло є</b>");
  else if(cur==="off" && nxt) lines.push("🔴 <b>Без світла до "+html(hhmm(nxt%48))+"</b>");
  else if(cur==="off") lines.push("🔴 <b>Без світла</b>");
  else if(nxt) lines.push("🟡 <b>Перемикання до "+html(hhmm(nxt%48))+"</b>, світла може не бути");
  else lines.push("🟡 <b>Перемикання</b>, світла може не бути");
  if(nxt){
    var left = Math.max(0, Math.round((nxt*1800 - (kp.h*3600+kp.m*60+kp.s))/60));
    lines.push("⏳ Ще "+leftText(left));
    var nst = seq[nxt];
    if(cur==="on") lines.push(nst==="maybe"?"⏭ Далі перемикання, світла може не бути":"⏭ Далі без світла");
    else if(nst==="on") lines.push("⏭ Далі світло");
  }
  return lines.join("\n");
}
function allQueuesText(json, kp){
  var slot = kp.h*2 + (kp.m>=30?1:0);
  var lines = ["📍 <b>Усі черги</b> · "+pad(kp.h)+":"+pad(kp.m)];
  QUEUES.forEach(function(q){
    var slots = daysForQueue(json, q)[kp.date];
    var st = slots ? slots[slot] : "none";
    lines.push(stateEmoji(st)+" "+q);
  });
  return lines.join("\n");
}
function quietLabel(spec){
  if(!spec) return "";
  return String(spec).replace("-", "–");
}
function quietText(spec){
  if(!spec) return "🌙 Тихі години вимкнено. Нагадування зі звуком.";
  return "🌙 Тиха година "+html(quietLabel(spec))+".\nНагадування без звуку. Відключення в найближчі 30 хв — зі звуком.";
}
var QUIET_PRESETS = ["22:00-06:00","22:00-07:00","23:00-07:00","23:00-08:00","00:00-07:00",""];
function quietKeyboard(current){
  var btns = QUIET_PRESETS.map(function(spec){
    var label = spec ? spec.replace(/:00/g,"").replace("-","–") : "🔔 Вимкнути";
    return { text:(spec === current ? "✅ " : "") + label, callback_data:"quiet:" + (spec ? spec.replace(/:/g,"") : "off") };
  });
  return { inline_keyboard: [btns.slice(0, 3), btns.slice(3)] };
}
function quietFromCallback(raw){
  if(raw === "off") return "";
  var m = String(raw).match(/^(\d{2})(\d{2})-(\d{2})(\d{2})$/);
  if(!m) return null;
  return parseQuietSpec(m[1]+":"+m[2]+"-"+m[3]+":"+m[4]);
}
function quietOf(row){
  return row && row.quiet != null ? row.quiet : "23:00-07:00";
}
function quietPickText(current, saved){
  if(saved) return "✅ "+quietText(current).replace(/^🌙 /, "<b>Тихі години</b>: ").replace(/\n/, "\n")+"\nЗмінити можна кнопками нижче.";
  return "🌙 <b>Оберіть тихі години</b>\nУ цей час нагадування без звуку.\nПоточні: "+(current ? html(quietLabel(current)) : "вимкнено");
}
var LEAD_PRESETS = [15, 30, 60];
function leadKeyboard(current){
  return { inline_keyboard: [LEAD_PRESETS.map(function(n){
    return { text:(n === current ? "✅ " : "") + n + " хв", callback_data:"lead:" + n };
  })] };
}
function leadOf(row, fallback){
  var n = row && row.lead ? parseInt(row.lead, 10) : 0;
  return n >= 5 && n <= 180 ? n : (fallback || 30);
}
function leadPickText(current, saved){
  if(saved) return "✅ <b>Попереджаю за "+current+" хв</b> до відключення.\nЗмінити можна кнопками нижче.";
  return "⏰ <b>За скільки попереджати?</b>\nЗараз: за "+current+" хв до відключення.";
}
function placeText(place, q){
  if(place==="home") return "🏠 Дім · "+queueMark(q);
  if(place==="work") return "🏢 Робота · "+queueMark(q);
  return queueMark(q);
}
function startText(s){
  return [
    "⚡️ <b>Світло · Полтавська область</b>",
    placeText(s.place, s.queue),
    quietText(s.quiet),
    "",
    "/zaraz — що зараз",
    "/sohodni — графік на сьогодні",
    "/zavtra — графік на завтра",
    "/cherha — обрати чергу кнопками (або /cherha 6.2)",
    "/vyhlyad — вигляд графіка: смужки, коло, спіраль, стовпчики, усі черги",
    "/zavchasno — за скільки хвилин попереджати",
    "/tykho — вибрати тихі години кнопками (або /tykho 23-07)",
    "/pidsumok — підсумок дня й тижня",
    "/misce dim — дім, /misce robota — робота",
    "/stop — вимкнути нагадування"
  ].join("\n");
}
function accessAskText(){
  return "❗️ Запит на доступ надіслано власнику.\nКоли підтвердять, надішліть /start ще раз.";
}
function accessOwnerText(chat){
  var who = chat.name || chat.title || chat.id;
  return "🆕 <b>Запит на доступ</b>\n"+html(who)+"\n"+queueMark(chat.queue, chat.place);
}
function usersText(rows){
  var active = 0, pending = 0, denied = 0, stopped = 0;
  (rows||[]).forEach(function(r){
    if(r.status==="pending") pending++;
    else if(r.status==="denied") denied++;
    else if(r.status==="stopped") stopped++;
    else active++;
  });
  var lines = [
    "📍 <b>Користувачі</b>",
    "🟢 "+active+" підписані · 🟡 "+pending+" чекають · 🔴 "+denied+" відхилені · ⚪️ "+stopped+" зупинили"
  ];
  (rows||[]).slice(0, 40).forEach(function(r){
    var em = r.status==="pending"?"🟡":r.status==="denied"?"🔴":r.status==="stopped"?"⚪️":"🟢";
    lines.push(em+" "+html(r.id)+" · "+queueMark(r.queue, r.place));
  });
  if((rows||[]).length > 40) lines.push("… ще "+((rows||[]).length-40));
  return lines.join("\n");
}
function broadcastText(body){
  return "⚡️ <b>Повідомлення</b>\n"+html(body);
}
function shortHash(s){
  var h = 0;
  s = String(s||"");
  for(var i=0;i<s.length;i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
function kyivStamp(ms){
  if(!ms) return "ще не було";
  var p = kyivParts(new Date(ms));
  return shortDate(p.date)+" "+pad(p.h)+":"+pad(p.m);
}
function debugText(info){
  var lines = [
    "❗️ <b>Перевірка бота</b>",
    "Остання перевірка: "+kyivStamp(info.at),
    "Джерело: "+html(info.source||"—"),
    "Дані оновлено: "+html(info.lastUpdated||"—"),
    "Черга: "+html(info.queue||"—")+" · "+(info.subscribed ? "підписаний" : "не підписаний"),
    "Хеш графіка: "+html(info.hash||"—"),
    "Останнє сповіщення: "+html(info.notified||"—")
  ];
  if(info.pendingSince) lines.push("Зміну побачено о "+kyivStamp(info.pendingSince)+", сповіщення після "+kyivStamp(info.pendingSince + DEBOUNCE_MS));
  if(info.usage){
    var u = info.usage;
    lines.push("KV за "+html(u.day)+" (UTC, лише перевірки за розкладом): записів "+u.w+" з 1000, читань "+u.r+" зі 100000"+(u.w >= 800 ? " ⚠️ близько до ліміту" : ""));
    var parts = Object.keys(u.p || {}).filter(function(k){ return u.p[k] > 0; }).sort(function(a, b){ return u.p[b] - u.p[a]; }).slice(0, 8);
    if(parts.length) lines.push("Записи за типами: "+parts.map(function(k){ return html(k)+" "+u.p[k]; }).join(", "));
  }
  if(info.error) lines.push("Помилка: "+html(info.error));
  return lines.join("\n");
}
function captionToday(q, place){ return "📅 <b>Графік на сьогодні · "+queueMark(q, place)+"</b>"; }
function captionTomorrow(q, place){ return "🆕 <b>Графік на завтра · "+queueMark(q, place)+"</b>"; }
function captionWeek(q, place){ return "📈 <b>Підсумок тижня · "+queueMark(q, place)+"</b>\n🔴 години без світла"; }
function captionTest(q, place, tom){
  return (tom?"🆕":"📅")+" <b>Тест"+(tom?", завтра":"")+" · "+queueMark(q, place)+"</b>";
}
function queueKeyboard(current){
  var rows = [];
  for(var i = 0; i < QUEUES.length; i += 4){
    rows.push(QUEUES.slice(i, i + 4).map(function(q){
      return { text:(q === current ? "✅ " : "") + q, callback_data:"queue:" + q };
    }));
  }
  return { inline_keyboard: rows };
}
function queuePickText(current, saved){
  if(saved) return "✅ <b>Черга "+html(current)+" збережена</b>\nЗмінити можна кнопками нижче.";
  return "📍 <b>Оберіть свою чергу</b>\nПоточна: "+html(current)+"\nНатисніть кнопку нижче.";
}
var STYLES = [
  { id:"strip", label:"▬ Смужки" },
  { id:"ring", label:"◔ Коло" },
  { id:"spiral", label:"🌀 Спіраль" },
  { id:"bars", label:"▮ Стовпчики" },
  { id:"matrix", label:"▦ Усі черги" }
];
var STYLE_ALIASES = {
  strip:"strip", "смужки":"strip", "смужка":"strip",
  ring:"ring", "кружок":"ring", "коло":"ring", "кільце":"ring",
  spiral:"spiral", "спіраль":"spiral", "спіралька":"spiral",
  bars:"bars", "стовпчики":"bars", "стовпці":"bars",
  matrix:"matrix", "таблиця":"matrix", "усі":"matrix", "всі":"matrix", "черги":"matrix"
};
function oneStyle(raw){
  var k = String(raw == null ? "" : raw).trim().toLowerCase();
  return STYLE_ALIASES[k] || null;
}
function styleKeyboard(current, theme){
  var btns = STYLES.map(function(st){
    return { text:(st.id === current ? "✅ " : "") + st.label, callback_data:"style:" + st.id };
  });
  var rows = [];
  for(var i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  rows.push([
    { text:(theme === "light" ? "" : "✅ ") + "🌙 Темна", callback_data:"theme:dark" },
    { text:(theme === "light" ? "✅ " : "") + "☀️ Світла", callback_data:"theme:light" }
  ]);
  return { inline_keyboard: rows };
}
function styleLabel(id){
  for(var i = 0; i < STYLES.length; i++) if(STYLES[i].id === id) return STYLES[i].label;
  return STYLES[0].label;
}
function stylePickText(current, saved, theme){
  var now = html(styleLabel(current)) + " · " + (theme === "light" ? "світла" : "темна");
  if(saved) return "✅ <b>Вигляд: "+now+"</b>\nЗмінити можна кнопками нижче.";
  return "🎨 <b>Вигляд і тема картки</b>\nЗараз: "+now+"\nОберіть кнопками нижче.";
}
function oneTheme(raw){
  var k = String(raw || "").trim().toLowerCase();
  if(["light", "svitla", "світла"].indexOf(k) >= 0) return "light";
  if(["dark", "temna", "темна"].indexOf(k) >= 0) return "dark";
  return null;
}
/** Кнопки внизу чату (лише приват): натиск надсилає текст, який parseCommand розуміє як команду. */
var BUTTONS = {
  "🕐 Зараз":"zaraz", "📅 Сьогодні":"sohodni", "📅 Завтра":"zavtra",
  "📈 Тиждень":"tyzhden", "🎨 Вигляд":"vyhlyad", "⚙️ Налаштування":"nalashtuvannia"
};
function bottomKeyboard(){
  var names = Object.keys(BUTTONS).map(function(t){ return { text:t }; });
  return { keyboard: [names.slice(0, 3), names.slice(3)], resize_keyboard: true, is_persistent: true };
}
/** Підпис поста в каналі. changed — номери черг, у яких графік змінився. */
function channelCaption(kind, iso, changed, bot){
  var when = (kind === "tom" ? "на завтра" : "на сьогодні") + ", " + weekdayName(iso) + " " + shortDate(iso);
  var lines = [changed && changed.length
    ? "⚡️ <b>Графік " + when + " змінився</b>\nЧерги: " + changed.join(", ")
    : "📅 <b>Графік відключень " + when + "</b>"];
  if(bot) lines.push("Своя черга й нагадування: @" + html(bot));
  lines.push("Неофіційний канал. Дані з poe.pl.ua.");
  return lines.join("\n");
}
/** Підпис у Viber: без HTML, посилання повними адресами (кнопок там немає). */
function viberCaption(kind, iso, changed, bot){
  var when = (kind === "tom" ? "на завтра" : "на сьогодні") + ", " + weekdayName(iso) + " " + shortDate(iso);
  var lines = [changed && changed.length
    ? "⚡️ Графік " + when + " змінився\nЧерги: " + changed.join(", ")
    : "📅 Графік відключень " + when];
  lines.push("Сайт: https://bezeza.github.io/svitlo/");
  if(bot) lines.push("Своя черга й нагадування в Telegram: https://t.me/" + bot);
  lines.push("Неофіційний канал. Дані з poe.pl.ua.");
  return lines.join("\n");
}
function bottomText(){ return "👇 Кнопки внизу екрана: графік, вигляд і налаштування в один дотик."; }
function keyboard(){
  return {
    inline_keyboard: [
      [
        { text:"📅 Сьогодні", callback_data:"day:today" },
        { text:"📅 Завтра", callback_data:"day:tom" }
      ],
      [
        { text:"🕐 Зараз", callback_data:"now" },
        { text:"📈 Тиждень", callback_data:"week" }
      ],
      [
        { text:"📍 Усі черги", callback_data:"queues" },
        { text:"⚙️ Налаштування", callback_data:"settings" }
      ],
      [
        { text:"🎨 Вигляд і тема", callback_data:"menu:style" },
        { text:"Відкрити сайт", url:"https://bezeza.github.io/svitlo" }
      ]
    ]
  };
}
function settingsKeyboard(){
  return {
    inline_keyboard: [
      [
        { text:"🔢 Черга", callback_data:"menu:queue" },
        { text:"🎨 Вигляд і тема", callback_data:"menu:style" }
      ],
      [
        { text:"⏰ Заздалегідь", callback_data:"menu:lead" },
        { text:"🌙 Тихі години", callback_data:"menu:quiet" }
      ]
    ]
  };
}
function settingsText(queue, place){
  return "⚙️ <b>Налаштування</b>\nЧерга: "+queueMark(queue, place)+"\nОберіть, що змінити.";
}
function inQuiet(kp, spec){
  if(spec === "") return false;
  var m = String(spec || "23-07").match(/(\d{1,2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?/);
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
function parseQuietSpec(raw){
  var s = String(raw||"").trim().toLowerCase();
  if(!s) return null;
  if(s==="off" || s==="0" || s==="вимк" || s==="ні") return "";
  var m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?$/);
  if(!m) return null;
  var h1=+m[1], m1=+(m[2]||0), h2=+m[3], m2=+(m[4]||0);
  if(h1>23 || h2>23 || m1>59 || m2>59) return null;
  return pad(h1)+":"+pad(m1)+"-"+pad(h2)+":"+pad(m2);
}
function parsePlace(raw){
  var s = String(raw||"").trim().toLowerCase();
  if(s==="dim" || s==="дім" || s==="home") return "home";
  if(s==="robota" || s==="робота" || s==="work") return "work";
  if(s==="off" || s==="ні" || s==="немає" || s==="-") return "";
  return null;
}
function parseCommand(text){
  var raw = String(text||"").trim();
  if(Object.prototype.hasOwnProperty.call(BUTTONS, raw)) raw = "/" + BUTTONS[raw];
  var m = raw.match(/^\/([^\s@]+)(?:@([^\s]+))?(?:\s+([\s\S]*))?$/);
  if(!m) return null;
  var name = m[1].toLowerCase();
  return { cmd: COMMANDS[name] || null, name:name, at:m[2]||"", arg:(m[3]||"").trim() };
}
function mentionedOther(at, bot){
  if(!at || !bot) return false;
  return at.replace(/^@/,"").toLowerCase() !== String(bot).replace(/^@/,"").toLowerCase();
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
function weekdayKyiv(d){
  return new Intl.DateTimeFormat("en-US", { timeZone:"Europe/Kyiv", weekday:"short" }).format(d);
}
function weekdayName(iso){
  var wd = new Intl.DateTimeFormat("en-US", { timeZone:"UTC", weekday:"short" }).format(new Date(iso+"T12:00:00Z"));
  return { Sun:"нд", Mon:"пн", Tue:"вт", Wed:"ср", Thu:"чт", Fri:"пт", Sat:"сб" }[wd] || wd;
}
function weekDays(history, todayHours, kpDate){
  var days = [];
  for(var i=6;i>=0;i--){
    var iso = shiftDate(kpDate, -i);
    var rec = iso===kpDate ? todayHours : (history ? history[iso] : null);
    days.push({
      name: weekdayName(iso),
      hours: rec ? rec.off : 0,
      label: rec ? String(rec.off).replace(".", ",") : "-"
    });
  }
  return days;
}

module.exports = {
  DATA_URLS: DATA_URLS, QUEUES: QUEUES, DEBOUNCE_MS: DEBOUNCE_MS,
  kyivParts: kyivParts, pad: pad, hhmm: hhmm, shiftDate: shiftDate, slotsOf: slotsOf,
  daysForQueue: daysForQueue, parseQueues: parseQueues, oneQueue: oneQueue,
  leadMinutes: leadMinutes, dailyAtMinutes: dailyAtMinutes, shortDate: shortDate,
  inWarnWindow: inWarnWindow, inBackWindow: inBackWindow, eventsFor: eventsFor, eventMs: eventMs,
  pickFreshest: pickFreshest, emergencyLine: emergencyLine, loadSchedule: loadSchedule, html: html, siteLine: siteLine, withSite: withSite,
  queueMark: queueMark, durMin: durMin, durHours: durHours, hoursOf: hoursOf, diffSlots: diffSlots,
  changeText: changeText, reminderText: reminderText, summaryText: summaryText, dayText: dayText,
  scheduleMessage: scheduleMessage, nowText: nowText, allQueuesText: allQueuesText,
  quietText: quietText, placeText: placeText, startText: startText,
  accessAskText: accessAskText, accessOwnerText: accessOwnerText, usersText: usersText, broadcastText: broadcastText,
  shortHash: shortHash, debugText: debugText,
  captionToday: captionToday, captionTomorrow: captionTomorrow, captionWeek: captionWeek, captionTest: captionTest,
  keyboard: keyboard, oneTheme: oneTheme, channelCaption: channelCaption, viberCaption: viberCaption, bottomKeyboard: bottomKeyboard, bottomText: bottomText, BUTTONS: BUTTONS, settingsKeyboard: settingsKeyboard, settingsText: settingsText, menuCommands: menuCommands, MENU: MENU, COMMANDS: COMMANDS, queueKeyboard: queueKeyboard, queuePickText: queuePickText, leadKeyboard: leadKeyboard, leadOf: leadOf, leadPickText: leadPickText, quietKeyboard: quietKeyboard, quietFromCallback: quietFromCallback, quietOf: quietOf, quietPickText: quietPickText, STYLES: STYLES, oneStyle: oneStyle, styleKeyboard: styleKeyboard, stylePickText: stylePickText, inQuiet: inQuiet, inClockWindow: inClockWindow,
  parseQuietSpec: parseQuietSpec, parsePlace: parsePlace, parseCommand: parseCommand, mentionedOther: mentionedOther,
  changeAffectsSoon: changeAffectsSoon, weekdayKyiv: weekdayKyiv, weekDays: weekDays, weekdayName: weekdayName, stateEmoji: stateEmoji
};
