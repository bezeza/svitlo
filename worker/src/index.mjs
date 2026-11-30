import * as T from "../../scripts/svitlo-text.js";
import { renderWeekChartPng } from "./chart.mjs";

function defaults(env){
  return {
    queue: T.oneQueue(env.DEFAULT_QUEUE) || "6.2",
    quiet: env.QUIET_DEFAULT || "23:00-07:00",
    place: "",
    messages: {}
  };
}
async function loadChat(env, id){
  if(!env.CHATS) return null;
  var raw = await env.CHATS.get("chat:" + id);
  if(!raw) return null;
  try { return JSON.parse(raw); } catch(e){ return null; }
}
async function saveChat(env, id, chat){
  chat.messages = chat.messages || {};
  await env.CHATS.put("chat:" + id, JSON.stringify(chat));
}
async function tgCall(token, method, body){
  var r = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}
export function telegramApi(token){
  return {
    async sendMessage(p){
      var body = {
        chat_id: p.chat,
        text: String(p.text).slice(0, 4000),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        disable_notification: !!p.silent
      };
      if(p.markup !== false) body.reply_markup = T.keyboard();
      var json = await tgCall(token, "sendMessage", body);
      if(!json.ok) throw new Error(json.description || "sendMessage");
      return json.result.message_id;
    },
    async editMessage(p){
      var json = await tgCall(token, "editMessageText", {
        chat_id: p.chat,
        message_id: p.message_id,
        text: String(p.text).slice(0, 4000),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: T.keyboard()
      });
      if(json.ok) return p.message_id;
      var desc = json.description || "";
      if(desc.indexOf("not modified") >= 0) return p.message_id;
      return null;
    },
    async sendPhoto(p){
      var fd = new FormData();
      fd.append("chat_id", String(p.chat));
      fd.append("caption", String(p.caption).slice(0, 1000));
      fd.append("parse_mode", "HTML");
      fd.append("disable_notification", p.silent ? "true" : "false");
      fd.append("reply_markup", JSON.stringify(T.keyboard()));
      fd.append("photo", new Blob([p.png], { type: "image/png" }), "week.png");
      var r = await fetch("https://api.telegram.org/bot" + token + "/sendPhoto", { method: "POST", body: fd });
      var json = await r.json();
      if(!json.ok) throw new Error(json.description || "sendPhoto");
      return json.result.message_id;
    },
    async answerCallback(p){
      await tgCall(token, "answerCallbackQuery", { callback_query_id: p.id, text: p.text || "" });
    },
    async getChatMember(p){
      var json = await tgCall(token, "getChatMember", { chat_id: p.chat, user_id: p.user });
      return json.ok && json.result ? json.result.status : "";
    }
  };
}
async function scheduleOf(ctx){
  if(ctx.schedule) return ctx.schedule;
  ctx.schedule = await T.loadSchedule();
  return ctx.schedule;
}
async function isAdmin(ctx, chat, user){
  if(!chat || chat.type === "private") return true;
  var status = await ctx.tg.getChatMember({ chat: chat.id, user: user.id });
  return status === "creator" || status === "administrator";
}
function deny(){
  return "❗️ Змінювати чергу, тихі години і мітку може лише адмін чату.";
}

async function replyNow(ctx, chatId){
  var saved = await loadChat(ctx.env, chatId);
  var s = saved || defaults(ctx.env);
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  var days = T.daysForQueue(json, s.queue);
  var tom = days[T.shiftDate(kp.date, 1)] || null;
  return T.nowText(s.queue, days[kp.date] || null, tom, kp, s.place);
}
async function replyDay(ctx, chatId, kind){
  var saved = await loadChat(ctx.env, chatId);
  var s = saved || defaults(ctx.env);
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  var date = kind === "tom" ? T.shiftDate(kp.date, 1) : kp.date;
  var slots = T.daysForQueue(json, s.queue)[date] || null;
  return T.dayText(kind, date, s.queue, slots, s.place);
}
async function replyQueues(ctx){
  var json = await scheduleOf(ctx);
  return T.allQueuesText(json, T.kyivParts(ctx.now || new Date()));
}
async function replySummary(ctx, chatId){
  var saved = await loadChat(ctx.env, chatId);
  var s = saved || defaults(ctx.env);
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  var slots = T.daysForQueue(json, s.queue)[kp.date] || null;
  var text = T.summaryText(s.queue, T.hoursOf(slots), s.place);
  var hist = {};
  if(ctx.env.CHATS){
    for(var i = 6; i >= 0; i--){
      var iso = T.shiftDate(kp.date, -i);
      var raw = await ctx.env.CHATS.get("hist:" + chatId + ":" + iso);
      if(raw){ try { hist[iso] = JSON.parse(raw); } catch(e){} }
    }
  }
  var days = T.weekDays(hist, T.hoursOf(slots), kp.date);
  var png = await renderWeekChartPng({ days: days, queue: s.queue });
  return { text: text, png: png, caption: T.withSite(T.captionWeek(s.queue, s.place)), place: s.place, queue: s.queue };
}

export async function handleUpdate(update, ctx){
  if(update.my_chat_member && ctx.env.CHATS){
    var st = update.my_chat_member.new_chat_member && update.my_chat_member.new_chat_member.status;
    if(st === "left" || st === "kicked") await ctx.env.CHATS.delete("chat:" + update.my_chat_member.chat.id);
    return;
  }
  if(update.callback_query){
    var cq = update.callback_query;
    await ctx.tg.answerCallback({ id: cq.id });
    var data = cq.data || "";
    var cid = cq.message && cq.message.chat && cq.message.chat.id;
    if(cid == null) return;
    var text = data === "day:tom" ? await replyDay(ctx, cid, "tom")
      : data === "queues" ? await replyQueues(ctx)
      : await replyDay(ctx, cid, "today");
    await ctx.tg.sendMessage({ chat: cid, text: text });
    return;
  }
  var msg = update.message;
  if(!msg || !msg.text || !msg.chat) return;
  var parsed = T.parseCommand(msg.text);
  if(!parsed) return;
  if(T.mentionedOther(parsed.at, ctx.env.BOT_USERNAME)) return;
  var chat = msg.chat;
  if(!parsed.cmd){
    await ctx.tg.sendMessage({ chat: chat.id, text: "Команда невідома. Надішліть /start." });
    return;
  }
  if(parsed.cmd === "queue" || parsed.cmd === "quiet" || parsed.cmd === "place" || parsed.cmd === "start"){
    if(!(await isAdmin(ctx, chat, msg.from || {}))){
      await ctx.tg.sendMessage({ chat: chat.id, text: deny() });
      return;
    }
  }
  if(parsed.cmd === "start"){
    var cur = (await loadChat(ctx.env, chat.id)) || defaults(ctx.env);
    cur.type = chat.type;
    cur.title = chat.title || "";
    await saveChat(ctx.env, chat.id, cur);
    await ctx.tg.sendMessage({ chat: chat.id, text: T.startText(cur) });
    return;
  }
  if(parsed.cmd === "queue"){
    if(!parsed.arg){
      var have = (await loadChat(ctx.env, chat.id)) || defaults(ctx.env);
      await ctx.tg.sendMessage({ chat: chat.id, text: T.placeText(have.place, have.queue) });
      return;
    }
    var q = T.oneQueue(parsed.arg);
    if(!q){
      await ctx.tg.sendMessage({
        chat: chat.id,
        text: "❗️ Оберіть одну чергу, наприклад /cherha 6.2\n" + T.QUEUES.join(" ")
      });
      return;
    }
    var row = (await loadChat(ctx.env, chat.id)) || defaults(ctx.env);
    row.queue = q;
    row.type = chat.type;
    await saveChat(ctx.env, chat.id, row);
    await ctx.tg.sendMessage({ chat: chat.id, text: T.placeText(row.place, row.queue) });
    return;
  }
  if(parsed.cmd === "quiet"){
    var spec = T.parseQuietSpec(parsed.arg);
    if(spec == null){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Надішліть /tykho 23-07 або /tykho вимк." });
      return;
    }
    var qrow = (await loadChat(ctx.env, chat.id)) || defaults(ctx.env);
    qrow.quiet = spec;
    qrow.type = chat.type;
    await saveChat(ctx.env, chat.id, qrow);
    await ctx.tg.sendMessage({ chat: chat.id, text: T.quietText(spec) });
    return;
  }
  if(parsed.cmd === "place"){
    var place = T.parsePlace(parsed.arg);
    if(place == null){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ /misce dim — 🏠 дім, /misce robota — 🏢 робота." });
      return;
    }
    var prow = (await loadChat(ctx.env, chat.id)) || defaults(ctx.env);
    prow.place = place;
    prow.type = chat.type;
    await saveChat(ctx.env, chat.id, prow);
    await ctx.tg.sendMessage({ chat: chat.id, text: T.placeText(prow.place, prow.queue) });
    return;
  }
  if(parsed.cmd === "now"){
    await ctx.tg.sendMessage({ chat: chat.id, text: await replyNow(ctx, chat.id) });
    return;
  }
  if(parsed.cmd === "today" || parsed.cmd === "tom"){
    await ctx.tg.sendMessage({ chat: chat.id, text: await replyDay(ctx, chat.id, parsed.cmd === "tom" ? "tom" : "today") });
    return;
  }
  if(parsed.cmd === "summary"){
    var pack = await replySummary(ctx, chat.id);
    await ctx.tg.sendMessage({ chat: chat.id, text: pack.text });
    await ctx.tg.sendPhoto({ chat: chat.id, png: pack.png, caption: pack.caption, silent: false });
  }
}

async function seen(env, key){
  var v = await env.CHATS.get(key);
  return !!v;
}
async function mark(env, key){
  await env.CHATS.put(key, "1", { expirationTtl: 4 * 86400 });
}
async function syncText(ctx, chatId, settings, kind, date, slots, kp){
  var env = ctx.env;
  var snapKey = "snap:" + chatId + ":" + date + ":" + kind;
  var pendKey = "pend:" + chatId + ":" + date + ":" + kind;
  var raw = await env.CHATS.get(snapKey);
  var snap = raw ? JSON.parse(raw) : null;
  var hash = JSON.stringify(slots);
  var nowMs = (ctx.now || new Date()).getTime();
  if(!snap){
    var nowMin = kp.h * 60 + kp.m;
    var dailyAt = T.dailyAtMinutes(ctx.env.SEND_DAILY_AT || "07:00");
    if(kind === "today" && nowMin < dailyAt) return 0;
    var text = T.dayText(kind, date, settings.queue, slots, settings.place);
    var id = await ctx.tg.sendMessage({ chat: chatId, text: text });
    await env.CHATS.put(snapKey, JSON.stringify({ message_id: id, hash: hash, slots: slots }), { expirationTtl: 4 * 86400 });
    settings.messages[kind + ":" + date] = id;
    await saveChat(env, chatId, settings);
    return 1;
  }
  if(snap.hash === hash){
    if(await env.CHATS.get(pendKey)) await env.CHATS.delete(pendKey);
    return 0;
  }
  var pendRaw = await env.CHATS.get(pendKey);
  var pend = pendRaw ? JSON.parse(pendRaw) : null;
  if(!pend || nowMs - pend.since < T.DEBOUNCE_MS){
    if(!pend) await env.CHATS.put(pendKey, JSON.stringify({ since: nowMs }), { expirationTtl: 86400 });
    return 0;
  }
  var notes = T.diffSlots(snap.slots, slots);
  var body = T.scheduleMessage(kind, date, settings.queue, slots, settings.place, notes, kp);
  var mid = await ctx.tg.editMessage({ chat: chatId, message_id: snap.message_id, text: body });
  if(mid == null) mid = await ctx.tg.sendMessage({ chat: chatId, text: body, silent: true });
  await env.CHATS.put(snapKey, JSON.stringify({ message_id: mid, hash: hash, slots: slots }), { expirationTtl: 4 * 86400 });
  await env.CHATS.delete(pendKey);
  settings.messages[kind + ":" + date] = mid;
  await saveChat(env, chatId, settings);
  if(T.changeAffectsSoon(snap.slots, slots, date, kp)){
    await ctx.tg.sendMessage({ chat: chatId, text: T.changeText(settings.queue, notes, slots, kp, settings.place, date), silent: true });
  }
  return 1;
}

export async function runCron(ctx){
  var env = ctx.env;
  if(!env.CHATS) return;
  var now = ctx.now || new Date();
  var kp = T.kyivParts(now);
  var json = ctx.schedule || await T.loadSchedule();
  var lead = T.leadMinutes(env.LEAD_MINUTES);
  var summaryAt = T.dailyAtMinutes(env.SUMMARY_AT || "23:30");
  var weeklyAt = T.dailyAtMinutes(env.WEEKLY_AT || "18:30");
  var urgentOk = env.QUIET_URGENT !== "0";
  var cursor;
  do {
    var page = await env.CHATS.list({ prefix: "chat:", cursor: cursor });
    var keys = page.keys || [];
    for(var i = 0; i < keys.length; i++){
      var id = String(keys[i].name).slice(5);
      try { await cronChat(ctx, id, json, kp, now, lead, summaryAt, weeklyAt, urgentOk); }
      catch(e){ console.log(id + " " + (e.message || e)); }
    }
    cursor = page.list_complete ? "" : page.cursor;
  } while(cursor);
}

async function cronChat(ctx, id, json, kp, now, lead, summaryAt, weeklyAt, urgentOk){
  var settings = await loadChat(ctx.env, id);
  if(!settings || !settings.queue) return;
  settings.messages = settings.messages || {};
  var days = T.daysForQueue(json, settings.queue);
  var today = days[kp.date] || null;
  var tomDate = T.shiftDate(kp.date, 1);
  var tom = days[tomDate] || null;
  if(today){
    var hours = T.hoursOf(today);
    var hk = "hist:" + id + ":" + kp.date;
    var prev = await ctx.env.CHATS.get(hk);
    var cur = JSON.stringify(hours);
    if(prev !== cur) await ctx.env.CHATS.put(hk, cur, { expirationTtl: 21 * 86400 });
    await syncText(ctx, id, settings, "today", kp.date, today, kp);
  }
  if(tom) await syncText(ctx, id, settings, "tom", tomDate, tom, kp);
  if(today){
    var evs = T.eventsFor(today, tom, kp.date);
    var seq = today.concat(tom || []);
    for(var i = 0; i < evs.length; i++){
      var ev = evs[i];
      var ms = T.eventMs(ev.date, ev.slot, kp, now.getTime());
      var sid = "sent:" + id + ":" + ev.kind + "|" + ev.date + "|" + T.hhmm(ev.slot);
      if(await seen(ctx.env, sid)) continue;
      var hit = ev.kind === "out" ? T.inWarnWindow(now.getTime(), ms, lead) : T.inBackWindow(now.getTime(), ms);
      if(!hit) continue;
      var quiet = T.inQuiet(kp, settings.quiet || "23:00-07:00");
      var soon = ev.kind === "out" && (ms - now.getTime()) <= 30 * 60 * 1000;
      var silent = quiet && !(soon && urgentOk);
      var mins = Math.max(1, Math.round((ms - now.getTime()) / 60000));
      var text = T.reminderText(ev, seq, mins, settings.queue, settings.place);
      if(silent) text += "\n🌙 без звуку";
      await ctx.tg.sendMessage({ chat: id, text: text, silent: silent });
      await mark(ctx.env, sid);
    }
  }
  if(today && T.inClockWindow(kp, summaryAt, 40)){
    var sumId = "sent:" + id + ":sum|" + kp.date;
    if(!(await seen(ctx.env, sumId))){
      var quietSum = T.inQuiet(kp, settings.quiet || "23:00-07:00");
      await ctx.tg.sendMessage({
        chat: id,
        text: T.summaryText(settings.queue, T.hoursOf(today), settings.place),
        silent: quietSum
      });
      await mark(ctx.env, sumId);
    }
  }
  if(today && T.weekdayKyiv(now) === "Sun" && T.inClockWindow(kp, weeklyAt, 40)){
    var wid = "sent:" + id + ":week|" + kp.date;
    if(!(await seen(ctx.env, wid))){
      var hist = {};
      for(var d = 6; d >= 0; d--){
        var iso = T.shiftDate(kp.date, -d);
        var raw = await ctx.env.CHATS.get("hist:" + id + ":" + iso);
        if(raw){ try { hist[iso] = JSON.parse(raw); } catch(e){} }
      }
      var daysOf = T.weekDays(hist, T.hoursOf(today), kp.date);
      var png = await renderWeekChartPng({ days: daysOf, queue: settings.queue });
      var mid = await ctx.tg.sendPhoto({
        chat: id,
        png: png,
        caption: T.withSite(T.captionWeek(settings.queue, settings.place)),
        silent: T.inQuiet(kp, settings.quiet || "23:00-07:00")
      });
      settings.messages["week:" + kp.date] = mid;
      await saveChat(ctx.env, id, settings);
      await mark(ctx.env, wid);
    }
  }
}

export async function handleRequest(req, env, deps){
  var url = new URL(req.url);
  if(req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")){
    return new Response("ok");
  }
  if(req.method !== "POST") return new Response("method", { status: 405 });
  var secret = env.WEBHOOK_SECRET || "";
  if(!secret || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret){
    return new Response("unauthorized", { status: 401 });
  }
  var update;
  try { update = await req.json(); }
  catch(e){ return new Response("bad json", { status: 400 }); }
  var ctx = {
    env: env,
    tg: (deps && deps.tg) || telegramApi(env.TELEGRAM_BOT_TOKEN || ""),
    now: deps && deps.now,
    schedule: deps && deps.schedule
  };
  await handleUpdate(update, ctx);
  return new Response("ok");
}

export default {
  fetch: function(req, env){ return handleRequest(req, env); },
  scheduled: function(event, env, ctx){
    var run = runCron({ env: env, tg: telegramApi(env.TELEGRAM_BOT_TOKEN || "") });
    if(ctx && ctx.waitUntil) ctx.waitUntil(run);
    return run;
  }
};
