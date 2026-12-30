import * as T from "../../scripts/svitlo-text.js";
import { renderWeekChartPng } from "./chart.mjs";
import { renderScheduleCardPng } from "./card.mjs";
import { encodeJpeg } from "./jpeg.mjs";
import { viberApi, sendViberPicture, shortId } from "./viber.mjs";

function defaults(env){
  return {
    queue: T.oneQueue(env.DEFAULT_QUEUE) || "6.2",
    quiet: env.QUIET_DEFAULT || "23:00-07:00",
    place: "",
    status: "active",
    approved: false,
    messages: {}
  };
}
function accessMode(env){
  return String((env && env.ACCESS_MODE) || "allowlist").toLowerCase() === "open" ? "open" : "allowlist";
}
function adminId(env){ return String((env && env.ADMIN_CHAT_ID) || ""); }
function isOwner(env, chatId, userId){
  var id = adminId(env);
  if(!id) return false;
  return String(chatId) === id || String(userId) === id;
}
function subscribed(row){
  if(!row) return false;
  if(row.status === "stopped" || row.status === "pending" || row.status === "denied") return false;
  return true;
}
async function loadChat(env, id){
  if(!env.CHATS) return null;
  var raw = await env.CHATS.get("chat:" + id);
  if(!raw) return null;
  try { return JSON.parse(raw); } catch(e){ return null; }
}
/** Копія налаштувань у метаданих ключа (до 1024 байт): cron бере їх зі списку ключів і не читає кожен чат окремо. */
function chatMeta(chat){
  var m = {};
  Object.keys(chat).forEach(function(k){ if(k !== "messages" && k !== "histMark") m[k] = chat[k]; });
  m.v = 1;
  var s = JSON.stringify(m);
  return s.length <= 1000 ? m : null;
}
async function saveChat(env, id, chat){
  chat.messages = chat.messages || {};
  var md = chatMeta(chat);
  await env.CHATS.put("chat:" + id, JSON.stringify(chat), md ? { metadata: md } : undefined);
}
async function listChats(env){
  var ids = [], meta = {}, cursor = "";
  do {
    var page = await env.CHATS.list({ prefix: "chat:", cursor: cursor || undefined });
    (page.keys || []).forEach(function(k){
      var id = String(k.name).slice(5);
      ids.push(id);
      if(k.metadata && k.metadata.v === 1) meta[id] = k.metadata;
    });
    cursor = page.list_complete ? "" : page.cursor;
  } while(cursor);
  ids.sort();
  return { ids: ids, meta: meta };
}
async function listChatIds(env){ return (await listChats(env)).ids; }
export function createPacer(perSec){
  var limit = perSec || 20;
  var times = [];
  return async function pace(){
    while(true){
      var now = Date.now();
      times = times.filter(function(t){ return now - t < 1000; });
      if(times.length < limit){ times.push(now); return; }
      var wait = 1000 - (now - times[0]) + 15;
      await new Promise(function(res){ setTimeout(res, wait); });
    }
  };
}
async function tgCall(token, method, body){
  var r = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}
function replyMarkup(p){
  if(p.markup && typeof p.markup === "object") return p.markup;
  if(p.markup === false) return undefined;
  return T.keyboard();
}
/** Захист від спаму важких дій (картки, зміна вигляду): не частіше ніж раз на THROTTLE_SECONDS на користувача. Памʼять воркера, без записів у KV. */
var lastHeavy = new Map();
function throttled(ctx, userId){
  var sec = parseInt((ctx.env && ctx.env.THROTTLE_SECONDS) || "0", 10);
  if(!sec || userId == null || isOwner(ctx.env, userId, userId)) return false;
  var now = Date.now(), prev = lastHeavy.get(userId);
  if(prev && now - prev < sec * 1000) return true;
  if(lastHeavy.size > 2000) lastHeavy.clear();
  lastHeavy.set(userId, now);
  return false;
}
/** Ліміт нових чатів за добу (UTC), щоб наплив не з'їв ліміт записів KV. Власник поза лімітом. */
async function newChatAllowed(ctx){
  var limit = parseInt((ctx.env && ctx.env.NEW_CHATS_PER_DAY) || "0", 10);
  if(!limit || !ctx.env.CHATS) return true;
  var key = "newchats:" + new Date(ctx.now || Date.now()).toISOString().slice(0, 10);
  var n = parseInt(await ctx.env.CHATS.get(key) || "0", 10) || 0;
  if(n >= limit){
    await alertOwner(ctx, "alert:newchats:" + key, 86400, "⚠️ Сьогодні вже " + n + " нових чатів (ліміт " + limit + "). Нових бот поки не приймає до завтра.");
    return false;
  }
  await ctx.env.CHATS.put(key, String(n + 1), { expirationTtl: 2 * 86400 });
  return true;
}
export function telegramApi(token, pace){
  async function gate(){ if(pace) await pace(); }
  return {
    async sendMessage(p){
      await gate();
      var body = {
        chat_id: p.chat,
        text: String(p.text).slice(0, 4000),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        disable_notification: !!p.silent
      };
      var markup = replyMarkup(p);
      if(markup) body.reply_markup = markup;
      var json = await tgCall(token, "sendMessage", body);
      if(!json.ok) throw new Error(json.description || "sendMessage");
      return json.result.message_id;
    },
    async editMessage(p){
      await gate();
      var json = await tgCall(token, "editMessageText", {
        chat_id: p.chat,
        message_id: p.message_id,
        text: String(p.text).slice(0, 4000),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: replyMarkup(p)
      });
      if(json.ok) return p.message_id;
      if((json.description || "").indexOf("not modified") >= 0) return p.message_id;
      return null;
    },
    async sendPhoto(p){
      await gate();
      var fd = new FormData();
      fd.append("chat_id", String(p.chat));
      fd.append("caption", String(p.caption || "").slice(0, 1000));
      fd.append("parse_mode", "HTML");
      fd.append("disable_notification", p.silent ? "true" : "false");
      var markup = replyMarkup(p);
      if(markup) fd.append("reply_markup", JSON.stringify(markup));
      fd.append("photo", new Blob([p.png], { type: "image/png" }), "svitlo.png");
      var r = await fetch("https://api.telegram.org/bot" + token + "/sendPhoto", { method: "POST", body: fd });
      var json = await r.json();
      if(!json.ok) throw new Error(json.description || "sendPhoto");
      return json.result.message_id;
    },
    async editPhoto(p){
      await gate();
      var fd = new FormData();
      fd.append("chat_id", String(p.chat));
      fd.append("message_id", String(p.message_id));
      fd.append("media", JSON.stringify({
        type: "photo",
        media: "attach://photo",
        caption: String(p.caption || "").slice(0, 1000),
        parse_mode: "HTML"
      }));
      fd.append("reply_markup", JSON.stringify(T.keyboard()));
      fd.append("photo", new Blob([p.png], { type: "image/png" }), "svitlo.png");
      var r = await fetch("https://api.telegram.org/bot" + token + "/editMessageMedia", { method: "POST", body: fd });
      var json = await r.json();
      if(json.ok) return p.message_id;
      if((json.description || "").indexOf("not modified") >= 0) return p.message_id;
      return null;
    },
    async sendDocument(p){
      await gate();
      var fd = new FormData();
      fd.append("chat_id", String(p.chat));
      fd.append("caption", String(p.caption || "").slice(0, 1000));
      fd.append("document", new Blob([p.text], { type: "application/json" }), p.filename || "svitlo.json");
      var r = await fetch("https://api.telegram.org/bot" + token + "/sendDocument", { method: "POST", body: fd });
      var json = await r.json();
      if(!json.ok) throw new Error(json.description || "sendDocument");
      return json.result.message_id;
    },
    async downloadFile(fileId){
      var info = await tgCall(token, "getFile", { file_id: fileId });
      if(!info.ok || !info.result || !info.result.file_path) throw new Error("getFile");
      if(info.result.file_size && info.result.file_size > 1000000) throw new Error("файл завеликий");
      var r = await fetch("https://api.telegram.org/file/bot" + token + "/" + info.result.file_path);
      if(!r.ok) throw new Error("download " + r.status);
      return r.text();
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
function accessKeyboard(chatId){
  return { inline_keyboard: [[
    { text: "🟢 Дозволити", callback_data: "access:ok:" + chatId },
    { text: "🔴 Відхилити", callback_data: "access:no:" + chatId }
  ]]};
}
async function scheduleOf(ctx){
  if(ctx.schedule) return ctx.schedule;
  ctx.schedule = await T.loadSchedule();
  return ctx.schedule;
}
/** Попередження про аварійні відключення новим рядком, або "". */
function warnFor(json, kp){
  var w = T.emergencyLine(json && json.emergency, kp);
  return w ? "\n" + w : "";
}
async function isGroupAdmin(ctx, chat, user){
  if(!chat || chat.type === "private") return true;
  var status = await ctx.tg.getChatMember({ chat: chat.id, user: user.id });
  return status === "creator" || status === "administrator";
}
function deny(){
  return "❗️ Змінювати чергу, тихі години і мітку може лише адмін чату.";
}
async function touchOwner(ctx, chat, from){
  var row = await loadChat(ctx.env, chat.id);
  if(row && row.approved && row.status === "active") return row;
  row = row || defaults(ctx.env);
  row.status = "active";
  row.approved = true;
  row.owner = true;
  row.type = chat.type || row.type || "private";
  if(from && from.first_name) row.name = from.first_name;
  await saveChat(ctx.env, chat.id, row);
  return row;
}
async function ensureOwner(env){
  var id = adminId(env);
  if(!id || !env.CHATS) return;
  if(await loadChat(env, id)) return;
  var fresh = defaults(env);
  fresh.status = "active";
  fresh.approved = true;
  fresh.owner = true;
  await saveChat(env, id, fresh);
}
async function requestAccess(ctx, chat, from){
  var prev = await loadChat(ctx.env, chat.id);
  if(prev && prev.status === "pending" && prev.requestedAt && Date.now() - prev.requestedAt < 3600000){
    await ctx.tg.sendMessage({ chat: chat.id, text: T.accessAskText() });
    return;
  }
  var row = prev || defaults(ctx.env);
  row.type = chat.type;
  row.title = chat.title || "";
  row.name = (from && from.first_name) || row.name || "";
  row.status = "pending";
  row.approved = false;
  row.requestedAt = Date.now();
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.sendMessage({ chat: chat.id, text: T.accessAskText() });
  var owner = adminId(ctx.env);
  if(owner){
    await ctx.tg.sendMessage({
      chat: owner,
      text: T.accessOwnerText(Object.assign({ id: chat.id }, row)),
      markup: accessKeyboard(chat.id)
    });
  }
}
async function gate(ctx, chat, from){
  if(isOwner(ctx.env, chat.id, from && from.id)) return touchOwner(ctx, chat, from);
  var row = await loadChat(ctx.env, chat.id);
  if(row && row.blocked){
    await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Доступ вимкнено власником.", markup: false });
    return null;
  }
  if(subscribed(row) && (accessMode(ctx.env) === "open" || row.approved || row.approved == null && row.status !== "pending")) return row;
  if(row && row.status === "pending"){
    await ctx.tg.sendMessage({ chat: chat.id, text: T.accessAskText() });
    return null;
  }
  await ctx.tg.sendMessage({ chat: chat.id, text: "Надішліть /start, щоб отримувати графік." });
  return null;
}
function cardOpts(kind, date, slots, kp, settings){
  var today = kind !== "tom" && date === kp.date;
  return {
    queue: settings.queue,
    date: T.weekdayName(date) + " " + T.shortDate(date) + "." + String(date).slice(0, 4),
    time: T.pad(kp.h) + ":" + T.pad(kp.m),
    slots: slots,
    style: settings.style || "strip",
    theme: settings.theme || "dark",
    nowFrac: today ? (kp.h * 3600 + kp.m * 60 + kp.s) / 86400 : null
  };
}
async function cardOptsFor(ctx, kind, date, slots, kp, settings){
  var o = cardOpts(kind, date, slots, kp, settings);
  if(o.style === "matrix"){
    var json = await scheduleOf(ctx), all = {};
    T.QUEUES.forEach(function(q){
      var d = T.daysForQueue(json, q)[date];
      if(d) all[q] = d;
    });
    all[settings.queue] = slots;
    o.all = all;
  }
  return o;
}
async function sendDayPhoto(ctx, chatId, settings, kind, date, slots, kp){
  if(!slots){
    await ctx.tg.sendMessage({ chat: chatId, text: T.dayText(kind, date, settings.queue, null, settings.place) });
    return;
  }
  var png = await renderScheduleCardPng(await cardOptsFor(ctx, kind, date, slots, kp, settings));
  var cap = kind === "tom" ? T.captionTomorrow(settings.queue, settings.place) : T.captionToday(settings.queue, settings.place);
  if(kind !== "tom") cap += warnFor(await scheduleOf(ctx), kp);
  await ctx.tg.sendPhoto({ chat: chatId, png: png, caption: T.withSite(cap) });
}
async function replyNow(ctx, chatId, settings){
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  var days = T.daysForQueue(json, settings.queue);
  return T.nowText(settings.queue, days[kp.date] || null, days[T.shiftDate(kp.date, 1)] || null, kp, settings.place) + warnFor(json, kp);
}
async function replyQueues(ctx){
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  return T.allQueuesText(json, kp) + warnFor(json, kp);
}
async function replySummary(ctx, chatId, settings){
  var json = await scheduleOf(ctx);
  var kp = T.kyivParts(ctx.now || new Date());
  var slots = T.daysForQueue(json, settings.queue)[kp.date] || null;
  var hist = ctx.env.CHATS ? await loadWeekHist(ctx.env, chatId, settings.queue, kp.date) : {};
  return {
    text: T.summaryText(settings.queue, T.hoursOf(slots), settings.place),
    png: await renderWeekChartPng({ days: T.weekDays(hist, T.hoursOf(slots), kp.date), queue: settings.queue, theme: settings.theme }),
    caption: T.withSite(T.captionWeek(settings.queue, settings.place))
  };
}
async function sendSummary(ctx, chatId, settings){
  var pack = await replySummary(ctx, chatId, settings);
  await ctx.tg.sendMessage({ chat: chatId, text: pack.text });
  await ctx.tg.sendPhoto({ chat: chatId, png: pack.png, caption: pack.caption, silent: false });
}
async function handleQueuePick(ctx, cq, q){
  var chat = cq.message && cq.message.chat;
  var from = cq.from || {};
  if(!chat || !T.oneQueue(q)){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  if(!(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.answerCallback({ id: cq.id, text: "Чергу змінює лише адмін чату" });
    return;
  }
  var row = await gate(ctx, chat, from);
  if(!row){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  row.queue = q;
  row.queueSet = true;
  row.type = chat.type || row.type;
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.answerCallback({ id: cq.id, text: "Черга " + q });
  if(cq.message.message_id != null){
    await ctx.tg.editMessage({
      chat: chat.id,
      message_id: cq.message.message_id,
      text: T.queuePickText(q, true),
      markup: T.queueKeyboard(q)
    });
  }
}
async function handleStylePick(ctx, cq, id){
  var chat = cq.message && cq.message.chat;
  var from = cq.from || {};
  if(!chat || !T.oneStyle(id)){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  if(!(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.answerCallback({ id: cq.id, text: "Вигляд змінює лише адмін чату" });
    return;
  }
  var row = await gate(ctx, chat, from);
  if(!row){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  row.style = T.oneStyle(id);
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.answerCallback({ id: cq.id, text: "Готово" });
  if(cq.message.message_id != null){
    await ctx.tg.editMessage({
      chat: chat.id,
      message_id: cq.message.message_id,
      text: T.stylePickText(row.style, true, row.theme),
      markup: T.styleKeyboard(row.style, row.theme)
    });
  }
  await sendPreview(ctx, chat.id, row);
}
async function handleThemePick(ctx, cq, id){
  var chat = cq.message && cq.message.chat;
  var from = cq.from || {};
  if(!chat){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  if(!(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.answerCallback({ id: cq.id, text: "Тему змінює лише адмін чату" });
    return;
  }
  var row = await gate(ctx, chat, from);
  if(!row){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  row.theme = id;
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.answerCallback({ id: cq.id, text: "Готово" });
  if(cq.message.message_id != null){
    await ctx.tg.editMessage({ chat: chat.id, message_id: cq.message.message_id, text: T.stylePickText(row.style || "strip", true, id), markup: T.styleKeyboard(row.style || "strip", id) });
  }
  await sendPreview(ctx, chat.id, row);
}
async function handleQuietPick(ctx, cq, raw){
  var chat = cq.message && cq.message.chat;
  var from = cq.from || {};
  var spec = T.quietFromCallback(raw);
  if(!chat || spec == null){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  if(!(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.answerCallback({ id: cq.id, text: "Тихі години змінює лише адмін чату" });
    return;
  }
  var row = await gate(ctx, chat, from);
  if(!row){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  row.quiet = spec;
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.answerCallback({ id: cq.id, text: spec ? "Тихо " + spec.replace(/:00/g, "") : "Тихі години вимкнено" });
  if(cq.message.message_id != null){
    await ctx.tg.editMessage({
      chat: chat.id,
      message_id: cq.message.message_id,
      text: T.quietPickText(spec, true),
      markup: T.quietKeyboard(spec)
    });
  }
}
async function handleLeadPick(ctx, cq, n){
  var chat = cq.message && cq.message.chat;
  var from = cq.from || {};
  if(!chat || [15, 30, 60].indexOf(n) < 0){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  if(!(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.answerCallback({ id: cq.id, text: "Змінює лише адмін чату" });
    return;
  }
  var row = await gate(ctx, chat, from);
  if(!row){ await ctx.tg.answerCallback({ id: cq.id }); return; }
  row.lead = n;
  await saveChat(ctx.env, chat.id, row);
  await ctx.tg.answerCallback({ id: cq.id, text: "За " + n + " хв" });
  if(cq.message.message_id != null){
    await ctx.tg.editMessage({
      chat: chat.id,
      message_id: cq.message.message_id,
      text: T.leadPickText(n, true),
      markup: T.leadKeyboard(n)
    });
  }
}
function transferBudget(env){
  return Math.max(6, (parseInt((env && env.SUBREQ_BUDGET) || "38", 10) || 38) - 6);
}
/** Власник: /eksport — файл з налаштуваннями чатів; /import — відновлення з такого файлу (файл із підписом /import). */
async function handleTransfer(ctx, ownerChat, parsed, msg){
  var env = ctx.env;
  if(parsed.cmd === "export"){
    var allIds = await listChatIds(env);
    var take = allIds.slice(0, transferBudget(env));
    var chats = {};
    for(var i = 0; i < take.length; i++){
      var row = await loadChat(env, take[i]);
      if(row){ delete row.messages; chats[take[i]] = row; }
    }
    var day = T.kyivParts(ctx.now || new Date()).date;
    var payload = JSON.stringify({ app: "svitlo-bot", version: 1, exportedAt: (ctx.now || new Date()).toISOString(), chats: chats }, null, 1);
    await ctx.tg.sendDocument({
      chat: ownerChat,
      filename: "svitlo-chats-" + day + ".json",
      text: payload,
      caption: "💾 Експорт: " + Object.keys(chats).length + " чатів. Відновлення: надішліть цей файл з підписом /import"
    });
    if(allIds.length > take.length){
      await ctx.tg.sendMessage({ chat: ownerChat, text: "❗️ Вмістилось " + take.length + " з " + allIds.length + " чатів (ліміт запитів). Запустіть /eksport ще раз пізніше.", markup: false });
    }
    return;
  }
  if(!msg.document){
    await ctx.tg.sendMessage({ chat: ownerChat, text: "Надішліть файл експорту з підписом /import (або /import force, щоб перезаписати наявні чати).", markup: false });
    return;
  }
  var data;
  try { data = JSON.parse(await ctx.tg.downloadFile(msg.document.file_id)); } catch(e){ data = null; }
  if(!data || data.app !== "svitlo-bot" || !data.chats || typeof data.chats !== "object"){
    await ctx.tg.sendMessage({ chat: ownerChat, text: "❗️ Це не файл експорту цього бота.", markup: false });
    return;
  }
  var force = /force|перезап/i.test(parsed.arg || "");
  var ids = Object.keys(data.chats);
  var maxN = Math.floor(transferBudget(env) / 2);
  var done = 0, skipped = 0, bad = 0, i2 = 0;
  for(; i2 < ids.length && done + skipped < maxN; i2++){
    var id = ids[i2], r = data.chats[id];
    if(!/^-?\d+$/.test(id) || !r || typeof r !== "object" || (r.queue && T.QUEUES.indexOf(r.queue) < 0)){ bad++; continue; }
    if(!force && (await loadChat(env, id))){ skipped++; continue; }
    r.messages = {};
    await saveChat(env, id, r);
    done++;
  }
  var left = ids.length - i2;
  await ctx.tg.sendMessage({
    chat: ownerChat,
    text: "✅ Імпорт: записано " + done + ", пропущено наявних " + skipped + (bad ? ", некоректних " + bad : "") + (left > 0 ? ". Лишилось " + left + ": надішліть файл ще раз." : "."),
    markup: false
  });
}
async function sendPreview(ctx, chatId, row){
  var kp = T.kyivParts(ctx.now || new Date());
  var slots = T.daysForQueue(await scheduleOf(ctx), row.queue)[kp.date] || null;
  await sendDayPhoto(ctx, chatId, row, "today", kp.date, slots, kp);
}
async function askQueue(ctx, chatId, row){
  await ctx.tg.sendMessage({ chat: chatId, text: T.queuePickText(row.queue), markup: T.queueKeyboard(row.queue) });
}
function startReply(row, env, chatId){
  var text = T.startText(row);
  if(isOwner(env, chatId)) text += "\n/users — список\n/vidkliuchyty ID — вимкнути доступ\n/vidnovyty ID — повернути доступ\n/broadcast текст — розсилка\n/eksport — файл з налаштуваннями чатів\n/import — відновити з файлу (файл із підписом /import)\n/debug — остання перевірка\n/kanal — опублікувати графік у канал зараз";
  return text;
}

export async function handleUpdate(update, ctx){
  if(update.my_chat_member && ctx.env.CHATS){
    var st = update.my_chat_member.new_chat_member && update.my_chat_member.new_chat_member.status;
    if(st === "left" || st === "kicked") await ctx.env.CHATS.delete("chat:" + update.my_chat_member.chat.id);
    return;
  }
  if(update.callback_query){
    var cq = update.callback_query;
    var data = cq.data || "";
    if(/^(day:|week$|style:|theme:)/.test(data) && throttled(ctx, cq.from && cq.from.id)){
      await ctx.tg.answerCallback({ id: cq.id, text: "Зачекайте кілька секунд" });
      return;
    }
    var cid = cq.message && cq.message.chat && cq.message.chat.id;
    var access = data.match(/^access:(ok|no):(-?\d+)$/);
    if(access){
      if(!isOwner(ctx.env, cid, cq.from && cq.from.id)){
        await ctx.tg.answerCallback({ id: cq.id, text: "Лише власник" });
        return;
      }
      await ctx.tg.answerCallback({ id: cq.id });
      var target = access[2];
      var row = await loadChat(ctx.env, target);
      if(!row) return;
      var ok = access[1] === "ok";
      row.status = ok ? "active" : "denied";
      row.approved = ok;
      await saveChat(ctx.env, target, row);
      await ctx.tg.sendMessage({
        chat: target,
        text: ok ? startReply(row, ctx.env, target) : "❗️ Доступ не підтверджено."
      });
      if(ok && Number(target) > 0) await ctx.tg.sendMessage({ chat: target, text: T.bottomText(), markup: T.bottomKeyboard() });
      if(ok && !row.queueSet) await askQueue(ctx, target, row);
      await ctx.tg.sendMessage({ chat: cid, text: (ok ? "🟢 " : "🔴 ") + "Чат " + target, markup: false });
      return;
    }
    var lpick = data.match(/^lead:(\d{2})$/);
    if(lpick){
      await handleLeadPick(ctx, cq, parseInt(lpick[1], 10));
      return;
    }
    var qpick = data.match(/^quiet:(off|\d{4}-\d{4})$/);
    if(qpick){
      await handleQuietPick(ctx, cq, qpick[1]);
      return;
    }
    var theme = data.match(/^theme:(dark|light)$/);
    if(theme){
      await handleThemePick(ctx, cq, theme[1]);
      return;
    }
    var spick = data.match(/^style:(strip|ring|spiral|bars|matrix)$/);
    if(spick){
      await handleStylePick(ctx, cq, spick[1]);
      return;
    }
    var pick = data.match(/^queue:(\d\.\d)$/);
    if(pick){
      await handleQueuePick(ctx, cq, pick[1]);
      return;
    }
    await ctx.tg.answerCallback({ id: cq.id });
    if(cid == null) return;
    var settings = await gate(ctx, cq.message.chat, cq.from);
    if(!settings) return;
    if(data === "queues"){
      await ctx.tg.sendMessage({ chat: cid, text: await replyQueues(ctx) });
      return;
    }
    if(data === "now"){
      await ctx.tg.sendMessage({ chat: cid, text: await replyNow(ctx, cid, settings) });
      return;
    }
    if(data === "week"){
      await sendSummary(ctx, cid, settings);
      return;
    }
    if(data === "settings"){
      await ctx.tg.sendMessage({ chat: cid, text: T.settingsText(settings.queue, settings.place), markup: T.settingsKeyboard() });
      return;
    }
    if(data === "menu:queue"){ await askQueue(ctx, cid, settings); return; }
    if(data === "menu:style"){
      var cs = settings.style || "strip";
      await ctx.tg.sendMessage({ chat: cid, text: T.stylePickText(cs, false, settings.theme), markup: T.styleKeyboard(cs, settings.theme) });
      return;
    }
    if(data === "menu:lead"){
      var cl = T.leadOf(settings, T.leadMinutes(ctx.env.LEAD_MINUTES));
      await ctx.tg.sendMessage({ chat: cid, text: T.leadPickText(cl), markup: T.leadKeyboard(cl) });
      return;
    }
    if(data === "menu:quiet"){
      await ctx.tg.sendMessage({ chat: cid, text: T.quietPickText(T.quietOf(settings)), markup: T.quietKeyboard(T.quietOf(settings)) });
      return;
    }
    var kind = data === "day:tom" ? "tom" : "today";
    var kp = T.kyivParts(ctx.now || new Date());
    var date = kind === "tom" ? T.shiftDate(kp.date, 1) : kp.date;
    var slots = T.daysForQueue(await scheduleOf(ctx), settings.queue)[date] || null;
    await sendDayPhoto(ctx, cid, settings, kind, date, slots, kp);
    return;
  }
  var msg = update.message;
  var msgText = msg ? (msg.text || msg.caption || "") : "";
  if(!msg || !msgText || !msg.chat) return;
  var parsed = T.parseCommand(msgText);
  if(!parsed) return;
  if(T.mentionedOther(parsed.at, ctx.env.BOT_USERNAME)) return;
  var chat = msg.chat;
  var from = msg.from || {};
  if(!parsed.cmd){
    await ctx.tg.sendMessage({ chat: chat.id, text: "Команда невідома. Надішліть /start." });
    return;
  }
  if((parsed.cmd === "today" || parsed.cmd === "tom" || parsed.cmd === "summary" || parsed.cmd === "style" || parsed.cmd === "theme") && throttled(ctx, from.id)) return;
  var setting = parsed.cmd === "queue" || parsed.cmd === "quiet" || parsed.cmd === "place" || parsed.cmd === "style" || parsed.cmd === "theme" || parsed.cmd === "lead" || parsed.cmd === "start" || parsed.cmd === "stop";
  if(setting && !(await isGroupAdmin(ctx, chat, from))){
    await ctx.tg.sendMessage({ chat: chat.id, text: deny() });
    return;
  }
  if(parsed.cmd === "users" || parsed.cmd === "broadcast" || parsed.cmd === "debug" || parsed.cmd === "revoke" || parsed.cmd === "unrevoke" || parsed.cmd === "export" || parsed.cmd === "import" || parsed.cmd === "channel"){
    if(!isOwner(ctx.env, chat.id, from.id)){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Лише власник." });
      return;
    }
    if(parsed.cmd === "channel"){
      var answers = [];
      var targets = [];
      if(ctx.env.CHANNEL_ID) targets.push(["Telegram", postChannel]);
      if(viberOn(ctx)) targets.push(["Viber", postViber]);
      for(var ti = 0; ti < targets.length; ti++){
        try {
          var sent = await targets[ti][1](ctx, await scheduleOf(ctx), T.kyivParts(ctx.now || new Date()), true);
          answers.push(sent ? "🟢 " + targets[ti][0] + ": опубліковано " + sent : "❗️ " + targets[ti][0] + ": графіка ще немає.");
        } catch(e){ answers.push("❗️ " + targets[ti][0] + ": " + T.html(String(e && e.message || e).slice(0, 180))); }
      }
      await ctx.tg.sendMessage({ chat: chat.id, text: answers.join("\n") || "❗️ Канали не налаштовані.", markup: false });
      return;
    }
    if(parsed.cmd === "debug"){
      await ctx.tg.sendMessage({ chat: chat.id, text: await debugReport(ctx, chat.id), markup: false });
      return;
    }
    if(parsed.cmd === "export" || parsed.cmd === "import"){
      await handleTransfer(ctx, chat.id, parsed, msg);
      return;
    }
    if(parsed.cmd === "revoke" || parsed.cmd === "unrevoke"){
      var tid = String(parsed.arg || "").trim();
      var trow = /^-?\d+$/.test(tid) ? await loadChat(ctx.env, tid) : null;
      if(!trow){
        await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ /" + (parsed.cmd === "revoke" ? "vidkliuchyty" : "vidnovyty") + " ID_чату (ID дивіться в /users)", markup: false });
        return;
      }
      if(parsed.cmd === "revoke"){
        trow.status = "denied"; trow.approved = false; trow.blocked = true;
      } else {
        trow.status = "active"; trow.approved = true; trow.blocked = false;
      }
      await saveChat(ctx.env, tid, trow);
      await ctx.tg.sendMessage({ chat: tid, text: parsed.cmd === "revoke" ? "❗️ Доступ вимкнено власником." : "🟢 Доступ відновлено. Надішліть /start.", markup: false });
      await ctx.tg.sendMessage({ chat: chat.id, text: (parsed.cmd === "revoke" ? "🔴 Вимкнено: " : "🟢 Відновлено: ") + tid, markup: false });
      return;
    }
    if(parsed.cmd === "users"){
      var ids = await listChatIds(ctx.env);
      var rows = [];
      for(var i = 0; i < ids.length; i++){
        var item = await loadChat(ctx.env, ids[i]);
        if(item) rows.push(Object.assign({ id: ids[i] }, item));
      }
      await ctx.tg.sendMessage({ chat: chat.id, text: T.usersText(rows) });
      return;
    }
    if(!parsed.arg){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ /broadcast текст" });
      return;
    }
    await enqueueBroadcast(ctx, T.broadcastText(parsed.arg), chat.id);
    return;
  }
  if(parsed.cmd === "stop"){
    var stopped = await loadChat(ctx.env, chat.id);
    if(!stopped){
      await ctx.tg.sendMessage({ chat: chat.id, text: "Ви ще не підписані." });
      return;
    }
    stopped.status = "stopped";
    await saveChat(ctx.env, chat.id, stopped);
    await ctx.tg.sendMessage({ chat: chat.id, text: "Нагадування вимкнено. /start увімкне їх знову." });
    return;
  }
  if(parsed.cmd === "start"){
    var prior = await loadChat(ctx.env, chat.id);
    if(!prior && !isOwner(ctx.env, chat.id, from.id) && !(await newChatAllowed(ctx))){
      await ctx.tg.sendMessage({ chat: chat.id, text: "Сьогодні бот приймає багато нових користувачів і поки не встигає. Спробуйте, будь ласка, завтра.", markup: false });
      return;
    }
    var cur = prior || defaults(ctx.env);
    cur.type = chat.type;
    cur.title = chat.title || "";
    if(cur.blocked && !isOwner(ctx.env, chat.id, from.id)){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Доступ вимкнено власником.", markup: false });
      return;
    }
    if(from.first_name) cur.name = from.first_name;
    if(isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open" || cur.approved){
      cur.status = "active";
      cur.approved = true;
      if(isOwner(ctx.env, chat.id, from.id)) cur.owner = true;
      await saveChat(ctx.env, chat.id, cur);
      await ctx.tg.sendMessage({ chat: chat.id, text: startReply(cur, ctx.env, chat.id) });
      if(chat.type === "private") await ctx.tg.sendMessage({ chat: chat.id, text: T.bottomText(), markup: T.bottomKeyboard() });
      if(!cur.queueSet) await askQueue(ctx, chat.id, cur);
      return;
    }
    await requestAccess(ctx, chat, from);
    return;
  }
  if(!isOwner(ctx.env, chat.id, from.id) && accessMode(ctx.env) === "allowlist"){
    var known = await loadChat(ctx.env, chat.id);
    if(!known || !known.approved || !subscribed(known)){
      if(setting || parsed.cmd === "queue") await requestAccess(ctx, chat, from);
      else await ctx.tg.sendMessage({ chat: chat.id, text: known && known.status === "pending" ? T.accessAskText() : "Надішліть /start, щоб отримувати графік." });
      return;
    }
  }
  if(parsed.cmd === "lead"){
    var lrow = await loadChat(ctx.env, chat.id);
    if(lrow && lrow.blocked && !isOwner(ctx.env, chat.id, from.id)){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Доступ вимкнено власником.", markup: false });
      return;
    }
    if(!lrow && (isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open")) lrow = defaults(ctx.env);
    if(!lrow || !subscribed(lrow) && !isOwner(ctx.env, chat.id, from.id)){
      await requestAccess(ctx, chat, from);
      return;
    }
    if(isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open"){
      lrow.status = "active";
      lrow.approved = true;
    }
    var ln = parsed.arg ? parseInt(parsed.arg, 10) : 0;
    if(ln >= 5 && ln <= 180){
      lrow.lead = ln;
      await saveChat(ctx.env, chat.id, lrow);
      await ctx.tg.sendMessage({ chat: chat.id, text: T.leadPickText(ln, true), markup: T.leadKeyboard(ln) });
    } else {
      await saveChat(ctx.env, chat.id, lrow);
      var curLead = T.leadOf(lrow, T.leadMinutes(ctx.env.LEAD_MINUTES));
      await ctx.tg.sendMessage({ chat: chat.id, text: T.leadPickText(curLead), markup: T.leadKeyboard(curLead) });
    }
    return;
  }
  if(parsed.cmd === "style"){
    var srow = await loadChat(ctx.env, chat.id);
    if(srow && srow.blocked && !isOwner(ctx.env, chat.id, from.id)){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Доступ вимкнено власником.", markup: false });
      return;
    }
    if(!srow && (isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open")) srow = defaults(ctx.env);
    if(!srow || !subscribed(srow) && !isOwner(ctx.env, chat.id, from.id)){
      await requestAccess(ctx, chat, from);
      return;
    }
    if(isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open"){
      srow.status = "active";
      srow.approved = true;
    }
    var want = parsed.arg ? T.oneStyle(parsed.arg) : null;
    if(want){
      srow.style = want;
      await saveChat(ctx.env, chat.id, srow);
      await ctx.tg.sendMessage({ chat: chat.id, text: T.stylePickText(want, true, srow.theme), markup: T.styleKeyboard(want, srow.theme) });
      await sendPreview(ctx, chat.id, srow);
    } else {
      await saveChat(ctx.env, chat.id, srow);
      await ctx.tg.sendMessage({ chat: chat.id, text: T.stylePickText(srow.style || "strip", false, srow.theme), markup: T.styleKeyboard(srow.style || "strip", srow.theme) });
    }
    return;
  }
  if(parsed.cmd === "queue" || parsed.cmd === "quiet" || parsed.cmd === "place"){
    var row = await loadChat(ctx.env, chat.id);
    if(row && row.blocked && !isOwner(ctx.env, chat.id, from.id)){
      await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Доступ вимкнено власником.", markup: false });
      return;
    }
    if(!row && (isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open")) row = defaults(ctx.env);
    if(!row || !subscribed(row) && !isOwner(ctx.env, chat.id, from.id)){
      await requestAccess(ctx, chat, from);
      return;
    }
    if(isOwner(ctx.env, chat.id, from.id) || accessMode(ctx.env) === "open"){
      row.status = "active";
      row.approved = true;
    }
    if(parsed.cmd === "queue"){
      if(!parsed.arg){
        await saveChat(ctx.env, chat.id, row);
        await askQueue(ctx, chat.id, row);
        return;
      }
      var q = T.oneQueue(parsed.arg);
      if(!q){
        await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Оберіть одну чергу, наприклад /cherha 6.2\n" + T.QUEUES.join(" ") });
        return;
      }
      row.queue = q;
      row.queueSet = true;
    } else if(parsed.cmd === "quiet"){
      if(!parsed.arg){
        row.type = chat.type;
        await saveChat(ctx.env, chat.id, row);
        await ctx.tg.sendMessage({ chat: chat.id, text: T.quietPickText(T.quietOf(row)), markup: T.quietKeyboard(T.quietOf(row)) });
        return;
      }
      var spec = T.parseQuietSpec(parsed.arg);
      if(spec == null){
        await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ Надішліть /tykho 23-07 або /tykho вимк." });
        return;
      }
      row.quiet = spec;
      row.type = chat.type;
      await saveChat(ctx.env, chat.id, row);
      await ctx.tg.sendMessage({ chat: chat.id, text: T.quietText(spec) });
      return;
    } else {
      var place = T.parsePlace(parsed.arg);
      if(place == null){
        await ctx.tg.sendMessage({ chat: chat.id, text: "❗️ /misce dim — 🏠 дім, /misce robota — 🏢 робота." });
        return;
      }
      row.place = place;
    }
    row.type = chat.type;
    await saveChat(ctx.env, chat.id, row);
    await ctx.tg.sendMessage({ chat: chat.id, text: T.placeText(row.place, row.queue) });
    return;
  }
  var settings = await gate(ctx, chat, from);
  if(!settings) return;
  if(parsed.cmd === "now"){
    await ctx.tg.sendMessage({ chat: chat.id, text: await replyNow(ctx, chat.id, settings) });
    return;
  }
  if(parsed.cmd === "today" || parsed.cmd === "tom"){
    var kpDay = T.kyivParts(ctx.now || new Date());
    var dayKind = parsed.cmd === "tom" ? "tom" : "today";
    var dayDate = dayKind === "tom" ? T.shiftDate(kpDay.date, 1) : kpDay.date;
    var daySlots = T.daysForQueue(await scheduleOf(ctx), settings.queue)[dayDate] || null;
    await sendDayPhoto(ctx, chat.id, settings, dayKind, dayDate, daySlots, kpDay);
    return;
  }
  if(parsed.cmd === "summary"){
    await sendSummary(ctx, chat.id, settings);
    return;
  }
  if(parsed.cmd === "theme"){
    var wantTheme = T.oneTheme(parsed.arg);
    if(wantTheme){
      settings.theme = wantTheme;
      await saveChat(ctx.env, chat.id, settings);
    }
    var shown = settings.theme || "dark";
    await ctx.tg.sendMessage({ chat: chat.id, text: T.stylePickText(settings.style || "strip", !!wantTheme, shown), markup: T.styleKeyboard(settings.style || "strip", shown) });
    if(wantTheme) await sendPreview(ctx, chat.id, settings);
    return;
  }
  if(parsed.cmd === "settings"){
    await ctx.tg.sendMessage({ chat: chat.id, text: T.settingsText(settings.queue, settings.place), markup: T.settingsKeyboard() });
  }
}

async function enqueueBroadcast(ctx, text, ownerChat){
  var ids = await listChatIds(ctx.env);
  var active = [];
  for(var i = 0; i < ids.length; i++){
    var row = await loadChat(ctx.env, ids[i]);
    if(subscribed(row)) active.push(ids[i]);
  }
  var batch = batchSize(ctx.env);
  var now = active.slice(0, batch);
  var rest = active.slice(batch);
  for(var n = 0; n < now.length; n++){
    try { await ctx.tg.sendMessage({ chat: now[n], text: text, markup: false }); }
    catch(e){ console.log(now[n] + " " + (e.message || e)); }
  }
  if(rest.length) await ctx.env.CHATS.put("job:broadcast", JSON.stringify({ text: text, ids: rest }));
  else await ctx.env.CHATS.delete("job:broadcast");
  await ctx.tg.sendMessage({
    chat: ownerChat,
    text: "🟢 Надіслано " + now.length + (rest.length ? " · ще " + rest.length + " у черзі" : ""),
    markup: false
  });
}
function batchSize(env){
  var n = parseInt(env.BROADCAST_BATCH || env.IMAGE_BATCH || "20", 10);
  if(!n || n < 1) return 20;
  return Math.min(n, 25);
}
async function drainBroadcast(ctx){
  var raw = await ctx.env.CHATS.get("job:broadcast");
  if(!raw) return;
  var job = JSON.parse(raw);
  var ids = job.ids || [];
  var take = ids.slice(0, batchSize(ctx.env));
  var rest = ids.slice(take.length);
  for(var i = 0; i < take.length; i++){
    var row = await loadChat(ctx.env, take[i]);
    if(!subscribed(row)) continue;
    try { await ctx.tg.sendMessage({ chat: take[i], text: job.text, markup: false, silent: true }); }
    catch(e){ console.log(take[i] + " " + (e.message || e)); }
  }
  if(rest.length) await ctx.env.CHATS.put("job:broadcast", JSON.stringify({ text: job.text, ids: rest }));
  else await ctx.env.CHATS.delete("job:broadcast");
}

/**
 * Спільний стан cron (позначки «вже надіслано», відбитки історії черг, курсор картинок) лежить у meta:cron.
 * Його читаємо раз на запуск і пишемо раз наприкінці, а не окремим ключем KV на кожне нагадування.
 */
function cronStateFrom(raw, kyivDate){
  var st = raw && typeof raw === "object" ? raw : {};
  var keep = T.shiftDate(kyivDate, -1);
  var sent = {};
  Object.keys(st.sent || {}).forEach(function(k){ if(String(st.sent[k]) >= keep) sent[k] = st.sent[k]; });
  return { sent: sent, hist: Object.assign({}, st.hist || {}), cursor: typeof st.cursor === "string" ? st.cursor : null, dirty: false };
}
async function seen(ctx, key){
  var st = ctx.cronState;
  if(st && st.sent[key.slice(5)]) return true;
  // позначки старого формату (окремі ключі sent:*) живуть ще до 4 діб після оновлення
  return !!(await ctx.env.CHATS.get(key));
}
async function mark(ctx, key, kp){
  var st = ctx.cronState;
  if(st){ st.sent[key.slice(5)] = kp.date; st.dirty = true; return; }
  await ctx.env.CHATS.put(key, "1", { expirationTtl: 4 * 86400 });
}
/** Історія годин за день однакова для всіх чатів черги, тож пишемо її раз на чергу: hist:q:черга:дата. */
async function saveQueueHist(ctx, queue, date, hours){
  var st = ctx.cronState;
  if(!st) return;
  var cur = JSON.stringify(hours);
  var histMark = date + "|" + T.shortHash(cur);
  if(st.hist[queue] === histMark) return;
  await ctx.env.CHATS.put("hist:q:" + queue + ":" + date, cur, { expirationTtl: 21 * 86400 });
  st.hist[queue] = histMark;
  st.dirty = true;
}
async function loadWeekHist(env, chatId, queue, date){
  var hist = {};
  for(var i = 6; i >= 0; i--){
    var iso = T.shiftDate(date, -i);
    var raw = await env.CHATS.get("hist:q:" + queue + ":" + iso);
    if(!raw) raw = await env.CHATS.get("hist:" + chatId + ":" + iso); // старий формат, до 21 доби
    if(raw){ try { hist[iso] = JSON.parse(raw); } catch(e){} }
  }
  return hist;
}

async function syncPhoto(ctx, chatId, settings, kind, date, slots, kp){
  var env = ctx.env;
  var snapKey = "snap:" + chatId + ":" + date + ":" + kind;
  var raw = await env.CHATS.get(snapKey);
  var snap = raw ? JSON.parse(raw) : null;
  var hash = JSON.stringify(slots);
  var nowMs = (ctx.now || new Date()).getTime();
  var png = async function(){ return renderScheduleCardPng(await cardOptsFor(ctx, kind, date, slots, kp, settings)); };
  if(!snap){
    var nowMin = kp.h * 60 + kp.m;
    var dailyAt = T.dailyAtMinutes(env.SEND_DAILY_AT || "07:00");
    if(kind === "today" && nowMin < dailyAt) return 0;
    var cap0 = kind === "tom" ? T.captionTomorrow(settings.queue, settings.place) : T.captionToday(settings.queue, settings.place);
    if(kind === "today") cap0 += warnFor(await scheduleOf(ctx), kp);
    var id = await ctx.tg.sendPhoto({ chat: chatId, png: await png(), caption: T.withSite(cap0) });
    await env.CHATS.put(snapKey, JSON.stringify({ message_id: id, hash: hash, slots: slots }), { expirationTtl: 4 * 86400 });
    return 1;
  }
  // час першої появи зміни лежить у самому snap (since): без окремого ключа pend:*, який треба було читати щозапуску
  if(snap.hash === hash){
    if(snap.since){ delete snap.since; await env.CHATS.put(snapKey, JSON.stringify(snap), { expirationTtl: 4 * 86400 }); }
    return 0;
  }
  if(!snap.since || nowMs - snap.since < T.DEBOUNCE_MS){
    if(!snap.since){ snap.since = nowMs; await env.CHATS.put(snapKey, JSON.stringify(snap), { expirationTtl: 4 * 86400 }); }
    return 0;
  }
  var notes = T.diffSlots(snap.slots, slots);
  var text = T.changeText(settings.queue, notes, slots, kp, settings.place, date);
  if(kind === "today") text += warnFor(await scheduleOf(ctx), kp);
  var soon = T.changeAffectsSoon(snap.slots, slots, date, kp);
  await ctx.tg.sendMessage({ chat: chatId, text: text, silent: !soon });
  var caption = T.withSite(text);
  var mid = snap.message_id;
  try {
    var pic = await png();
    var edited = await ctx.tg.editPhoto({ chat: chatId, message_id: snap.message_id, png: pic, caption: caption });
    if(edited == null) mid = await ctx.tg.sendPhoto({ chat: chatId, png: pic, caption: caption, silent: true });
    else mid = edited;
  } catch(e){
    await env.CHATS.put("meta:cron-error", String(e && e.message || e).slice(0, 180));
  }
  await env.CHATS.put(snapKey, JSON.stringify({ message_id: mid, hash: hash, slots: slots }), { expirationTtl: 4 * 86400 });
  return 1;
}

async function debugReport(ctx, chatId){
  var env = ctx.env;
  var meta = {};
  try { meta = JSON.parse(await env.CHATS.get("meta:cron") || "{}"); } catch(e){ meta = {}; }
  var row = await loadChat(env, chatId);
  var kp = T.kyivParts(ctx.now || new Date());
  var snapRaw = row ? await env.CHATS.get("snap:" + chatId + ":" + kp.date + ":today") : null;
  var snap = null;
  try { snap = snapRaw ? JSON.parse(snapRaw) : null; } catch(e){ snap = null; }
  var pend = snap && snap.since ? { since: snap.since } : null;
  var err = await env.CHATS.get("meta:cron-error");
  return T.debugText({
    at: meta.at,
    source: meta.source,
    lastUpdated: meta.lastUpdated,
    queue: row && row.queue,
    subscribed: subscribed(row),
    hash: meta.hash,
    notified: snap && snap.hash ? T.shortHash(snap.hash) : "ще не було",
    pendingSince: pend && pend.since,
    error: err || meta.error,
    usage: meta.usage
  });
}
function budgeted(ctx, max){
  var b = { n: 0, max: max, r: 0, w: 0, d: 0, l: 0, wp: {} };
  var kv = ctx.env.CHATS;
  var wrapped = {
    get: function(k, o){ b.n++; b.r++; return kv.get(k, o); },
    put: function(k, v, o){ b.n++; b.w++; var pre = String(k).split(":")[0].slice(0, 12); b.wp[pre] = (b.wp[pre] || 0) + 1; return kv.put(k, v, o); },
    delete: function(k){ b.n++; b.d++; return kv.delete(k); },
    list: function(o){ b.n++; b.l++; return kv.list(o); }
  };
  var tg = {};
  Object.keys(ctx.tg).forEach(function(k){
    var f = ctx.tg[k];
    tg[k] = typeof f === "function" ? function(){ b.n++; return f.apply(ctx.tg, arguments); } : f;
  });
  var viber = ctx.viber && function(method, body){ b.n++; return ctx.viber(method, body); };
  return { b: b, ctx: Object.assign({}, ctx, { env: Object.assign({}, ctx.env, { CHATS: wrapped }), tg: tg, viber: viber }) };
}
async function alertOwner(ctx, key, ttl, text){
  var owner = adminId(ctx.env);
  if(!owner || !ctx.env.CHATS) return;
  try {
    if(await ctx.env.CHATS.get(key)) return;
    await ctx.env.CHATS.put(key, "1", { expirationTtl: ttl });
    await ctx.tg.sendMessage({ chat: owner, text: text, markup: false });
  } catch(e){}
}
/** Пост із графіком усіх черг: новий графік або зміна. Telegram і Viber мають окремі записи в KV, тож збій одного не повторює пости в іншому. */
function channelCard(env, all, date, encode){
  return renderScheduleCardPng({
    style: "matrix", theme: env.CHANNEL_THEME || "dark", all: all, queue: "",
    date: T.weekdayName(date) + " " + T.shortDate(date) + "." + date.slice(0, 4), slots: [], nowFrac: null, encode: encode
  });
}
async function publishSchedule(ctx, json, kp, force, prefix, send){
  var env = ctx.env;
  var nowMs = (ctx.now || new Date()).getTime(), nowMin = kp.h * 60 + kp.m, posted = 0;
  var dates = [["today", kp.date], ["tom", T.shiftDate(kp.date, 1)]];
  for(var i = 0; i < dates.length; i++){
    var kind = dates[i][0], date = dates[i][1], all = {};
    T.QUEUES.forEach(function(q){ var d = T.daysForQueue(json, q)[date]; if(d) all[q] = d; });
    if(Object.keys(all).length < T.QUEUES.length) continue; // неповний графік не публікуємо
    var key = prefix + ":" + date, hash = JSON.stringify(all);
    var raw = await env.CHATS.get(key), rec = raw ? JSON.parse(raw) : null;
    var changed = null;
    if(rec && !force){
      if(rec.hash === hash){
        if(rec.since){ delete rec.since; await env.CHATS.put(key, JSON.stringify(rec), { expirationTtl: 4 * 86400 }); }
        continue;
      }
      if(!rec.since || nowMs - rec.since < T.DEBOUNCE_MS){ // чекаємо, доки зміна встоїться
        if(!rec.since){ rec.since = nowMs; await env.CHATS.put(key, JSON.stringify(rec), { expirationTtl: 4 * 86400 }); }
        continue;
      }
      var old = JSON.parse(rec.hash);
      changed = T.QUEUES.filter(function(q){ return JSON.stringify(old[q]) !== JSON.stringify(all[q]); });
    } else if(!force && kind === "today" && nowMin < T.dailyAtMinutes(env.SEND_DAILY_AT || "07:00")) continue;
    await send(kind, date, changed, all);
    await env.CHATS.put(key, JSON.stringify({ hash: hash }), { expirationTtl: 4 * 86400 });
    posted++;
  }
  return posted;
}
async function postChannel(ctx, json, kp, force){
  var env = ctx.env, channel = String(env.CHANNEL_ID || "");
  if(!channel) return 0;
  return publishSchedule(ctx, json, kp, force, "chan", async function(kind, date, changed, all){
    var links = [{ text: "Відкрити сайт", url: "https://bezeza.github.io/svitlo" }];
    if(env.BOT_USERNAME) links.unshift({ text: "Моя черга в боті", url: "https://t.me/" + env.BOT_USERNAME });
    await ctx.tg.sendPhoto({
      chat: channel, png: await channelCard(env, all, date), caption: T.channelCaption(kind, date, changed, env.BOT_USERNAME) + (kind === "today" ? warnFor(json, kp) : ""),
      markup: { inline_keyboard: [links] }, silent: kp.h >= 22 || kp.h < 7
    });
  });
}
function viberOn(ctx){ return !!(ctx.viber && ctx.env.WORKER_URL); }
async function postViber(ctx, json, kp, force){
  var env = ctx.env;
  if(!viberOn(ctx)) return 0;
  return publishSchedule(ctx, json, kp, force, "vchan", async function(kind, date, changed, all){
    var jpeg = await channelCard(env, all, date, encodeJpeg);
    // Viber забирає картинку за посиланням, тому вона тиждень лежить у KV
    var name = date + "-" + await shortId(jpeg) + ".jpeg";
    await env.CHATS.put("vimg:" + name, jpeg, { expirationTtl: 7 * 86400 });
    await sendViberPicture(ctx.viber, String(env.WORKER_URL).replace(/\/$/, "") + "/img/" + name, T.viberCaption(kind, date, changed, env.BOT_USERNAME) + (kind === "today" ? warnFor(json, kp) : ""));
  });
}
export async function runCron(ctx0){
  var max = parseInt((ctx0.env && ctx0.env.SUBREQ_BUDGET) || "38", 10) || 38;
  var bg = ctx0.env && ctx0.env.CHATS ? budgeted(ctx0, max) : { b: { n: 0, max: max }, ctx: ctx0 };
  var ctx = bg.ctx;
  var env = ctx.env;
  if(!env.CHATS) return;
  var meta = { at: Date.now(), phase: "start" };
  // лічильник операцій KV за добу (UTC, як у Cloudflare) лежить у тому ж meta:cron: без додаткових записів
  var day = new Date(meta.at).toISOString().slice(0, 10);
  var usage = { day: day, r: 0, w: 0, d: 0, l: 0 };
  var prevMeta = {};
  try {
    prevMeta = JSON.parse(await env.CHATS.get("meta:cron") || "{}");
    if(prevMeta.usage && prevMeta.usage.day === day) usage = prevMeta.usage;
  } catch(e){}
  var base = { r: bg.b.r, w: bg.b.w, d: bg.b.d, l: bg.b.l, wp: Object.assign({}, bg.b.wp) };
  var state = cronStateFrom(prevMeta.state, T.kyivParts(ctx.now || new Date()).date);
  ctx.cronState = state;
  var last = { phase: prevMeta.phase, at: prevMeta.at || 0, day: prevMeta.usage && prevMeta.usage.day, w: bg.b.w };
  // Один запис meta:cron разом зі станом. +1 у лічильнику: цей самий запис.
  async function flush(){
    meta.finished = Date.now();
    meta.usage = {
      day: day,
      r: usage.r + bg.b.r - base.r,
      w: usage.w + bg.b.w - base.w + 1,
      d: usage.d + bg.b.d - base.d,
      l: usage.l + bg.b.l - base.l,
      p: Object.assign({}, usage.p) // записи за типами ключів (chat, snap, pend, hist, ...)
    };
    Object.keys(bg.b.wp).forEach(function(k){ meta.usage.p[k] = (meta.usage.p[k] || 0) + bg.b.wp[k] - (base.wp[k] || 0); });
    meta.usage.p.meta = (meta.usage.p.meta || 0) + 1;
    meta.state = { sent: state.sent, hist: state.hist, cursor: state.cursor };
    try {
      await env.CHATS.put("meta:cron", JSON.stringify(meta));
      state.dirty = false;
      last = { phase: meta.phase, at: meta.at, day: day, w: bg.b.w };
    } catch(e){}
  }
  try {
  await ensureOwner(env);
  await drainBroadcast(ctx);
  var now = ctx.now || new Date();
  var kp = T.kyivParts(now);
  var json = ctx.schedule;
  if(!json){ json = ctx.schedule = await T.loadSchedule(); bg.b.n += T.DATA_URLS.length + 1; }
  meta.source = json && json._source;
  meta.lastUpdated = json && json.lastUpdated;
  var updMs = json && json.lastUpdated ? Date.parse(json.lastUpdated) : NaN;
  var staleH = parseFloat(env.STALE_HOURS || "18") || 18;
  if(isFinite(updMs) && (now.getTime() - updMs) / 3600000 > staleH){
    var ageH = Math.round((now.getTime() - updMs) / 3600000);
    await alertOwner(ctx, "alert:stale", 12 * 3600, "⚠️ Дані графіка не оновлювались " + ageH + " год (джерело " + (json._source || "—") + ", оновлено " + json.lastUpdated + "). Бот працює з останніми відомими даними.");
  }
  var lead = T.leadMinutes(env.LEAD_MINUTES);
  var summaryAt = T.dailyAtMinutes(env.SUMMARY_AT || "23:30");
  var weeklyAt = T.dailyAtMinutes(env.WEEKLY_AT || "18:30");
  var urgentOk = env.QUIET_URGENT !== "0";
  try { await postChannel(ctx, json, kp, false); }
  catch(e){ await alertOwner(ctx, "alert:channel", 6 * 3600, "⚠️ Не вдалося опублікувати графік у канал: " + String(e && e.message || e).slice(0, 180)); }
  var listed = await listChats(env);
  var ids = listed.ids;
  ctx.chatMeta = listed.meta;
  // курсор картинок тепер у стані; старий ключ cron:image-cursor читаємо лише до першого запису стану
  if(state.cursor === null) state.cursor = await env.CHATS.get("cron:image-cursor") || "";
  var start = state.cursor;
  var startIdx = 0;
  for(var s = 0; s < ids.length; s++) if(ids[s] > start){ startIdx = s; break; }
  var order = ids.slice(startIdx).concat(ids.slice(0, startIdx));
  var budget = parseInt(env.IMAGE_BATCH || "2", 10);
  if(!budget || budget < 1) budget = 8;
  var left = budget;
  var cursorAt = start;
  var skipped = 0;
  for(var n = 0; n < order.length; n++){
    if(bg.b.n >= bg.b.max){
      cursorAt = n > 0 ? order[n - 1] : start;
      skipped = order.length - n;
      break;
    }
    var offer = left;
    try {
      var used = await cronChat(ctx, order[n], json, kp, now, lead, summaryAt, weeklyAt, urgentOk, offer);
      left -= used;
      if(offer > 0) cursorAt = order[n];
    } catch(e){ console.log(order[n] + " " + (e.message || e)); }
    if(left <= 0){
      for(var m = n + 1; m < order.length; m++){
        if(bg.b.n >= bg.b.max){
          cursorAt = order[m - 1];
          skipped = order.length - m;
          break;
        }
        try { await cronChat(ctx, order[m], json, kp, now, lead, summaryAt, weeklyAt, urgentOk, 0); }
        catch(err){ console.log(order[m] + " " + (err.message || err)); }
      }
      break;
    }
  }
  if(order.length && cursorAt !== start){ state.cursor = cursorAt; state.dirty = true; } // без зайвого запису, коли курсор не зсунувся
  var owner = adminId(env);
  var ownerRow = owner ? await loadChat(env, owner) : null;
  if(ownerRow && ownerRow.queue){
    var odays = T.daysForQueue(json, ownerRow.queue);
    meta.hash = T.shortHash(JSON.stringify(odays[kp.date]||[])+"|"+JSON.stringify(odays[T.shiftDate(kp.date,1)]||[]));
    meta.queue = ownerRow.queue;
  }
  meta.phase = "ok";
  meta.requests = bg.b.n;
  if(skipped) meta.skipped = skipped;
  // позначки «надіслано» зберігаємо ще до важкого кодування JPEG, щоб обрив запуску не дав повторних нагадувань
  if(state.dirty) await flush();
  // Viber наприкінці: кодування JPEG найважче для процесора, тож нагадування вже мають бути надіслані
  try { await postViber(ctx, json, kp, false); }
  catch(e){ await alertOwner(ctx, "alert:viber", 6 * 3600, "⚠️ Не вдалося опублікувати графік у Viber: " + T.html(String(e && e.message || e).slice(0, 180))); }
  } catch(err){
    meta.phase = "error";
    meta.error = String(err && err.message || err).slice(0, 180);
    await alertOwner(ctx, "alert:error", 3600, "⚠️ Помилка перевірки графіка: " + meta.error);
  }
  // meta:cron пишемо лише тоді, коли після останнього запису щось записано в KV, змінився стан чи фаза, минуло 30 хв або новий день.
  // Порожній запуск нічого не додає до лічильника, тож точність не втрачається, а записів за добу менше.
  var due = bg.b.w > last.w || state.dirty || meta.phase !== last.phase || meta.at - last.at >= 30 * 60 * 1000 || last.day !== day;
  if(due) await flush();
  else if(!meta.usage) meta.usage = { day: day, w: usage.w + bg.b.w - base.w };
  if(meta.usage && meta.usage.w >= 800) await alertOwner(ctx, "alert:kv:" + day, 86400, "⚠️ Записів у KV за добу вже " + meta.usage.w + " з 1000. Нові налаштування можуть перестати зберігатись.");
}

async function cronChat(ctx, id, json, kp, now, lead, summaryAt, weeklyAt, urgentOk, imageBudget){
  var md = ctx.chatMeta && ctx.chatMeta[id];
  var settings = md ? Object.assign({}, md) : await loadChat(ctx.env, id);
  if(!settings || !settings.queue || !subscribed(settings)) return 0;
  // старі рядки без метаданих: один раз переписуємо (не більше 5 за запуск), далі читання на чат не потрібне
  if(!md && ctx.chatMeta && (ctx.migrateLeft = (ctx.migrateLeft == null ? 5 : ctx.migrateLeft)) > 0 && chatMeta(settings)){
    ctx.migrateLeft--;
    await saveChat(ctx.env, id, settings);
  }
  settings.messages = settings.messages || {};
  var days = T.daysForQueue(json, settings.queue);
  var today = days[kp.date] || null;
  var tomDate = T.shiftDate(kp.date, 1);
  var tom = days[tomDate] || null;
  var used = 0;
  if(today){
    await saveQueueHist(ctx, settings.queue, kp.date, T.hoursOf(today));
    if(imageBudget > used) used += await syncPhoto(ctx, id, settings, "today", kp.date, today, kp);
  }
  if(tom && imageBudget > used) used += await syncPhoto(ctx, id, settings, "tom", tomDate, tom, kp);
  if(today){
    var evs = T.eventsFor(today, tom, kp.date);
    var seq = today.concat(tom || []);
    for(var i = 0; i < evs.length; i++){
      var ev = evs[i];
      var ms = T.eventMs(ev.date, ev.slot, kp, now.getTime());
      var sid = "sent:" + id + ":" + ev.kind + "|" + ev.date + "|" + T.hhmm(ev.slot);
      var hit = ev.kind === "out" ? T.inWarnWindow(now.getTime(), ms, T.leadOf(settings, lead)) : T.inBackWindow(now.getTime(), ms);
      if(!hit) continue; // спершу дешева перевірка вікна, і лише потім читання «вже надіслано»
      if(await seen(ctx, sid)) continue;
      var quiet = T.inQuiet(kp, T.quietOf(settings));
      var soon = ev.kind === "out" && (ms - now.getTime()) <= 30 * 60 * 1000;
      var silent = quiet && !(soon && urgentOk);
      var mins = Math.max(1, Math.round((ms - now.getTime()) / 60000));
      var text = T.reminderText(ev, seq, mins, settings.queue, settings.place) + warnFor(json, kp);
      if(silent) text += "\n🌙 без звуку";
      await ctx.tg.sendMessage({ chat: id, text: text, silent: silent });
      await mark(ctx, sid, kp);
    }
  }
  if(today && T.inClockWindow(kp, summaryAt, 40)){
    var sumId = "sent:" + id + ":sum|" + kp.date;
    if(!(await seen(ctx, sumId))){
      await ctx.tg.sendMessage({
        chat: id,
        text: T.summaryText(settings.queue, T.hoursOf(today), settings.place),
        silent: T.inQuiet(kp, T.quietOf(settings))
      });
      await mark(ctx, sumId, kp);
    }
  }
  if(today && imageBudget > used && T.weekdayKyiv(now) === "Sun" && T.inClockWindow(kp, weeklyAt, 40)){
    var wid = "sent:" + id + ":week|" + kp.date;
    if(!(await seen(ctx, wid))){
      var hist = await loadWeekHist(ctx.env, id, settings.queue, kp.date);
      var png = await renderWeekChartPng({ days: T.weekDays(hist, T.hoursOf(today), kp.date), queue: settings.queue, theme: settings.theme });
      await ctx.tg.sendPhoto({
        chat: id,
        png: png,
        caption: T.withSite(T.captionWeek(settings.queue, settings.place)),
        silent: T.inQuiet(kp, T.quietOf(settings))
      });
      await mark(ctx, wid, kp);
      used++;
    }
  }
  return used;
}

export async function handleRequest(req, env, deps){
  var url = new URL(req.url);
  if(req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")){
    return new Response("ok");
  }
  var img = req.method === "GET" && url.pathname.match(/^\/img\/(\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.jpeg)$/);
  if(img){
    var data = env.CHATS && await env.CHATS.get("vimg:" + img[1], { type: "arrayBuffer" });
    if(!data) return new Response("not found", { status: 404 });
    return new Response(data, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=604800" } });
  }
  if(req.method !== "POST") return new Response("method", { status: 405 });
  // Viber вимагає вебхук, щоб дозволити пости; події нам не потрібні, тіло не читаємо
  if(url.pathname === "/viber") return new Response("ok");
  var secret = env.WEBHOOK_SECRET || "";
  if(!secret || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret){
    return new Response("unauthorized", { status: 401 });
  }
  var update;
  try { update = await req.json(); }
  catch(e){ return new Response("bad json", { status: 400 }); }
  var ctx = {
    env: env,
    tg: (deps && deps.tg) || telegramApi(env.TELEGRAM_BOT_TOKEN || "", createPacer(20)),
    viber: (deps && deps.viber) || viberApi(env.VIBER_TOKEN),
    now: deps && deps.now,
    schedule: deps && deps.schedule
  };
  await handleUpdate(update, ctx);
  return new Response("ok");
}

export default {
  fetch: function(req, env){ return handleRequest(req, env); },
  scheduled: function(event, env, ctx){
    var run = runCron({ env: env, tg: telegramApi(env.TELEGRAM_BOT_TOKEN || "", createPacer(20)), viber: viberApi(env.VIBER_TOKEN) });
    if(ctx && ctx.waitUntil) ctx.waitUntil(run);
    return run;
  }
};
