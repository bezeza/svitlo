import assert from "assert";
import * as T from "../../scripts/svitlo-text.js";
import { handleRequest, handleUpdate, runCron } from "./index.mjs";
import { renderWeekChartPng } from "./chart.mjs";
import { renderScheduleCardPng } from "./card.mjs";

function memoryKv(){
  var m = new Map(), md = new Map();
  return {
    async get(k){ return m.has(k) ? m.get(k) : null; },
    async put(k, v, o){ m.set(k, v instanceof Uint8Array ? v : String(v)); if(o && o.metadata) md.set(k, JSON.parse(JSON.stringify(o.metadata))); else md.delete(k); },
    async delete(k){ m.delete(k); md.delete(k); },
    async list(opts){
      var prefix = (opts && opts.prefix) || "";
      var keys = [...m.keys()].filter(function(name){ return name.startsWith(prefix); }).map(function(name){ return md.has(name) ? { name: name, metadata: md.get(name) } : { name: name }; });
      return { keys: keys, list_complete: true };
    },
    dump: m
  };
}
function api(){
  var calls = [];
  var files = {};
  var seq = 1;
  return {
    calls: calls,
    files: files,
    async sendMessage(p){ calls.push(["send", p]); return seq++; },
    async editMessage(p){ calls.push(["edit", p]); return p.message_id; },
    async sendPhoto(p){ calls.push(["photo", p]); return seq++; },
    async editPhoto(p){ calls.push(["edit", p]); return p.message_id; },
    async sendDocument(p){ calls.push(["doc", p]); return seq++; },
    async downloadFile(id){ return files[id]; },
    async answerCallback(p){ calls.push(["ack", p]); },
    async getChatMember(p){ calls.push(["member", p]); return p.user === 7 ? "administrator" : "member"; }
  };
}
function schedule(){
  var g = {};
  for(var h = 1; h <= 24; h++) g[String(h)] = "yes";
  g["21"] = "no";
  g["22"] = "mfirst";
  var data = {};
  var ts = String(Math.floor(Date.parse("2026-11-30T10:00:00Z") / 1000));
  var ts2 = String(Math.floor(Date.parse("2026-12-01T10:00:00Z") / 1000));
  data[ts] = {}; data[ts2] = {};
  T.QUEUES.forEach(function(q){ data[ts]["GPV"+q] = g; data[ts2]["GPV"+q] = g; });
  return { lastUpdated: "2026-11-30T12:00:00Z", _source: "yaroslav2901", fact: { data: data } };
}

var now = new Date("2026-11-30T17:35:00Z");
var kv = memoryKv();
var tg = api();
var env = { CHATS: kv, WEBHOOK_SECRET: "sekret", DEFAULT_QUEUE: "6.2", BOT_USERNAME: "SvitloBot", ADMIN_CHAT_ID: "5" };
var ctx = { env: env, tg: tg, now: now, schedule: schedule() };

var denied = await handleRequest(new Request("https://bot.example/webhook", {
  method: "POST",
  headers: { "X-Telegram-Bot-Api-Secret-Token": "nope" },
  body: "{}"
}), env);
assert.strictEqual(denied.status, 401);
var health = await handleRequest(new Request("https://bot.example/health"), env);
assert.strictEqual(await health.text(), "ok");

await handleUpdate({
  message: { text: "/tykho 23-07", chat: { id: 5, type: "private" }, from: { id: 1 } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).quiet, "23:00-07:00");
assert.ok(tg.calls.some(function(c){ return c[0]==="send" && c[1].text.indexOf("🌙") === 0; }));

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/cherha 3.1", chat: { id: -100, type: "supergroup" }, from: { id: 2 } }
}, ctx);
assert.ok(!kv.dump.has("chat:-100"));
var deniedSend = tg.calls.find(function(c){ return c[0]==="send"; });
assert.ok(deniedSend && deniedSend[1].text.indexOf("❗️") === 0);

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/cherha 3.1", chat: { id: -100, type: "supergroup" }, from: { id: 7 } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:-100")).status, "pending");
assert.ok(!JSON.parse(kv.dump.get("chat:-100")).approved);
var ask = tg.calls.find(function(c){ return c[0]==="send" && String(c[1].chat)==="5" && c[1].markup; });
assert.ok(ask && ask[1].markup.inline_keyboard[0][0].callback_data === "access:ok:-100");
tg.calls.length = 0;
await handleUpdate({
  callback_query: { id: "ok1", data: "access:ok:-100", from: { id: 5 }, message: { chat: { id: 5, type: "private" } } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:-100")).status, "active");
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/cherha 3.1", chat: { id: -100, type: "supergroup" }, from: { id: 7 } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:-100")).queue, "3.1");

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/zaraz", chat: { id: 5, type: "private" }, from: { id: 1 } }
}, ctx);
var zaraz = tg.calls[0][1].text;
assert.ok(zaraz.indexOf("🟢") >= 0, zaraz);
assert.ok(zaraz.indexOf("⏳") >= 0, zaraz);
assert.ok(zaraz.indexOf("📍 Черга 6.2") >= 0, zaraz);

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/zavtra@SvitloBot", chat: { id: 5, type: "private" }, from: { id: 1 } }
}, ctx);
assert.strictEqual(tg.calls[0][0], "photo");
assert.ok(tg.calls[0][1].caption.indexOf("🆕") === 0);
assert.ok(tg.calls[0][1].caption.indexOf("bezeza.github.io/svitlo") > 0);

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/zavtra@OtherBot", chat: { id: 5, type: "private" }, from: { id: 1 } }
}, ctx);
assert.strictEqual(tg.calls.length, 0);

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/pidsumok", chat: { id: 5, type: "private" }, from: { id: 1 } }
}, ctx);
assert.ok(tg.calls.some(function(c){ return c[0]==="send" && c[1].text.indexOf("📊") === 0; }));
assert.ok(tg.calls.some(function(c){ return c[0]==="photo" && c[1].caption.indexOf("📈") === 0 && c[1].caption.indexOf("bezeza.github.io/svitlo") > 0; }));

var png = await renderWeekChartPng({
  queue: "6.2",
  days: [
    { name:"пн", hours:4, label:"4" },
    { name:"вт", hours:9, label:"9" },
    { name:"ср", hours:8, label:"8" },
    { name:"чт", hours:6, label:"6" },
    { name:"пт", hours:9.5, label:"9,5" },
    { name:"сб", hours:3, label:"3" },
    { name:"нд", hours:0, label:"0" }
  ]
});
assert.strictEqual(png[0], 137);
assert.strictEqual(String.fromCharCode(png[1], png[2], png[3]), "PNG");

var T2dbg = function(u){ return T.debugText({ usage: u }); };
var cronKv = memoryKv();
var cronTg = api();
var cronEnv = { CHATS: cronKv, SEND_DAILY_AT: "07:00", SUMMARY_AT: "23:30", WEEKLY_AT: "18:30", LEAD_MINUTES: "30" };
await cronKv.put("chat:5", JSON.stringify({ queue:"6.2", quiet:"23:00-07:00", place:"home", messages:{} }));
var allOn = Array(48).fill("on");
await cronKv.put("snap:5:2026-11-30:today", JSON.stringify({ message_id: 42, hash: JSON.stringify(allOn), slots: allOn }));
var cronCtx = { env: cronEnv, tg: cronTg, now: now, schedule: schedule() };
await runCron(cronCtx);
assert.ok(!cronTg.calls.some(function(c){ return c[0]==="edit"; }), "debounce holds the first sighting");
assert.ok(JSON.parse(cronKv.dump.get("snap:5:2026-11-30:today")).since, "зміну запамʼятано в snap");
cronTg.calls.length = 0;
cronCtx.now = new Date(now.getTime() + 11 * 60 * 1000);
await runCron(cronCtx);
// лічильник KV: два запуски за ту саму добу накопичуються в meta:cron
var us = JSON.parse(cronKv.dump.get("meta:cron")).usage;
assert.strictEqual(us.day, new Date().toISOString().slice(0, 10));
assert.ok(us.w >= 4 && us.r > 0, "лічильник KV: " + JSON.stringify(us));
console.log("KV за 2 запуски:", JSON.stringify(us));
assert.ok(us.p && us.p.snap > 0 && us.p.meta > 0, "розбивка за типами: " + JSON.stringify(us.p));
assert.ok((us.p.chat || 0) <= 1, "рядок чату переписано щонайбільше раз (додати метадані): " + JSON.stringify(us.p));
assert.ok(T.debugText({ usage: us }).indexOf("Записи за типами") >= 0);
assert.ok(T2dbg(us).indexOf("записів " + us.w + " з 1000") >= 0, "debug показує лічильник");
// запуск без змін не пише в KV взагалі: meta:cron лишається як був (пише лише, коли щось змінилось або минуло 30 хв)
cronCtx.now = new Date(now.getTime() + 12 * 60 * 1000);
await runCron(cronCtx);
await runCron(cronCtx);
var us2 = JSON.parse(cronKv.dump.get("meta:cron")).usage;
await runCron(cronCtx);
var us3 = JSON.parse(cronKv.dump.get("meta:cron")).usage;
assert.strictEqual(us3.w - us2.w, 0, "порожній запуск не пише в KV, а було " + (us3.w - us2.w));
assert.strictEqual(us3.p.meta, us2.p.meta, "meta:cron не переписується без потреби");
cronCtx.now = new Date(now.getTime() + 11 * 60 * 1000);
var edit = cronTg.calls.find(function(c){ return c[0]==="edit"; });
assert.ok(edit, "edit after 10 minutes");
assert.ok(edit[1].caption.indexOf("⚡️") === 0, edit[1].caption);
assert.ok(edit[1].caption.indexOf("❗️") >= 0);
assert.ok(edit[1].caption.indexOf("bezeza.github.io/svitlo") > 0);
var extra = cronTg.calls.find(function(c){ return c[0]==="send" && c[1].text && c[1].text.indexOf("⚡️") === 0; });
assert.ok(extra, "a change sends a new message after the debounce");
assert.strictEqual(extra[1].silent, false);
assert.ok(extra[1].text.indexOf("bezeza.github.io") < 0);
var meta = JSON.parse(cronKv.dump.get("meta:cron"));
assert.ok(meta.at && meta.phase === "ok" && meta.source);

tg.calls.length = 0;
await handleUpdate({
  message: { text: "/start", chat: { id: 9, type: "private" }, from: { id: 9, first_name: "Оля" } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:9")).status, "pending");
assert.ok(tg.calls.some(function(c){ return String(c[1].chat)==="9" && c[1].text.indexOf("❗️") === 0; }));
tg.calls.length = 0;
await handleUpdate({
  callback_query: { id: "ok9", data: "access:ok:9", from: { id: 5 }, message: { chat: { id: 5, type: "private" } } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:9")).approved, true);
await handleUpdate({
  message: { text: "/stop", chat: { id: 9, type: "private" }, from: { id: 9 } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:9")).status, "stopped");
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/users", chat: { id: 5, type: "private" }, from: { id: 5 } }
}, ctx);
assert.ok(tg.calls[0][1].text.indexOf("📍 <b>Користувачі</b>") === 0);
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/broadcast перевірка", chat: { id: 5, type: "private" }, from: { id: 5 } }
}, ctx);
var delivered = tg.calls.filter(function(c){ return c[0]==="send" && c[1].text.indexOf("перевірка") >= 0; }).map(function(c){ return String(c[1].chat); });
assert.ok(delivered.indexOf("9") < 0);
assert.ok(delivered.indexOf("5") >= 0);
env.ACCESS_MODE = "open";
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/start", chat: { id: 11, type: "private" }, from: { id: 11 } }
}, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:11")).status, "active");
assert.strictEqual(JSON.parse(kv.dump.get("chat:11")).approved, true);
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/debug", chat: { id: 9, type: "private" }, from: { id: 9 } }
}, ctx);
assert.ok(tg.calls[0][1].text.indexOf("❗️ Лише власник") === 0);
tg.calls.length = 0;
await handleUpdate({
  message: { text: "/debug", chat: { id: 5, type: "private" }, from: { id: 5 } }
}, ctx);
assert.ok(tg.calls[0][1].text.indexOf("Перевірка бота") > 0);
assert.ok(tg.calls[0][1].text.indexOf("Черга:") > 0);


// ---- кнопки вибору черги ----
var kv2 = memoryKv();
var tg2 = api();
var env2 = { CHATS: kv2, WEBHOOK_SECRET: "s", DEFAULT_QUEUE: "6.2", BOT_USERNAME: "SvitloBot", ADMIN_CHAT_ID: "5" };
var ctx2 = { env: env2, tg: tg2, now: now, schedule: schedule() };

// /start у власника: картка старту і одразу вибір черги
await handleUpdate({ message: { text: "/start", chat: { id: 5, type: "private" }, from: { id: 5 } } }, ctx2);
var sends = tg2.calls.filter(function(c){ return c[0] === "send"; });
assert.strictEqual(sends.length, 3, "start + кнопки внизу + вибір черги");
var picker = sends[2][1];
assert.ok(picker.text.indexOf("Оберіть свою чергу") >= 0, picker.text);
var kb = picker.markup.inline_keyboard;
assert.strictEqual(kb.length, 3);
assert.strictEqual(kb.reduce(function(n, r){ return n + r.length; }, 0), 12);
assert.ok(kb.every(function(r){ return r.every(function(b){ return /^queue:\d\.\d$/.test(b.callback_data); }); }));
assert.ok(kb[2].some(function(b){ return b.text === "✅ 6.2"; }), "поточна черга позначена");

// натискання кнопки 3.2: чергу збережено, повідомлення оновлено на місці
tg2.calls.length = 0;
await handleUpdate({
  callback_query: { id: "q1", data: "queue:3.2", from: { id: 5 }, message: { message_id: 77, chat: { id: 5, type: "private" } } }
}, ctx2);
var row5 = JSON.parse(kv2.dump.get("chat:5"));
assert.strictEqual(row5.queue, "3.2");
assert.strictEqual(row5.queueSet, true);
var ack = tg2.calls.find(function(c){ return c[0] === "ack"; });
assert.strictEqual(ack[1].text, "Черга 3.2");
var edit = tg2.calls.find(function(c){ return c[0] === "edit"; });
assert.strictEqual(edit[1].message_id, 77);
assert.ok(edit[1].text.indexOf("3.2 збережена") >= 0, edit[1].text);
assert.ok(edit[1].markup.inline_keyboard[0].some(function(b){ return b.text === "✅ 3.2"; }) ||
          edit[1].markup.inline_keyboard.some(function(r){ return r.some(function(b){ return b.text === "✅ 3.2"; }); }));

// друга /start вже не питає чергу
tg2.calls.length = 0;
await handleUpdate({ message: { text: "/start", chat: { id: 5, type: "private" }, from: { id: 5 } } }, ctx2);
assert.strictEqual(tg2.calls.filter(function(c){ return c[0] === "send"; }).length, 2);

// /cherha без аргументу показує кнопки, з аргументом зберігає
tg2.calls.length = 0;
await handleUpdate({ message: { text: "/cherha", chat: { id: 5, type: "private" }, from: { id: 5 } } }, ctx2);
var pick2 = tg2.calls.find(function(c){ return c[0] === "send"; })[1];
assert.ok(pick2.markup.inline_keyboard.some(function(r){ return r.some(function(b){ return b.text === "✅ 3.2"; }); }));
await handleUpdate({ message: { text: "/cherha 4.1", chat: { id: 5, type: "private" }, from: { id: 5 } } }, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:5")).queue, "4.1");
assert.strictEqual(JSON.parse(kv2.dump.get("chat:5")).queueSet, true);

// у групі чергу змінює лише адмін (id 7), звичайний учасник отримує відмову
await kv2.put("chat:-300", JSON.stringify({ queue: "6.2", quiet: "", place: "", status: "active", approved: true, messages: {} }));
tg2.calls.length = 0;
await handleUpdate({
  callback_query: { id: "q2", data: "queue:1.1", from: { id: 2 }, message: { message_id: 9, chat: { id: -300, type: "supergroup" } } }
}, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:-300")).queue, "6.2");
assert.ok(tg2.calls.find(function(c){ return c[0] === "ack"; })[1].text.indexOf("адмін") >= 0);
tg2.calls.length = 0;
await handleUpdate({
  callback_query: { id: "q3", data: "queue:1.1", from: { id: 7 }, message: { message_id: 9, chat: { id: -300, type: "supergroup" } } }
}, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:-300")).queue, "1.1");

// некоректна кнопка не змінює нічого
tg2.calls.length = 0;
await handleUpdate({
  callback_query: { id: "q4", data: "queue:9.9", from: { id: 5 }, message: { message_id: 1, chat: { id: 5, type: "private" } } }
}, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:5")).queue, "4.1");

// ---- кнопки «Зараз», «Тиждень», «Налаштування» і меню команд ----
var T2 = (await import("../../scripts/svitlo-text.js")).default;
T2.MENU.forEach(function(c){ assert.ok(T2.COMMANDS[c[0]], "меню: команда без обробки " + c[0]); assert.ok(/^[a-z_]{1,32}$/.test(c[0]) && c[1].length <= 256); });
assert.strictEqual(T2.menuCommands().length, T2.MENU.length);
var kbBtns = T2.keyboard().inline_keyboard.reduce(function(a, r){ return a.concat(r); }, []).map(function(b){ return b.callback_data || "url"; });
["day:today", "day:tom", "now", "week", "queues", "settings", "url"].forEach(function(d){ assert.ok(kbBtns.indexOf(d) >= 0, "кнопка " + d); });
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "b1", data: "now", from: { id: 1 }, message: { message_id: 1, chat: { id: 5, type: "private" } } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0] === "send" && c[1].chat === 5; }), "кнопка Зараз");
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "b2", data: "week", from: { id: 1 }, message: { message_id: 1, chat: { id: 5, type: "private" } } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0] === "photo"; }), "кнопка Тиждень");
tg.calls.length = 0;
await handleUpdate({ message: { text: "/tyzhden", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0] === "photo"; }), "/tyzhden");
tg.calls.length = 0;
await handleUpdate({ message: { text: "/nalashtuvannia", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var setMsg = tg.calls.find(function(c){ return c[0] === "send" && c[1].markup; });
assert.ok(setMsg && setMsg[1].markup.inline_keyboard[0][0].callback_data === "menu:queue", "/nalashtuvannia");
for(var mi of ["menu:queue", "menu:style", "menu:lead", "menu:quiet", "settings"]){
  tg.calls.length = 0;
  await handleUpdate({ callback_query: { id: "m" + mi, data: mi, from: { id: 1 }, message: { message_id: 1, chat: { id: 5, type: "private" } } } }, ctx);
  assert.ok(tg.calls.some(function(c){ return c[0] === "send" && c[1].markup; }), "кнопка " + mi);
}

// ---- захист від спаму ----
var abKv = memoryKv(), abTg = api();
var abCtx = { env: { CHATS: abKv, THROTTLE_SECONDS: "60", NEW_CHATS_PER_DAY: "2", ADMIN_CHAT_ID: "999", ACCESS_MODE: "open" }, tg: abTg, now: now, schedule: schedule() };
for(var ni = 1; ni <= 3; ni++){
  await handleUpdate({ message: { text: "/start", chat: { id: 700 + ni, type: "private" }, from: { id: 700 + ni, first_name: "u" + ni } } }, abCtx);
}
assert.ok(abKv.dump.has("chat:701") && abKv.dump.has("chat:702"), "перші два нових чати прийняті");
assert.ok(!abKv.dump.has("chat:703"), "третій новий чат понад ліміт не створено");
assert.ok(abTg.calls.some(function(c){ return c[0] === "send" && c[1].chat === 703 && c[1].text.indexOf("завтра") >= 0; }), "пояснення про ліміт");
abTg.calls.length = 0;
await handleUpdate({ message: { text: "/sohodni", chat: { id: 701, type: "private" }, from: { id: 701 } } }, abCtx);
var firstCards = abTg.calls.length;
await handleUpdate({ message: { text: "/sohodni", chat: { id: 701, type: "private" }, from: { id: 701 } } }, abCtx);
assert.ok(firstCards > 0 && abTg.calls.length === firstCards, "повторна важка дія в межах вікна ігнорується");
await handleUpdate({ callback_query: { id: "th1", data: "day:today", from: { id: 701 }, message: { message_id: 1, chat: { id: 701, type: "private" } } } }, abCtx);
assert.ok(abTg.calls.some(function(c){ return c[0] === "ack" && c[1].text && c[1].text.indexOf("Зачекайте") >= 0; }), "кнопка в межах вікна");
// власник не обмежується
abTg.calls.length = 0;
await handleUpdate({ message: { text: "/sohodni", chat: { id: 999, type: "private" }, from: { id: 999 } } }, abCtx);
await handleUpdate({ message: { text: "/sohodni", chat: { id: 999, type: "private" }, from: { id: 999 } } }, abCtx);
assert.ok(abTg.calls.length >= 2, "власник без обмеження");

// ---- читання KV на чат за запуск ----
var rdKv = memoryKv(), rdTg = api(), rdSched = schedule();
await rdKv.put("chat:5", JSON.stringify({ queue: "6.2", quiet: "23:00-07:00", place: "home", messages: {}, status: "active", approved: true }));
var rdCtx = { env: { CHATS: rdKv, SEND_DAILY_AT: "07:00", LEAD_MINUTES: "30" }, tg: rdTg, now: new Date(now.getTime() + 3 * 3600000), schedule: rdSched };
await runCron(rdCtx);
await runCron(rdCtx);
var rd1 = JSON.parse(rdKv.dump.get("meta:cron")).usage.r;
await runCron(rdCtx);
var rdPerRun = JSON.parse(rdKv.dump.get("meta:cron")).usage.r - rd1;
assert.ok(rdPerRun <= 10, "читань за простий запуск з одним чатом: " + rdPerRun);
console.log("читань за простий запуск (1 чат):", rdPerRun);

// ---- налаштування з метаданих списку: cron не читає кожен чат окремо ----
var mdKv = memoryKv(), mdTg = api();
await handleUpdate({ message: { text: "/start", chat: { id: 77, type: "private" }, from: { id: 77 } } }, { env: { CHATS: mdKv, ACCESS_MODE: "open", DEFAULT_QUEUE: "6.2" }, tg: api() });
assert.ok((await mdKv.list({ prefix: "chat:" })).keys[0].metadata, "рядок чату має копію налаштувань у метаданих");
var mdGets = 0, mdOrig = mdKv.get;
mdKv.get = function(k){ if(String(k).indexOf("chat:") === 0) mdGets++; return mdOrig.apply(this, arguments); };
await runCron({ env: { CHATS: mdKv, LEAD_MINUTES: "30", SEND_DAILY_AT: "07:00" }, tg: mdTg, now: now, schedule: schedule() });
assert.strictEqual(mdGets, 0, "cron бере налаштування зі списку");
assert.ok(mdTg.calls.some(function(c){ return String(c[1].chat) === "77"; }), "чат 77 отримав повідомлення");

// ---- канал ----
var chKv = memoryKv(), chTg = api(), chSched = schedule();
var chEnv = { CHATS: chKv, CHANNEL_ID: "@test", BOT_USERNAME: "SvitloBot", SEND_DAILY_AT: "07:00" };
var chRun = function(t){ return runCron({ env: chEnv, tg: chTg, now: new Date(now.getTime() + t * 60000), schedule: chSched }); };
var chPosts = function(){ return chTg.calls.filter(function(c){ return c[0] === "photo" && c[1].chat === "@test"; }); };
await chRun(0);
var firstPosts = chPosts().length;
assert.ok(firstPosts >= 1, "перший пост у канал");
assert.ok(chPosts()[0][1].caption.indexOf("Неофіційний канал") >= 0);
assert.ok(chPosts()[0][1].markup.inline_keyboard[0].every(function(b){ return b.url; }), "у каналі лише посилання");
await chRun(1);
assert.strictEqual(chPosts().length, firstPosts, "без змін не повторює");
Object.keys(chSched.fact.data).forEach(function(k){ var g = chSched.fact.data[k]["GPV1.1"]; if(g) Object.keys(g).forEach(function(h){ g[h] = g[h] === "no" ? "yes" : "no"; }); });
await chRun(2);
assert.strictEqual(chPosts().length, firstPosts, "зміна чекає, доки встоїться");
await chRun(14);
assert.ok(chPosts().length > firstPosts, "зміну опубліковано");
assert.ok(chPosts()[chPosts().length - 1][1].caption.indexOf("Черги: 1.1") >= 0, chPosts()[chPosts().length - 1][1].caption);
var before = chPosts().length;
await handleUpdate({ message: { text: "/kanal", chat: { id: 5, type: "private" }, from: { id: 5 } } }, { env: Object.assign({ ADMIN_CHAT_ID: "5" }, chEnv), tg: chTg, now: now, schedule: chSched });
assert.ok(chPosts().length > before, "/kanal публікує одразу");

// ---- Viber ----
var vbKv = memoryKv(), vbTg = api(), vbCalls = [], vbFail = false;
var vbViber = async function(method, body){
  vbCalls.push([method, body]);
  if(vbFail) return { status: 12, status_message: "tooManyRequests" };
  return method === "get_account_info" ? { status: 0, members: [{ id: "adm", role: "admin" }, { id: "boss", role: "superadmin" }] } : { status: 0 };
};
var vbEnv = { CHATS: vbKv, CHANNEL_ID: "@test", BOT_USERNAME: "SvitloBot", SEND_DAILY_AT: "07:00", WORKER_URL: "https://w.example/", ADMIN_CHAT_ID: "5" };
var vbRun = function(t){ return runCron({ env: vbEnv, tg: vbTg, viber: vbViber, now: new Date(now.getTime() + t * 60000), schedule: schedule() }); };
var vbPosts = function(){ return vbCalls.filter(function(c){ return c[0] === "post"; }); };
var vbTgPosts = function(){ return vbTg.calls.filter(function(c){ return c[0] === "photo" && c[1].chat === "@test"; }).length; };
vbFail = true;
await vbRun(0);
var tgAfterFail = vbTgPosts();
assert.ok(tgAfterFail >= 1, "збій Viber не заважає Telegram");
assert.ok(vbTg.calls.some(function(c){ return c[0] === "send" && c[1].text.indexOf("Viber") >= 0; }), "власник дізнається про збій Viber");
vbFail = false; vbCalls.length = 0;
await vbRun(1);
assert.strictEqual(vbTgPosts(), tgAfterFail, "повтор Viber не дублює Telegram");
assert.ok(vbPosts().length >= 1, "пост у Viber");
var vp = vbPosts()[0][1];
assert.strictEqual(vp.from, "boss");
assert.strictEqual(vp.type, "picture");
assert.ok(vp.text.length <= 768 && vp.text.indexOf("<") < 0 && vp.text.indexOf("Неофіційний канал") >= 0, vp.text);
assert.ok(/^https:\/\/w\.example\/img\/\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.jpeg$/.test(vp.media), vp.media);
var vbImg = await handleRequest(new Request(vp.media), vbEnv);
assert.strictEqual(vbImg.headers.get("content-type"), "image/jpeg");
var vbBytes = new Uint8Array(await vbImg.arrayBuffer());
assert.ok(vbBytes[0] === 0xff && vbBytes[1] === 0xd8 && vbBytes.length < 1000000, "JPEG до 1 МБ: " + vbBytes.length);
assert.strictEqual((await handleRequest(new Request("https://w.example/img/2000-01-01-00000000.jpeg"), vbEnv)).status, 404);
assert.strictEqual((await handleRequest(new Request("https://w.example/viber", { method: "POST", body: "{}" }), vbEnv)).status, 200);
var vbCount = vbPosts().length;
await vbRun(2);
assert.strictEqual(vbPosts().length, vbCount, "без змін Viber не повторює");

// ---- кнопки внизу чату ----
Object.keys(T2.BUTTONS).forEach(function(t){ assert.ok(T2.parseCommand(t).cmd, "кнопка без команди: " + t); });
assert.strictEqual(T2.parseCommand("constructor"), null);
tg.calls.length = 0;
await handleUpdate({ message: { text: "/start", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0]==="send" && c[1].markup && c[1].markup.keyboard; }), "нижні кнопки після /start");
tg.calls.length = 0;
await handleUpdate({ message: { text: "🕐 Зараз", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0]==="send"; }), "кнопка Зараз унизу");

// ---- тема картки ----
tg.calls.length = 0;
await handleUpdate({ message: { text: "/tema svitla", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).theme, "light");
assert.ok(tg.calls.some(function(c){ return c[0]==="photo"; }), "прев'ю світлої теми");
await handleUpdate({ callback_query: { id: "t1", data: "theme:dark", from: { id: 1 }, message: { message_id: 3, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).theme, "dark");
var themeSlots = Array.from({ length: 48 }, function(_, i){ return i % 9 < 5 ? "on" : i % 9 < 8 ? "off" : "maybe"; });
for(var st of ["strip", "ring", "spiral", "bars", "matrix"]){
  var base = { style: st, slots: themeSlots, all: { "1.1": themeSlots }, queue: "1.1", date: "04.12.2026", nowFrac: 0.5 };
  var darkPng = await renderScheduleCardPng(Object.assign({ theme: "dark" }, base));
  var lightPng = await renderScheduleCardPng(Object.assign({ theme: "light" }, base));
  assert.ok(Buffer.compare(Buffer.from(darkPng), Buffer.from(lightPng)) !== 0, "тема не впливає: " + st);
}

// ---- вигляд графіка ----
tg.calls.length = 0;
await handleUpdate({ message: { text: "/vyhlyad", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var sp = tg.calls.find(function(c){ return c[0]==="send" && c[1].markup; });
assert.ok(sp, "picker");
assert.strictEqual(sp[1].markup.inline_keyboard.length, 4);
assert.strictEqual(sp[1].markup.inline_keyboard[3][1].callback_data, "theme:light");
assert.strictEqual(sp[1].markup.inline_keyboard[0].length, 2);
assert.strictEqual(sp[1].markup.inline_keyboard[1][0].callback_data, "style:spiral");
assert.strictEqual(sp[1].markup.inline_keyboard[2][0].callback_data, "style:matrix");
assert.ok(sp[1].markup.inline_keyboard[0][0].text.indexOf("✅") === 0);
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "s1", data: "style:ring", from: { id: 1 }, message: { message_id: 90, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "ring");
assert.ok(tg.calls.some(function(c){ return c[0]==="edit" && c[1].message_id===90; }));
assert.ok(tg.calls.some(function(c){ return c[0]==="photo"; }), "preview photo");
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "s1m", data: "style:matrix", from: { id: 1 }, message: { message_id: 90, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "matrix");
await handleUpdate({ callback_query: { id: "s1s", data: "style:spiral", from: { id: 1 }, message: { message_id: 90, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "spiral");
await handleUpdate({ message: { text: "/vyhlyad спіраль", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "spiral");
await handleUpdate({ callback_query: { id: "s1b", data: "style:matrix", from: { id: 1 }, message: { message_id: 90, chat: { id: 5, type: "private" } } } }, ctx);
var mphoto = tg.calls.find(function(c){ return c[0]==="photo"; });
assert.ok(mphoto, "превʼю матриці надіслано");
assert.ok(mphoto[1].png.length > 3000, "це справжня матриця, а не порожня картинка");
tg.calls.length = 0;
await handleUpdate({ message: { text: "/vyhlyad стовпчики", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "bars");
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "s2", data: "style:bars", from: { id: 3 }, message: { message_id: 91, chat: { id: -100, type: "supergroup" } } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0]==="ack" && /адмін/.test(c[1].text||""); }));
assert.notStrictEqual(JSON.parse(kv.dump.get("chat:-100")).style, "bars");
await handleUpdate({ callback_query: { id: "s3", data: "style:zzz", from: { id: 1 }, message: { message_id: 92, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).style, "bars");

// ---- відключення доступу ----
kv.dump.set("chat:55", JSON.stringify({ queue:"6.2", quiet:"23:00-07:00", place:"", status:"active", approved:true, messages:{} }));
tg.calls.length = 0;
await handleUpdate({ message: { text: "/vidkliuchyty 55", chat: { id: 77, type: "private" }, from: { id: 3 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:55")).blocked, undefined, "не власник не може");
await handleUpdate({ message: { text: "/vidkliuchyty 55", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var blk = JSON.parse(kv.dump.get("chat:55"));
assert.strictEqual(blk.blocked, true); assert.strictEqual(blk.status, "denied");
tg.calls.length = 0;
await handleUpdate({ message: { text: "/start", chat: { id: 55, type: "private" }, from: { id: 55 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:55")).status, "denied", "/start не повертає доступ");
assert.ok(tg.calls.some(function(c){ return c[0]==="send" && /вимкнено/.test(c[1].text); }));
await handleUpdate({ message: { text: "/vidnovyty 55", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:55")).status, "active");

// ---- тихі години кнопками ----
tg.calls.length = 0;
await handleUpdate({ message: { text: "/tykho", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var qp = tg.calls.find(function(c){ return c[0]==="send" && c[1].markup; });
assert.ok(qp, "quiet picker");
var qbtns = qp[1].markup.inline_keyboard.reduce(function(a, r){ return a.concat(r); }, []);
assert.strictEqual(qbtns.length, 6);
assert.ok(qbtns.some(function(b){ return b.text.indexOf("✅ 23–07") === 0; }));
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "q1", data: "quiet:2200-0600", from: { id: 1 }, message: { message_id: 95, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).quiet, "22:00-06:00");
assert.ok(tg.calls.some(function(c){ return c[0]==="edit" && c[1].message_id===95; }));
await handleUpdate({ callback_query: { id: "q2", data: "quiet:off", from: { id: 1 }, message: { message_id: 96, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).quiet, "");
assert.strictEqual(T.inQuiet({ h: 3, m: 0 }, T.quietOf({ quiet: "" })), false);
await handleUpdate({ message: { text: "/tykho 23-07", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).quiet, "23:00-07:00");
tg.calls.length = 0;
await handleUpdate({ callback_query: { id: "q3", data: "quiet:2300-0700", from: { id: 3 }, message: { message_id: 97, chat: { id: -100, type: "supergroup" } } } }, ctx);
assert.ok(tg.calls.some(function(c){ return c[0]==="ack" && /адмін/.test(c[1].text||""); }));

// ---- свій час попередження ----
tg.calls.length = 0;
await handleUpdate({ message: { text: "/zavchasno", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var lp = tg.calls.find(function(c){ return c[0]==="send" && c[1].markup; });
assert.ok(lp, "lead picker");
assert.strictEqual(lp[1].markup.inline_keyboard[0].length, 3);
assert.ok(lp[1].markup.inline_keyboard[0][1].text.indexOf("✅ 30") === 0);
await handleUpdate({ callback_query: { id: "l1", data: "lead:60", from: { id: 1 }, message: { message_id: 98, chat: { id: 5, type: "private" } } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).lead, 60);
await handleUpdate({ message: { text: "/zavchasno 45", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
assert.strictEqual(JSON.parse(kv.dump.get("chat:5")).lead, 45);

var leadKv = memoryKv(), leadTg = api();
await leadKv.put("chat:6", JSON.stringify({ queue:"6.2", quiet:"", status:"active", approved:true, lead:15, messages:{} }));
await leadKv.put("chat:7", JSON.stringify({ queue:"6.2", quiet:"", status:"active", approved:true, messages:{} }));
await runCron({ env: { CHATS: leadKv, LEAD_MINUTES: "30", SEND_DAILY_AT: "07:00" }, tg: leadTg, now: now, schedule: schedule() });
var sentTo = function(id){ return leadTg.calls.filter(function(c){ return c[0]==="send" && String(c[1].chat)===String(id); }).length; };
assert.strictEqual(sentTo(6), 0, "за 15 хв ще рано");
assert.ok(sentTo(7) > 0, "за 30 хв попередження є");

// ---- бюджет запитів: усі чати обробляються за кілька запусків ----
var bKv = memoryKv(), bTg = api();
for(var bi = 0; bi < 8; bi++) await bKv.put("chat:" + (100 + bi), JSON.stringify({ queue:"6.2", quiet:"", status:"active", approved:true, messages:{} }));
var bEnv = { CHATS: bKv, SUBREQ_BUDGET: "12", LEAD_MINUTES: "30", SEND_DAILY_AT: "07:00" };
await runCron({ env: bEnv, tg: bTg, now: now, schedule: schedule() });
var meta1 = JSON.parse(bKv.dump.get("meta:cron"));
assert.ok(meta1.skipped > 0, "частину чатів відкладено: " + JSON.stringify(meta1));
for(var br = 0; br < 8; br++) await runCron({ env: bEnv, tg: bTg, now: now, schedule: schedule() });
for(var bj = 0; bj < 8; bj++) assert.ok(bTg.calls.some(function(c){ return String(c[1].chat) === String(100 + bj); }), "чат " + (100 + bj) + " оброблено");
assert.ok(bKv.dump.has("hist:q:6.2:2026-11-30"), "історія черги одна на всі чати");
assert.ok(![...bKv.dump.keys()].some(function(k){ return /^hist:\d/.test(k) || /^sent:/.test(k); }), "без ключів на кожен чат");

// ---- записи KV не ростуть з кількістю чатів однієї черги ----
var wKv = memoryKv(), wTg = api();
for(var wi = 0; wi < 10; wi++) await wKv.put("chat:" + (200 + wi), JSON.stringify({ queue:"6.2", quiet:"", status:"active", approved:true, messages:{} }));
var wCtx = { env: { CHATS: wKv, LEAD_MINUTES: "30", SEND_DAILY_AT: "07:00", SUBREQ_BUDGET: "200", IMAGE_BATCH: "0" }, tg: wTg, now: now, schedule: schedule() };
await runCron(wCtx);
var wu = JSON.parse(wKv.dump.get("meta:cron")).usage;
var warned = wTg.calls.filter(function(c){ return c[0]==="send" && c[1].text && c[1].text.indexOf("⚡️") < 0; }).length;
assert.ok(warned >= 10, "нагадування отримали всі 10 чатів: " + warned);
assert.ok(wu.w - (wu.p.snap || 0) - (wu.p.chat || 0) <= 3, "нагадування 10 чатам без запису на кожен чат: " + JSON.stringify(wu));
console.log("KV за запуск з нагадуванням 10 чатам:", JSON.stringify(wu));
var wBefore = wTg.calls.length;
await runCron(wCtx);
assert.strictEqual(wTg.calls.filter(function(c, i){ return i >= wBefore && c[0]==="send" && String(c[1].chat).indexOf("20") === 0 && c[1].text && c[1].text.indexOf("⚡️") < 0; }).length, 0, "повторний запуск не дублює нагадування");
var wSt = JSON.parse(wKv.dump.get("meta:cron")).state;
assert.ok(wSt && Object.keys(wSt.sent).length >= 10, "позначки в стані meta:cron");
// старі позначки sent:* ще шануються після оновлення
var oKv = memoryKv(), oTg = api();
await oKv.put("chat:300", JSON.stringify({ queue:"6.2", quiet:"", status:"active", approved:true, messages:{} }));
var oCtx = { env: { CHATS: oKv, LEAD_MINUTES: "30", SEND_DAILY_AT: "07:00", IMAGE_BATCH: "0" }, tg: oTg, now: now, schedule: schedule() };
var probe = memoryKv(), probeTg = api();
await probe.put("chat:300", oKv.dump.get("chat:300"));
await runCron({ env: Object.assign({}, oCtx.env, { CHATS: probe }), tg: probeTg, now: now, schedule: schedule() });
var probeSt = JSON.parse(probe.dump.get("meta:cron")).state;
Object.keys(probeSt.sent).forEach(function(k){ oKv.dump.set("sent:" + k, "1"); });
await runCron(oCtx);
assert.strictEqual(oTg.calls.filter(function(c){ return c[0]==="send" && String(c[1].chat)==="300"; }).length, 0, "старі позначки не дають повтору");

// ---- сповіщення власника про застарілі дані ----
var aKv = memoryKv(), aTg = api();
var aEnv = { CHATS: aKv, ADMIN_CHAT_ID: "9", LEAD_MINUTES: "30" };
var old = Object.assign(schedule(), { lastUpdated: "2026-11-28T10:00:00Z" });
await runCron({ env: aEnv, tg: aTg, now: now, schedule: old });
var alerts = aTg.calls.filter(function(c){ return c[0]==="send" && String(c[1].chat)==="9" && c[1].text.indexOf("⚠️") === 0; });
assert.strictEqual(alerts.length, 1, "одне сповіщення про застарілі дані");
await runCron({ env: aEnv, tg: aTg, now: now, schedule: old });
assert.strictEqual(aTg.calls.filter(function(c){ return c[0]==="send" && c[1].text.indexOf("⚠️") === 0; }).length, 1, "без повтору");
var aKv2 = memoryKv(), aTg2 = api();
await runCron({ env: { CHATS: aKv2, ADMIN_CHAT_ID: "9" }, tg: aTg2, now: now, schedule: schedule() });
assert.ok(!aTg2.calls.some(function(c){ return c[0]==="send" && String(c[1].text).indexOf("⚠️") === 0; }), "свіжі дані без тривоги");

// ---- вигляд «Усі черги» ----
assert.strictEqual(T.oneStyle("таблиця"), "matrix");
var mk = {};
T.QUEUES.forEach(function(q, i){
  mk[q] = [];
  for(var n = 0; n < 48; n++) mk[q].push((n + i * 5) % 11 < 4 ? "off" : ((n + i) % 17 === 0 ? "maybe" : "on"));
});
var mpng = await renderScheduleCardPng({ style: "matrix", queue: "6.2", date: "вт 01.12.2026", time: "18:56", slots: mk["6.2"], all: mk, nowFrac: 18.9 / 24 });
assert.strictEqual(String.fromCharCode(mpng[1], mpng[2], mpng[3]), "PNG");
assert.ok(mpng.length > 800, "матриця не порожня");
var fallback = await renderScheduleCardPng({ style: "matrix", queue: "6.2", date: "", time: "", slots: mk["6.2"] });
assert.strictEqual(fallback[0], 137, "без all малюється звичайна смужка");
// ---- експорт / імпорт (лише власник) ----
tg.calls.length = 0;
await handleUpdate({ message: { text: "/eksport", chat: { id: 77, type: "private" }, from: { id: 3 } } }, ctx);
assert.ok(!tg.calls.some(function(c){ return c[0] === "doc"; }), "чужий не отримує експорт");
await handleUpdate({ message: { text: "/eksport", chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx);
var doc = tg.calls.find(function(c){ return c[0] === "doc"; });
assert.ok(doc, "власник отримав файл");
var exported = JSON.parse(doc[1].text);
assert.strictEqual(exported.app, "svitlo-bot");
assert.ok(exported.chats["5"], "чат власника є в експорті");
assert.ok(!exported.chats["5"].messages, "службові id повідомлень не експортуються");
// імпорт у порожнє сховище
var kv2 = memoryKv(), tg2 = api();
var ctx2 = Object.assign({}, ctx, { env: Object.assign({}, env, { CHATS: kv2 }), tg: tg2 });
tg2.files["f1"] = doc[1].text;
await handleUpdate({ message: { caption: "/import", document: { file_id: "f1" }, chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:5")).queue, JSON.parse(kv.dump.get("chat:5")).queue);
var rep = tg2.calls.filter(function(c){ return c[0] === "send"; }).pop();
assert.ok(rep[1].text.indexOf("записано") > 0, "звіт про імпорт");
// повторний імпорт нічого не перезаписує без force
kv2.dump.set("chat:5", JSON.stringify({ queue: "1.1", status: "active" }));
await handleUpdate({ message: { caption: "/import", document: { file_id: "f1" }, chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx2);
assert.strictEqual(JSON.parse(kv2.dump.get("chat:5")).queue, "1.1");
await handleUpdate({ message: { caption: "/import force", document: { file_id: "f1" }, chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx2);
assert.notStrictEqual(JSON.parse(kv2.dump.get("chat:5")).queue, "1.1");
// сміття не імпортується
tg2.files["f2"] = JSON.stringify({ app: "other", chats: {} });
tg2.calls.length = 0;
await handleUpdate({ message: { caption: "/import", document: { file_id: "f2" }, chat: { id: 5, type: "private" }, from: { id: 1 } } }, ctx2);
assert.ok(tg2.calls.some(function(c){ return c[0] === "send" && c[1].text.indexOf("не файл експорту") > 0; }));
console.log("worker ok");
