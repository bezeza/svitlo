"use strict";
/** relay/*.html (сирі відповіді poe.pl.ua з телефона) → data/poe.json. Збій розбору не затирає старий файл. */
var fs = require("fs");
var path = require("path");
var P = require("./parse-poe.js");

var dir = path.join(__dirname, "..", "relay");
var out = path.join(__dirname, "..", "data", "poe.json");
var files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(function(f){ return /\.html?$/i.test(f); }).sort() : [];
var days = {}, bad = [];
files.forEach(function(f){
  var r = P.parsePoeHtml(fs.readFileSync(path.join(dir, f), "utf8"));
  if(r.error){ bad.push(f + ": " + r.error); return; }
  days[r.date] = r.queues; // пізніший файл тієї ж доби перекриває раніший
});
bad.forEach(function(b){ console.log("::warning::" + b); });
var keys = Object.keys(days).sort().slice(-3);
if(!keys.length){ console.log("::error::немає жодного придатного файлу в relay/"); process.exit(1); }
var pick = {};
keys.forEach(function(k){ pick[k] = days[k]; });
var json = P.buildScheduleJson(pick, Date.now());
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(json));
console.log("poe.json: доби " + keys.join(", "));
