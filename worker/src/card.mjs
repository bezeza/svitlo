import * as T from "../../scripts/svitlo-text.js";
import { createCanvas, drawText, textWidth, encodePng, BG, INK, MUTED } from "./chart.mjs";

var ON = [61, 220, 132];
var OFF = [255, 107, 107];
var MAYBE = [251, 191, 36];
var NONE = [48, 54, 61];
var MARK = [240, 243, 246];

var LEG = 44;
/** Пояснення кольорів унизу картки. */
function drawLegend(cv, pad, opts){
  var y = cv.h - 34, x = pad;
  var items = [[ON, "є світло"], [OFF, "немає"], [MAYBE, "перемикання, світла може не бути"]];
  items.forEach(function(it){
    cv.fill(x, y + 1, 16, 14, it[0]);
    var w = drawText(cv, it[1], x + 24, y, 2, MUTED);
    x += 24 + w + 26;
  });
  if(opts.nowFrac != null){
    cv.fill(x + 6, y - 2, 3, 20, MARK);
    drawText(cv, "зараз", x + 18, y, 2, MUTED);
  }
}

function paint(st){
  return st === "on" ? ON : st === "off" ? OFF : st === "maybe" ? MAYBE : NONE;
}

function cleanText(v){ return String(v || "").replace(/[^\d.: \u0430-\u044f\u0456\u0457\u0454\u0491]/g, ""); }
function drawTime(cv, W, pad, opts){
  var t = cleanText(opts.time).trim();
  if(t) drawText(cv, t, W - pad - textWidth(t, 4), 24, 4, INK);
}
function mergeRows(slots){
  var rows = [];
  var i = 0;
  while(i < slots.length){
    var st = slots[i], j = i + 1;
    while(j < slots.length && slots[j] === st) j++;
    rows.push({ a: i, b: j, st: st });
    i = j;
  }
  return rows;
}
function drawRows(cv, rows, x, y0, rowH){
  rows.forEach(function(r, idx){
    var y = y0 + idx * rowH;
    drawText(cv, T.hhmm(r.a) + "-" + T.hhmm(r.b), x, y, 2, INK);
    cv.fill(x + 168, y, 72, 14, paint(r.st));
  });
}

/** Картка доби для editMessageMedia. Підпис українською йде окремо в Telegram. */
export async function renderScheduleCardPng(opts){
  if(opts.style === "ring") return renderRing(opts);
  if(opts.style === "bars") return renderBars(opts);
  if(opts.style === "matrix" && opts.all) return renderMatrix(opts);
  return renderStrip(opts);
}

async function renderRing(opts){
  var slots = opts.slots || [];
  var rows = mergeRows(slots);
  var rowH = 26;
  var W = 760, H = Math.max(392, 40 + rows.length * rowH + 20) + LEG;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var cx = 200, cy = 196, R = 146, r = 92;
  var TAU = Math.PI * 2;
  var n = Math.max(slots.length, 1);
  for(var y = cy - R; y <= cy + R; y++){
    for(var x = cx - R; x <= cx + R; x++){
      var dx = x - cx + 0.5, dy = y - cy + 0.5;
      var d = Math.sqrt(dx * dx + dy * dy);
      if(d > R || d < r) continue;
      var a = Math.atan2(dx, -dy);
      if(a < 0) a += TAU;
      var pos = a / TAU * n;
      var idx = Math.min(n - 1, Math.floor(pos));
      var frac = pos - idx;
      if(frac < 0.07 || frac > 0.93) continue;
      cv.fill(x, y, 1, 1, paint(slots[idx]));
    }
  }
  // риски: година — довша, півгодини — коротка; підписані всі 24 години
  for(var q = 0; q < 48; q++){
    var qa = q / 48 * TAU, whole = q % 2 === 0, len = whole ? 7 : 3;
    for(var tt = 0; tt < len; tt++){
      cv.fill(Math.round(cx + Math.sin(qa) * (R + 2 + tt)), Math.round(cy - Math.cos(qa) * (R + 2 + tt)), 1, 1, whole ? INK : MUTED);
    }
  }
  for(var h = 0; h < 24; h++){
    var ang = h / 24 * TAU;
    var lab = (h < 10 ? "0" : "") + h;
    var lr = R + 22;
    var lx = cx + Math.sin(ang) * lr - textWidth(lab, 2) / 2;
    var ly = cy - Math.cos(ang) * lr - 7;
    drawText(cv, lab, Math.round(lx), Math.round(ly), 2, h % 6 === 0 ? INK : MUTED);
  }
  if(opts.nowFrac != null){
    var na = opts.nowFrac * TAU;
    for(var t = r - 8; t <= R + 6; t += 0.5){
      cv.fill(Math.round(cx + Math.sin(na) * t) - 1, Math.round(cy - Math.cos(na) * t) - 1, 3, 3, MARK);
    }
  }
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  var date = cleanText(opts.date);
  if(queue) drawText(cv, queue, cx - Math.round(textWidth(queue, 4) / 2), cy - 24, 4, INK);
  if(date) drawText(cv, date, cx - Math.round(textWidth(date, 2) / 2), cy + 16, 2, MUTED);
  var tm = cleanText(opts.time).trim();
  if(tm) drawText(cv, tm, cx - Math.round(textWidth(tm, 3) / 2), cy + 40, 3, INK);
  drawRows(cv, rows, 400, 40, rowH);
  drawLegend(cv, 28, opts);
  return encodePng(cv);
}

async function renderBars(opts){
  var slots = opts.slots || [];
  var rows = mergeRows(slots);
  var rowH = 26;
  var W = 760, pad = 28, inner = W - pad * 2;
  var top = 96, chartH = 150, base = top + chartH;
  var H = base + 60 + rows.length * rowH + 20 + LEG;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  if(queue) drawText(cv, queue, pad, 24, 4, INK);
  drawTime(cv, W, pad, opts);
  var date = cleanText(opts.date);
  if(date) drawText(cv, date, pad, 62, 2, MUTED);
  var colW = inner / 24, barW = Math.floor(colW) - 6;
  for(var h = 0; h < 24; h++){
    var x = Math.round(pad + h * colW + 3);
    cv.fill(x, top, barW, chartH, NONE);
    var off = 0, may = 0, on = 0;
    for(var k = 0; k < 2; k++){
      var st = slots[h * 2 + k];
      if(st === "off") off++; else if(st === "maybe") may++; else if(st === "on") on++;
    }
    var offH = Math.round(chartH * off / 2);
    var mayH = Math.round(chartH * may / 2);
    if(offH) cv.fill(x, base - offH, barW, offH, OFF);
    if(mayH) cv.fill(x, base - offH - mayH, barW, mayH, MAYBE);
    if(on === 2) cv.fill(x, base - 5, barW, 5, ON);
    var lab = (h < 10 ? "0" : "") + h;
    drawText(cv, lab, Math.round(pad + (h + 0.5) * colW - textWidth(lab, 2) / 2), base + 10, 2, h % 6 === 0 ? INK : MUTED);
  }
  if(opts.nowFrac != null){
    cv.fill(Math.round(pad + opts.nowFrac * inner) - 1, top - 8, 3, chartH + 16, MARK);
  }
  drawRows(cv, rows, pad, base + 44, rowH);
  drawLegend(cv, 28, opts);
  return encodePng(cv);
}

async function renderStrip(opts){
  var slots = opts.slots || [];
  var rows = mergeRows(slots);
  var W = 760, pad = 28, rowH = 26;
  var H = 180 + rows.length * rowH + LEG;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  if(queue) drawText(cv, queue, pad, 24, 4, INK);
  drawTime(cv, W, pad, opts);
  var date = cleanText(opts.date);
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
  // кожна година: риска і підпис; 0, 6, 12, 18, 24 виділені
  for(var hh = 0; hh < 24; hh++){
    cv.fill(Math.round(pad + ((hh + 0.5) / 24) * inner), stripY + 28, 1, 3, MUTED);
  }
  for(var h = 0; h <= 24; h++){
    var big = h % 6 === 0;
    var tx = Math.round(pad + (h / 24) * inner);
    cv.fill(big ? tx - 1 : tx, stripY + 28, big ? 2 : 1, big ? 9 : 5, big ? INK : MUTED);
    var lab = (h < 10 ? "0" : "") + h;
    var x = pad + (h / 24) * inner - textWidth(lab, 2) / 2;
    drawText(cv, lab, Math.round(x), stripY + 42, 2, big ? INK : MUTED);
  }
  rows.forEach(function(r, idx){
    var y = 170 + idx * rowH;
    drawText(cv, T.hhmm(r.a) + "-" + T.hhmm(r.b), pad, y, 2, INK);
    cv.fill(pad + 168, y, 72, 14, paint(r.st));
  });
  drawLegend(cv, 28, opts);
  return encodePng(cv);
}

function dim(c, k){ return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]; }

/** Усі 12 черг на добу: рядок кожної черги, 48 півгодин, своя черга в рамці, решта приглушена. */
async function renderMatrix(opts){
  var all = opts.all || {};
  var mine = String(opts.queue || "").replace(/[^\d.]/g, "");
  var W = 1030, pad = 16, labW = 40, cell = 18, GAP = 4, rowH = 26, top = 118;
  var NQ = T.QUEUES.length, bodyH = NQ * rowH;
  var periods = [];
  // період відключення, як в офіційному списку: вимкнено разом із «часом на перемикання»
  var mine48 = all[mine] || opts.slots || [];
  var run = -1;
  for(var pi = 0; pi <= mine48.length; pi++){
    var bad = pi < mine48.length && (mine48[pi] === "off" || mine48[pi] === "maybe");
    if(bad && run < 0) run = pi;
    if(!bad && run >= 0){ periods.push(T.hhmm(run) + "-" + T.hhmm(pi)); run = -1; }
  }
  var perLine = 5, lines = Math.max(1, Math.ceil(periods.length / perLine));
  var H = top + bodyH + 24 + lines * 28 + LEG;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  if(mine) drawText(cv, mine, pad, 24, 4, INK);
  drawTime(cv, W, pad, opts);
  var date = cleanText(opts.date);
  if(date) drawText(cv, date, pad, 62, 2, MUTED);
  var x0 = pad + labW, HW = cell * 2;
  function xh(h){ return x0 + h * (HW + GAP) + (h > 0 && h % 6 === 0 ? 0 : 0); }
  var TOTAL = 24 * (HW + GAP) - GAP;
  var HEAD = [27, 33, 41], LINE = [70, 78, 88];
  // шапка: година, а «00» дрібно угорі (початок години)
  cv.fill(x0, top - 40, TOTAL, 32, HEAD);
  for(var h = 0; h < 24; h++){
    var big = h % 6 === 0;
    var bx = xh(h);
    var hl = (h < 10 ? "0" : "") + h;
    var tw = textWidth(hl, 2) + 2 + textWidth("00", 1);
    var tx = bx + Math.round((HW - tw) / 2);
    drawText(cv, hl, tx, top - 31, 2, big ? INK : MUTED);
    drawText(cv, "00", tx + textWidth(hl, 2) + 2, top - 31, 1, MUTED);
    cv.fill(bx - 2, top - 40, 2, 32, BG);
  }
  T.QUEUES.forEach(function(q, i){
    var y = top + i * rowH;
    var slots = all[q] || [];
    var own = q === mine;
    var k = own ? 1 : 0.5;
    drawText(cv, q, pad, y + 6, 2, own ? INK : MUTED);
    for(var sIdx = 0; sIdx < 48; sIdx++){
      var col = slots[sIdx] ? paint(slots[sIdx]) : NONE;
      cv.fill(xh(Math.floor(sIdx / 2)) + (sIdx % 2) * cell, y, cell - 1, rowH - 2, dim(col, k));
    }
    if(own){
      var wTot = TOTAL;
      cv.fill(x0 - 3, y - 3, wTot + 6, 2, MARK);
      cv.fill(x0 - 3, y + rowH - 1, wTot + 6, 2, MARK);
      cv.fill(x0 - 3, y - 3, 2, rowH + 2, MARK);
      cv.fill(x0 + wTot + 1, y - 3, 2, rowH + 2, MARK);
    }
  });
  // кожні 6 годин тонка світла риска посеред проміжку
  for(var hl = 6; hl < 24; hl += 6){
    cv.fill(xh(hl) - 3, top - 2, 1, bodyH + 2, MUTED);
  }
  if(opts.nowFrac != null){
    var nf = opts.nowFrac * 48, nh = Math.min(23, Math.floor(nf / 2));
    var nx = Math.round(xh(nh) + (nf - nh * 2) * cell);
    cv.fill(nx - 1, top - 42, 3, bodyH + 44, MARK);
  }
  // точні періоди відключень своєї черги
  var ly = top + bodyH + 20;
  periods.forEach(function(t, i){
    var px = pad + (i % perLine) * 190, py = ly + Math.floor(i / perLine) * 28;
    cv.fill(px, py, 12, 14, OFF);
    drawText(cv, t, px + 18, py, 2, INK);
  });
  drawLegend(cv, 16, opts);
  return encodePng(cv);
}
