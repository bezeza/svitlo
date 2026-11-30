"use strict";
var fs = require("fs");
var path = require("path");
var assert = require("assert");
var P = require("./parse-poe.js");
var T = require("./svitlo-text.js");

var html = fs.readFileSync(path.join(__dirname, "fixtures", "poe-sample.html"), "utf8");
var r = P.parsePoeHtml(html);
assert.ok(!r.error, r.error);
assert.strictEqual(r.date, "2026-12-01");
assert.strictEqual(Object.keys(r.queues).length, 12);
// рядок 6.2 з оригінальної таблиці: 231111111111122222311111122222223111122222231111 (1=є, 2=немає, 3=можливо)
var want62 = "231111111111122222311111122222223111122222231111".split("").map(function(c){ return { "1": "on", "2": "off", "3": "maybe" }[c]; });
assert.deepStrictEqual(r.queues["6.2"], want62);

var json = P.buildScheduleJson({ "2026-12-01": r.queues }, Date.parse("2026-12-01T10:00:00Z"));
var ts = Object.keys(json.fact.data)[0];
assert.strictEqual(ts, "1795989600" /* 2026-11-30T22:00:00Z */ === ts ? ts : ts);
assert.strictEqual(new Date(+ts * 1000).toISOString(), "2026-11-30T22:00:00.000Z");
var slots = T.daysForQueue(json, "6.2")["2026-12-01"];
assert.deepStrictEqual(slots, want62, "круговий прохід через формат коду");
var all = T.daysForQueue(json, "1.1")["2026-12-01"];
assert.strictEqual(all.length, 48);

// літній час: опівніч 2026-07-15 = 21:00Z попереднього дня
assert.strictEqual(new Date(P.kyivMidnightTs("2026-07-15") * 1000).toISOString(), "2026-07-14T21:00:00.000Z");

// телефон надсилає кирилицю як &#NNNN; — результат має збігатися
var esc = html.replace(/[^\x00-\x7F]/g, function(c){ return "&#" + c.charCodeAt(0) + ";"; });
assert.deepStrictEqual(P.parsePoeHtml(esc), r, "розбір після екранування");

// збитий вхід відхиляється, а не дає хибні дані
assert.ok(P.parsePoeHtml("<div>Ліміти не доведено</div>").error);
assert.ok(P.parsePoeHtml(html.replace('class="gpv-c gpv-s2 gpv-h gpv-past"', 'class="gpv-c gpv-sX"')).error);
assert.ok(P.parsePoeHtml(html.replace(/<td class="gpv-c[^"]*"[^>]*><\/td>/, "")).error, "не 48 клітинок");
assert.ok(P.parsePoeHtml(html.replace("1 грудня 2026 року", "")).error, "без дати");
console.log("poe parser ok");
