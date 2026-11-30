import * as T from "../../scripts/svitlo-text.js";
import { createCanvas, drawText, textWidth, encodePng, BG, INK, MUTED } from "./chart.mjs";

var ON = [61, 220, 132];
var OFF = [255, 107, 107];
var MAYBE = [251, 191, 36];
var NONE = [48, 54, 61];
var MARK = [240, 243, 246];

function paint(st){
  return st === "on" ? ON : st === "off" ? OFF : st === "maybe" ? MAYBE : NONE;
}

/** Картка доби для editMessageMedia. Підпис українською йде окремо в Telegram. */
export async function renderScheduleCardPng(opts){
  var slots = opts.slots || [];
  var rows = [];
  var i = 0;
  while(i < slots.length){
    var st = slots[i], j = i + 1;
    while(j < slots.length && slots[j] === st) j++;
    rows.push({ a: i, b: j, st: st });
    i = j;
  }
  var W = 640, pad = 28, rowH = 26;
  var H = 168 + rows.length * rowH;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  if(queue) drawText(cv, queue, pad, 24, 4, INK);
  var date = String(opts.date || "").replace(/[^\d.]/g, "");
  if(date) drawText(cv, date, pad, 62, 2, MUTED);
  var stripY = 96;
  var inner = W - pad * 2;
  var n = Math.max(slots.length, 1);
  var cell = inner / n;
  for(var s = 0; s < slots.length; s++){
    cv.fill(Math.round(pad + s * cell), stripY, Math.max(1, Math.floor(cell) - 1), 26, paint(slots[s]));
  }
  if(opts.nowFrac != null){
    cv.fill(Math.round(pad + opts.nowFrac * inner), stripY - 4, 3, 34, MARK);
  }
  for(var h = 0; h <= 24; h += 6){
    var lab = (h < 10 ? "0" : "") + h;
    var x = pad + (h / 24) * inner - textWidth(lab, 2) / 2;
    drawText(cv, lab, Math.round(x), stripY + 32, 2, MUTED);
  }
  rows.forEach(function(r, idx){
    var y = 156 + idx * rowH;
    drawText(cv, T.hhmm(r.a) + "-" + T.hhmm(r.b), pad, y, 2, INK);
    cv.fill(pad + 168, y, 72, 14, paint(r.st));
  });
  return encodePng(cv);
}
