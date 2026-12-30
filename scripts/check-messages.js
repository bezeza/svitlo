"use strict";
var assert = require("assert");
var T = require("./svitlo-text");

var slots = Array(48).fill("on");
for(var i = 40; i < 43; i++) slots[i] = "off";
slots[43] = "maybe";
for(var j = 44; j < 47; j++) slots[j] = "on";
slots[47] = "off";
var prev = slots.slice();
for(var k = 40; k < 47; k++) prev[k] = "on";
var notes = T.diffSlots(prev, slots);
var kp = { date:"2026-11-30", h:19, m:35, s:0 };
var change = T.changeText("6.2", notes, slots, kp, "", "2026-11-30");
assert.strictEqual(change, [
  "⚡️ <b>Зміни у графіку · 📍 Черга 6.2</b>",
  "🔴 Без світла 20:00–21:30 (+1 год 30 хв)",
  "🟡 Перемикання 21:30–22:00",
  "🟢 Далі світло до 23:30",
  "⏳ Вимкнуть через 25 хв",
  "❗️ Під час перемикання черг (до 30 хв) світла може не бути"
].join("\n"));

var seq = Array(48).fill("on");
for(var a = 29; a < 32; a++) seq[a] = "off";
seq[40] = "off";
assert.strictEqual(
  T.reminderText({ kind:"out", st:"off", slot:29, idx:29 }, seq, 30, "6.2"),
  "🔌 <b>Вимкнення о 14:30</b> · ⏰ через 30 хв\n📍 Черга 6.2\n🟢 Світло дадуть о 16:00"
);
assert.strictEqual(
  T.reminderText({ kind:"out", st:"maybe", slot:29, idx:29 }, seq, 30, "3.2", "home"),
  "🔌 <b>Перемикання о 14:30</b> · ⏰ через 30 хв\nСвітла може не бути\n🏠 📍 Черга 3.2\n🟢 Світло дадуть о 16:00"
);
assert.strictEqual(
  T.reminderText({ kind:"back", st:"on", slot:32, idx:32 }, seq, 0, "6.2"),
  "✅ <b>Світло мало з’явитися</b> (за графіком 16:00)\n📍 Черга 6.2\n⏭ Наступне відключення о 20:00"
);
assert.strictEqual(T.summaryText("6.2", { off:9, maybe:1.5 }), "📊 <b>Підсумок дня · 📍 Черга 6.2</b>\n🔴 9 год\n🟡 1 год 30 хв");
assert.strictEqual(T.summaryText("6.2", null), "📊 <b>Підсумок дня · 📍 Черга 6.2</b>\n⚪️ Немає даних");
assert.strictEqual(T.captionTomorrow("6.2"), "🆕 <b>Графік на завтра · 📍 Черга 6.2</b>");
assert.strictEqual(T.captionToday("6.2", "work"), "📅 <b>Графік на сьогодні · 🏢 📍 Черга 6.2</b>");
assert.ok(T.captionWeek("6.2").indexOf("📈") === 0);
assert.strictEqual(T.DEBOUNCE_MS, 10 * 60 * 1000);
assert.strictEqual(T.changeAffectsSoon(prev, slots, "2026-11-30", kp), true);
assert.strictEqual(T.changeAffectsSoon(slots, slots, "2026-11-30", kp), false);
assert.strictEqual(T.parseQuietSpec("23-07"), "23:00-07:00");
assert.strictEqual(T.parseQuietSpec("вимк"), "");
assert.strictEqual(T.parsePlace("robota"), "work");
assert.strictEqual(T.parseCommand("/zavtra@SvitloBot").cmd, "tom");
assert.strictEqual(T.mentionedOther("OtherBot", "SvitloBot"), true);
assert.strictEqual(T.inQuiet({ h:23, m:30 }, "23:00-07:00"), true);
assert.strictEqual(T.inQuiet({ h:12, m:0 }, "23:00-07:00"), false);
var none = Array(48).fill("none");
assert.ok(T.dayText("today", "2026-11-30", "6.2", none).indexOf("⚪️ Немає даних") >= 0);
assert.ok(T.quietText("23:00-07:00").indexOf("🌙") === 0);
console.log(change);
console.log("---");
console.log(T.reminderText({ kind:"out", st:"off", slot:29, idx:29 }, seq, 30, "6.2"));
console.log("---");
console.log(T.reminderText({ kind:"back", st:"on", slot:32, idx:32 }, seq, 0, "6.2"));
console.log("---");
console.log(T.summaryText("6.2", { off:9, maybe:1.5 }));
console.log("тексти збігаються");
var gav = [
  { unloaddata:"30-12-2026", beginhour:8, beginminute:30, endhour:23, endminute:59, unloadingtypeid:1 },
  { unloaddata:"30-12-2026", beginhour:10, beginminute:56, endhour:23, endminute:59, unloadingtypeid:2 },
  { unloaddata:"30-12-2026", beginhour:0, beginminute:0, endhour:23, endminute:59, unloadingtypeid:5 }
];
var line = "⚠️ Аварійні відключення (ГАВ, СГАВ) з 08:30 — графік може не діяти";
assert.strictEqual(T.emergencyLine(gav, { date:"2026-12-30", h:7, m:0 }), line);
assert.strictEqual(T.emergencyLine(gav, { date:"2026-12-30", h:23, m:59 }), "");
assert.strictEqual(T.emergencyLine(gav, { date:"2026-12-31", h:12, m:0 }), "");
assert.strictEqual(T.emergencyLine([gav[2]], { date:"2026-12-30", h:12, m:0 }), "");
assert.strictEqual(T.emergencyLine(undefined, { date:"2026-12-30", h:12, m:0 }), "");
console.log("аварійні відключення ok");
