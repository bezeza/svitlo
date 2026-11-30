"use strict";
/**
 * Картка графіка в Telegram і нагадування для одного чату з секретів GitHub.
 * Команди кількох чатів — Cloudflare Worker (worker/).
 * Секрети й змінні лише з оточення.
 */
var fs = require("fs");
var path = require("path");
var { renderSchedulePng, renderWeekPng, totalsLine } = require("./schedule-card");
var T = require("./svitlo-text");
var LOG = process.env.SVITLO_SENT_LOG || path.join(process.cwd(), ".svitlo-sent.json");
var DEBOUNCE_MS = T.DEBOUNCE_MS;

function loadLog(){
  try{ return JSON.parse(fs.readFileSync(LOG, "utf8")); }
  catch(e){ return { sent:{}, sched:{} }; }
}
function saveLog(log){
  var cut = Date.now() - 3*86400000;
  Object.keys(log.sent||{}).forEach(function(k){ if(log.sent[k] < cut) delete log.sent[k]; });
  fs.writeFileSync(LOG, JSON.stringify(log));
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
    reply_markup: JSON.stringify(T.keyboard())
  }, png);
  if(!json.ok) throw new Error("sendPhoto "+(json.description||"fail"));
  return json.result.message_id;
}
async function editPhoto(token, chat, messageId, png, caption){
  var json = await photoForm(token, "editMessageMedia", {
    chat_id: String(chat),
    message_id: String(messageId),
    media: JSON.stringify({ type:"photo", media:"attach://photo", caption: String(caption).slice(0, 1000), parse_mode:"HTML" }),
    reply_markup: JSON.stringify(T.keyboard())
  }, png);
  return json;
}
function cardOpts(q, date, slots, kp){
  var isToday = date === kp.date;
  var nowFrac = null;
  if(isToday) nowFrac = (kp.h*3600 + kp.m*60 + kp.s) / 86400;
  return {
    queueLabel: "Черга "+q,
    dateLabel: (isToday ? "Сьогодні, " : "Завтра, ")+T.shortDate(date),
    totals: totalsLine(slots),
    slots: slots,
    nowFrac: nowFrac,
    footer: "Згенеровано "+T.shortDate(kp.date)+", "+T.pad(kp.h)+":"+T.pad(kp.m)+" · bezeza.github.io/svitlo"
  };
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
async function applyEdit(token, chat, photo, opts, caption){
  var png = renderSchedulePng(opts);
  var edited = await editPhoto(token, chat, photo.message_id, png, caption);
  if(edited.ok) return photo.message_id;
  console.log("editMessageMedia не вдалось, надсилаю нове фото тихо: "+(edited.description||""));
  return sendPhoto(token, chat, png, caption, true);
}
async function renderOnly(){
  var out = process.env.SVITLO_OUT || process.cwd();
  var json = await T.loadSchedule();
  var kp = T.kyivParts(new Date());
  var q = (T.parseQueues(process.env.SVITLO_QUEUE)[0]) || "6.2";
  var days = T.daysForQueue(json, q);
  var today = days[kp.date];
  var tomDate = T.shiftDate(kp.date, 1);
  var tom = days[tomDate];
  if(today) fs.writeFileSync(path.join(out, "schedule-today.png"), renderSchedulePng(cardOpts(q, kp.date, today, kp)));
  if(tom) fs.writeFileSync(path.join(out, "schedule-tomorrow.png"), renderSchedulePng(cardOpts(q, tomDate, tom, kp)));
  console.log("картки записано в "+out);
}
function skipText(){
  return process.env.SKIP_TEXT === "1" || process.env.SKIP_TEXT === "true";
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
    var sampleQueues = T.parseQueues(process.env.SVITLO_QUEUE);
    if(!sampleQueues.length) sampleQueues = ["6.2"];
    var sampleJson = await T.loadSchedule();
    var sampleNow = T.kyivParts(new Date());
    for(var si=0; si<sampleQueues.length; si++){
      var sq = sampleQueues[si];
      var sdays = T.daysForQueue(sampleJson, sq);
      var stoday = sdays[sampleNow.date];
      var stomDate = T.shiftDate(sampleNow.date, 1);
      var stom = sdays[stomDate];
      if(stoday){
        await publishPhoto(token, chat, cardOpts(sq, sampleNow.date, stoday, sampleNow), T.withSite(T.captionTest(sq, "", false)), false);
      }
      if(stom){
        await publishPhoto(token, chat, cardOpts(sq, stomDate, stom, sampleNow), T.withSite(T.captionTest(sq, "", true)), false);
      }
      if(!stoday && !stom){
        await sendTelegram(token, chat, "⚪️ Тест: для черги "+sq+" зараз немає графіка.", false);
      }
    }
    console.log("тестові картки надіслано");
    return;
  }
  var queues = T.parseQueues(process.env.SVITLO_QUEUE);
  if(!queues.length){
    console.error("Змінна SVITLO_QUEUE порожня або без відомих черг (наприклад 6.2 або 3.2,6.2)");
    process.exit(1);
  }
  var lead = T.leadMinutes(process.env.LEAD_MINUTES);
  var dailyAt = T.dailyAtMinutes(process.env.SEND_DAILY_AT);
  var json = await T.loadSchedule();
  var now = new Date();
  var kp = T.kyivParts(now);
  var log = loadLog();
  log.photos = log.photos || {};
  log.pending = log.pending || {};
  log.sched = log.sched || {};
  log.sent = log.sent || {};
  var sentN = 0;
  var generated = "Згенеровано "+T.shortDate(kp.date)+", "+T.pad(kp.h)+":"+T.pad(kp.m)+" · bezeza.github.io/svitlo";
  var texts = !skipText();
  for(var qi=0; qi<queues.length; qi++){
    var q = queues[qi];
    var days = T.daysForQueue(json, q);
    var today = days[kp.date] || null;
    var tomDate = T.shiftDate(kp.date, 1);
    var tom = days[tomDate] || null;
    log.sched[q] = { hash:JSON.stringify(today||[])+"|"+JSON.stringify(tom||[]), today:today, tom:tom, date:kp.date };
    if(today) sentN += await syncImage({
      token:token, chat:chat, log:log, q:q, kind:"today", date:kp.date, slots:today,
      kp:kp, dailyAt:dailyAt, generated:generated
    });
    if(tom) sentN += await syncImage({
      token:token, chat:chat, log:log, q:q, kind:"tom", date:tomDate, slots:tom,
      kp:kp, dailyAt:null, generated:generated
    });
    if(!today || !texts) continue;
    var evs = T.eventsFor(today, tom, kp.date);
    for(var i=0;i<evs.length;i++){
      var ev = evs[i];
      var ms = T.eventMs(ev.date, ev.slot, kp);
      var id = ev.kind+"|"+q+"|"+ev.date+"|"+T.hhmm(ev.slot);
      if(log.sent[id]) continue;
      var hit = ev.kind==="out" ? T.inWarnWindow(now.getTime(), ms, lead) : T.inBackWindow(now.getTime(), ms);
      if(!hit) continue;
      var quiet = T.inQuiet(kp, process.env.QUIET_HOURS || "23-07");
      var urgentOk = process.env.QUIET_URGENT !== "0";
      var soon = ev.kind==="out" && (ms - now.getTime()) <= 30*60*1000;
      var silent = quiet && !(soon && urgentOk);
      var mins = Math.max(1, Math.round((ms - now.getTime())/60000));
      var seq = (today||[]).concat(tom||[]);
      var text = T.reminderText(ev, seq, mins, q);
      if(silent) text += "\n🌙 без звуку";
      await sendTelegram(token, chat, text, silent);
      log.sent[id] = Date.now();
      sentN++;
    }
    sentN += await maybeSummaries({ token:token, chat:chat, log:log, q:q, today:today, kp:kp, generated:generated });
  }
  saveLog(log);
  console.log("надіслано "+sentN+", черги "+queues.join(","));
}
async function maybeSummaries(ctx){
  var at = T.dailyAtMinutes(process.env.SUMMARY_AT || "23:30");
  var sent = 0;
  if(ctx.today && T.inClockWindow(ctx.kp, at, 40)){
    var id = "sum|"+ctx.q+"|"+ctx.kp.date;
    if(!ctx.log.sent[id]){
      var h = T.hoursOf(ctx.today);
      ctx.log.history = ctx.log.history || {};
      ctx.log.history[ctx.q] = ctx.log.history[ctx.q] || {};
      ctx.log.history[ctx.q][ctx.kp.date] = h;
      var quiet = T.inQuiet(ctx.kp, process.env.QUIET_HOURS || "23-07");
      await sendTelegram(ctx.token, ctx.chat, T.summaryText(ctx.q, h), quiet);
      ctx.log.sent[id] = Date.now();
      sent++;
    }
  }
  if(T.weekdayKyiv(new Date()) === "Sun" && T.inClockWindow(ctx.kp, T.dailyAtMinutes(process.env.WEEKLY_AT || "18:30"), 40)){
    var wid = "week|"+ctx.q+"|"+ctx.kp.date;
    if(!ctx.log.sent[wid]){
      var hist = (ctx.log.history && ctx.log.history[ctx.q]) || {};
      var days = T.weekDays(hist, T.hoursOf(ctx.today), ctx.kp.date);
      var png = renderWeekPng({ queueLabel: "Черга "+ctx.q, days: days, footer: ctx.generated });
      var cap = T.withSite(T.captionWeek(ctx.q));
      await sendPhoto(ctx.token, ctx.chat, png, cap, T.inQuiet(ctx.kp, process.env.QUIET_HOURS || "23-07"));
      ctx.log.sent[wid] = Date.now();
      sent++;
    }
  }
  return sent;
}
async function syncImage(ctx){
  var key = ctx.q+"|"+ctx.date+"|"+ctx.kind;
  var hash = JSON.stringify(ctx.slots);
  var photo = ctx.log.photos[key];
  var opts = cardOpts(ctx.q, ctx.date, ctx.slots, ctx.kp);
  if(!photo){
    var nowMin = ctx.kp.h*60 + ctx.kp.m;
    if(ctx.kind==="today" && ctx.dailyAt!=null && nowMin < ctx.dailyAt) return 0;
    var cap = T.withSite(ctx.kind==="tom" ? T.captionTomorrow(ctx.q) : T.captionToday(ctx.q));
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
  var notes = T.diffSlots(photo.slots, ctx.slots);
  var caption = T.withSite(T.changeText(ctx.q, notes, ctx.slots, ctx.kp, "", ctx.date));
  var mid = await applyEdit(ctx.token, ctx.chat, photo, opts, caption);
  ctx.log.photos[key] = { message_id:mid, hash:hash, slots:ctx.slots.slice() };
  delete ctx.log.pending[key];
  ctx.log.sent["img-chg|"+key+"|"+hash.slice(0,24)] = Date.now();
  if(!skipText() && T.changeAffectsSoon(photo.slots, ctx.slots, ctx.date, ctx.kp)){
    await sendTelegram(ctx.token, ctx.chat, T.changeText(ctx.q, notes, ctx.slots, ctx.kp, "", ctx.date), true);
  }
  return 1;
}
module.exports = {
  inWarnWindow: T.inWarnWindow, inBackWindow: T.inBackWindow, parseQueues: T.parseQueues,
  leadMinutes: T.leadMinutes, eventsFor: T.eventsFor, slotsOf: T.slotsOf, hhmm: T.hhmm,
  diffSlots: T.diffSlots, changeText: T.changeText, reminderText: T.reminderText, summaryText: T.summaryText,
  DEBOUNCE_MS: DEBOUNCE_MS
};
if(require.main === module){
  main().catch(function(e){ console.error(e.message || e); process.exit(1); });
}
