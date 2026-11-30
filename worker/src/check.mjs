import assert from "assert";
import * as T from "../../scripts/svitlo-text.js";
import { handleRequest, handleUpdate, runCron } from "./index.mjs";
import { renderWeekChartPng } from "./chart.mjs";

function memoryKv(){
  var m = new Map();
  return {
    async get(k){ return m.has(k) ? m.get(k) : null; },
    async put(k, v){ m.set(k, String(v)); },
    async delete(k){ m.delete(k); },
    async list(opts){
      var prefix = (opts && opts.prefix) || "";
      var keys = [...m.keys()].filter(function(name){ return name.startsWith(prefix); }).map(function(name){ return { name: name }; });
      return { keys: keys, list_complete: true };
    },
    dump: m
  };
}
function api(){
  var calls = [];
  var seq = 1;
  return {
    calls: calls,
    async sendMessage(p){ calls.push(["send", p]); return seq++; },
    async editMessage(p){ calls.push(["edit", p]); return p.message_id; },
    async sendPhoto(p){ calls.push(["photo", p]); return seq++; },
    async editPhoto(p){ calls.push(["edit", p]); return p.message_id; },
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

var cronKv = memoryKv();
var cronTg = api();
var cronEnv = { CHATS: cronKv, SEND_DAILY_AT: "07:00", SUMMARY_AT: "23:30", WEEKLY_AT: "18:30", LEAD_MINUTES: "30" };
await cronKv.put("chat:5", JSON.stringify({ queue:"6.2", quiet:"23:00-07:00", place:"home", messages:{} }));
var allOn = Array(48).fill("on");
await cronKv.put("snap:5:2026-11-30:today", JSON.stringify({ message_id: 42, hash: JSON.stringify(allOn), slots: allOn }));
var cronCtx = { env: cronEnv, tg: cronTg, now: now, schedule: schedule() };
await runCron(cronCtx);
assert.ok(!cronTg.calls.some(function(c){ return c[0]==="edit"; }), "debounce holds the first sighting");
assert.ok(cronKv.dump.has("pend:5:2026-11-30:today"));
cronTg.calls.length = 0;
cronCtx.now = new Date(now.getTime() + 11 * 60 * 1000);
await runCron(cronCtx);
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

console.log("worker ok");
