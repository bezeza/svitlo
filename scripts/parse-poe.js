"use strict";
/**
 * Розбір відповіді poe.pl.ua (/customs/newgpv-info.php) у наш формат графіка.
 * Таблиця: 12 рядків черг × 48 клітинок по півгодини, класи gpv-s1 (є світло),
 * gpv-s2 (немає), gpv-s3 (можливо). Дата доби — у заголовку «1 грудня 2026 року».
 */
var QUEUES = ["1.1","1.2","2.1","2.2","3.1","3.2","4.1","4.2","5.1","5.2","6.1","6.2"];
var MONTHS = {
  "січня":1, "лютого":2, "березня":3, "квітня":4, "травня":5, "червня":6,
  "липня":7, "серпня":8, "вересня":9, "жовтня":10, "листопада":11, "грудня":12
};
var CLASS_STATE = { "gpv-s1": "on", "gpv-s2": "off", "gpv-s3": "maybe" };
var PAIR_CODE = {
  "on,on": "yes", "off,off": "no", "off,on": "first", "on,off": "second",
  "maybe,on": "mfirst", "off,maybe": "msecond", "maybe,off": "mfirst_no",
  "on,maybe": "yes_msecond", "maybe,maybe": "maybe"
};

function pad(n){ return (n < 10 ? "0" : "") + n; }

/** Розбирає одну відповідь. Повертає { date, queues:{"1.1":[48 станів]} } або { error }. */
function parsePoeHtml(html){
  html = String(html || "").replace(/&#(\d+);/g, function(_, n){ return String.fromCharCode(+n); });
  var m = html.match(/<b>\s*(\d{1,2})\s+([а-яіїєґ]+)\s+(\d{4})\s+року\s*<\/b>/i);
  if(!m || !MONTHS[m[2].toLowerCase()]) return { error: "не знайдено дату доби" };
  var date = m[3] + "-" + pad(MONTHS[m[2].toLowerCase()]) + "-" + pad(+m[1]);
  var t0 = html.indexOf('<table class="gpv-table"');
  if(t0 < 0) return { error: "немає таблиці графіка" };
  var t1 = html.indexOf("</table>", t0);
  var table = html.slice(t0, t1 < 0 ? html.length : t1);
  var b0 = table.indexOf("<tbody");
  if(b0 < 0) return { error: "немає тіла таблиці" };
  var rows = table.slice(b0).split("<tr").slice(1);
  var queues = {};
  for(var i = 0; i < rows.length; i++){
    var q = rows[i].match(/class="gpv-q"[^>]*>\s*(\d\.\d)\s*</);
    if(!q || QUEUES.indexOf(q[1]) < 0) continue;
    if(queues[q[1]]) continue; // відповідь на сьогодні містить і наступну добу: береться перша таблиця
    var re = /<td class="([^"]*)"/g, cm, states = [];
    while((cm = re.exec(rows[i]))){
      var cls = cm[1].split(/\s+/);
      if(cls.indexOf("gpv-c") < 0) continue;
      var st = null;
      for(var k = 0; k < cls.length; k++) if(CLASS_STATE[cls[k]]){ st = CLASS_STATE[cls[k]]; break; }
      if(!st) return { error: "невідомий стан клітинки в черзі " + q[1] };
      states.push(st);
    }
    if(states.length !== 48) return { error: "черга " + q[1] + ": " + states.length + " клітинок замість 48" };
    queues[q[1]] = states;
  }
  for(var j = 0; j < QUEUES.length; j++){
    if(!queues[QUEUES[j]]) return { error: "немає черги " + QUEUES[j] };
  }
  return { date: date, queues: queues };
}

/** Півгодинні стани → коди по годинах у форматі сторонніх JSON. */
function hourCodes(states){
  var out = {};
  for(var h = 0; h < 24; h++) out[String(h + 1)] = PAIR_CODE[states[h * 2] + "," + states[h * 2 + 1]];
  return out;
}

/** Опівніч за Києвом для дати YYYY-MM-DD, у секундах. */
function kyivMidnightTs(iso){
  var p = iso.split("-").map(Number);
  var fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  for(var off = 2; off <= 3; off++){
    var ms = Date.UTC(p[0], p[1] - 1, p[2], 0, 0) - off * 3600000;
    var o = {};
    fmt.formatToParts(new Date(ms)).forEach(function(x){ o[x.type] = x.value; });
    if(o.year + "-" + o.month + "-" + o.day === iso && o.hour === "00" && o.minute === "00") return Math.floor(ms / 1000);
  }
  throw new Error("не вдалося визначити опівніч для " + iso);
}

function updateLabel(now){
  var f = new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now), o = {};
  f.forEach(function(x){ o[x.type] = x.value; });
  return o.day + "." + o.month + "." + o.year + " " + o.hour + ":" + o.minute;
}

/** days: { "YYYY-MM-DD": {queues} } → JSON у нашому форматі. */
function buildScheduleJson(days, lastUpdatedMs){
  var data = {};
  Object.keys(days).sort().forEach(function(iso){
    var g = {};
    QUEUES.forEach(function(q){ g["GPV" + q] = hourCodes(days[iso][q]); });
    data[String(kyivMidnightTs(iso))] = g;
  });
  var at = new Date(lastUpdatedMs);
  return {
    regionId: "poltava",
    lastUpdated: at.toISOString(),
    fact: { update: updateLabel(at), data: data },
    meta: { source: "phone-relay" }
  };
}

module.exports = {
  QUEUES: QUEUES, parsePoeHtml: parsePoeHtml, hourCodes: hourCodes,
  kyivMidnightTs: kyivMidnightTs, buildScheduleJson: buildScheduleJson
};
