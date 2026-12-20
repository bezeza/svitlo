import * as T from "../../scripts/svitlo-text.js";
import { createCanvas, drawText, textWidth, encodePng, themeColors } from "./chart.mjs";

// кольори поточної теми; applyTheme викликається перед кожним малюванням (воно синхронне до encodePng)
var light, BG, INK, MUTED, SOFT, ON, OFF, MAYBE, NONE, MARK, PANEL, GRID, OWN, CALM;
function applyTheme(name){
  light = name === "light";
  var base = themeColors(name);
  BG = base.bg; INK = base.ink; MUTED = base.muted;
  SOFT = light ? [70, 80, 96] : [196, 204, 214];
  ON = light ? [255, 255, 255] : [61, 220, 132]; // у світлій темі «є світло» біле
  OFF = light ? [220, 59, 59] : [255, 107, 107];
  MAYBE = [251, 191, 36];
  NONE = light ? [196, 202, 212] : [48, 54, 61];
  MARK = light ? [17, 24, 39] : [240, 243, 246];
  PANEL = light ? [242, 244, 248] : [22, 28, 37];
  GRID = light ? [150, 160, 175] : [58, 68, 82];
  OWN = light ? [188, 204, 230] : [40, 52, 70];
  CALM = light ? [255, 255, 255] : [34, 92, 66]; // спокійний «є світло» для таблиці всіх черг
}
applyTheme("dark");
/** Квадратик пояснення; білий у світлій темі отримує рамку. */
function swatch(cv, x, y, w, h, c){
  if(light) cv.fill(x - 2, y - 2, w + 4, h + 4, MUTED);
  cv.fill(x, y, w, h, c);
}

var LEG = 44;
/** Пояснення кольорів унизу картки. */
function drawLegend(cv, pad, opts){
  var y = cv.h - 34, x = pad;
  var items = [[ON, "є світло"], [OFF, "немає"], [MAYBE, "перемикання, світла може не бути"]];
  items.forEach(function(it){
    swatch(cv, x, y + 1, 16, 14, it[0]);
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
    swatch(cv, x + 168, y, 72, 14, paint(r.st));
  });
}

/** Картка доби для editMessageMedia. Підпис українською йде окремо в Telegram. */
export async function renderScheduleCardPng(opts){
  applyTheme(opts.theme);
  if(opts.style === "ring") return renderRing(opts);
  if(opts.style === "spiral") return renderSpiral(opts);
  if(opts.style === "bars") return renderBars(opts);
  if(opts.style === "matrix" && opts.all) return renderMatrix(opts);
  return renderStrip(opts);
}

/** Кільце доби з псевдообʼємом: темна копія знизу і світла кромка згори. Одна вибірка на піксель, краї згладжені за відстанню (дешево для CPU воркера). */
function draw3dRing(cv, slots, cx, cy, R, r, depth){
  var TAU = Math.PI * 2, n = Math.max(slots.length, 1);
  var tones = slots.map(function(st){
    var c = paint(st);
    return {
      top: c,
      rim: c.map(function(v){ return Math.round(v + (255 - v) * 0.35); }),
      side: c.map(function(v){ return Math.round(v * 0.45); })
    };
  });
  function clamp(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
  /** Кладе піксель кільця з центром (cx, oy) поверх того, що вже намальовано. */
  function layer(oy, isTop){
    for(var y = oy - R - 1; y <= oy + R + 1; y++){
      var dy = y + 0.5 - oy;
      for(var x = cx - R - 1; x <= cx + R + 1; x++){
        var dx = x + 0.5 - cx, d2 = dx * dx + dy * dy;
        if(d2 > (R + 1) * (R + 1) || d2 < (r - 1) * (r - 1)) continue;
        var d = Math.sqrt(d2);
        var k = clamp(R - d + 0.5) * clamp(d - r + 0.5);
        if(!k) continue;
        var a = Math.atan2(dx, -dy);
        if(a < 0) a += TAU;
        var pos = a / TAU * n, idx = Math.min(n - 1, pos | 0), frac = pos - idx;
        if(isTop) k *= clamp(Math.min(frac, 1 - frac) * (TAU / n) * d - 0.7);
        var tone = tones[idx];
        if(!k || !tone) continue;
        var c = !isTop ? tone.side : (dy < 0 && d > R - 5) || (dy > 0 && d < r + 5) ? tone.rim : tone.top;
        var o = y * (cv.w * 3 + 1) + 1 + x * 3;
        for(var j = 0; j < 3; j++) cv.raw[o + j] = Math.round(cv.raw[o + j] * (1 - k) + c[j] * k);
      }
    }
  }
  layer(cy + depth, false);
  layer(cy + Math.round(depth / 2), false);
  layer(cy, true);
}

/** Згладжений відрізок товщиною width (для рисок і позначки «зараз»). */
function line(cv, x0, y0, x1, y1, width, color){
  var vx = x1 - x0, vy = y1 - y0, len2 = vx * vx + vy * vy || 1, half = width / 2;
  for(var y = Math.floor(Math.min(y0, y1) - half - 1); y <= Math.ceil(Math.max(y0, y1) + half + 1); y++){
    for(var x = Math.floor(Math.min(x0, x1) - half - 1); x <= Math.ceil(Math.max(x0, x1) + half + 1); x++){
      if(x < 0 || y < 0 || x >= cv.w || y >= cv.h) continue;
      var t = Math.max(0, Math.min(1, ((x + 0.5 - x0) * vx + (y + 0.5 - y0) * vy) / len2));
      var k = Math.max(0, Math.min(1, half + 0.5 - Math.hypot(x + 0.5 - x0 - vx * t, y + 0.5 - y0 - vy * t)));
      if(!k) continue;
      var o = y * (cv.w * 3 + 1) + 1 + x * 3;
      for(var c = 0; c < 3; c++) cv.raw[o + c] = Math.round(cv.raw[o + c] * (1 - k) + color[c] * k);
    }
  }
}

async function renderRing(opts){
  var slots = opts.slots || [];
  var rows = mergeRows(slots);
  var rowH = 42, W = 1140, foot = 66;
  var H = Math.max(590, 60 + rows.length * rowH + 20) + foot;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var cx = 300, cy = 298, R = 207, r = 134;
  var TAU = Math.PI * 2;
  draw3dRing(cv, slots, cx, cy, R, r, 15);
  // риски: година — довша й світла, півгодини — коротка; підписані всі 24 години
  for(var q = 0; q < 48; q++){
    var qa = q / 48 * TAU, whole = q % 2 === 0, r0 = R + 19, r1 = r0 + (whole ? 11 : 4);
    line(cv, cx + Math.sin(qa) * r0, cy - Math.cos(qa) * r0, cx + Math.sin(qa) * r1, cy - Math.cos(qa) * r1, whole ? 2.6 : 1.8, whole ? INK : MUTED);
  }
  for(var h = 0; h < 24; h++){
    var ang = h / 24 * TAU, lab = (h < 10 ? "0" : "") + h, lr = R + 52;
    drawText(cv, lab, Math.round(cx + Math.sin(ang) * lr - textWidth(lab, 5) / 2), Math.round(cy - Math.cos(ang) * lr - 10), 5, h % 3 === 0 ? INK : SOFT);
  }
  if(opts.nowFrac != null){
    var na = opts.nowFrac * TAU, s0 = r - 14, s1 = R + 14;
    var ends = [cx + Math.sin(na) * s0, cy - Math.cos(na) * s0, cx + Math.sin(na) * s1, cy - Math.cos(na) * s1];
    line(cv, ends[0], ends[1], ends[2], ends[3], 10, BG);
    line(cv, ends[0], ends[1], ends[2], ends[3], 5, MARK);
  }
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  var date = cleanText(opts.date);
  if(queue) drawText(cv, queue, cx - Math.round(textWidth(queue, 7) / 2), cy - 44, 7, INK);
  if(date) drawText(cv, date, cx - Math.round(textWidth(date, 5) / 2), cy + 22, 5, SOFT);
  var tm = cleanText(opts.time).trim();
  if(tm) drawText(cv, tm, cx - Math.round(textWidth(tm, 6) / 2), cy + 62, 6, INK);
  rows.forEach(function(row, idx){
    var y = 60 + idx * rowH;
    drawText(cv, T.hhmm(row.a) + " - " + T.hhmm(row.b), 640, y, 6, INK);
    swatch(cv, 950, y + 3, 120, 26, paint(row.st));
  });
  var y = H - 46, x = 42;
  [[ON, "є світло"], [OFF, "немає"], [MAYBE, "перемикання, світла може не бути"]].forEach(function(it){
    swatch(cv, x, y, 22, 22, it[0]);
    x += 34 + drawText(cv, it[1], x + 34, y + 1, 5, SOFT) + 36;
  });
  if(opts.nowFrac != null){
    line(cv, x + 6, y - 3, x + 6, y + 25, 5, MARK);
    drawText(cv, "зараз", x + 20, y + 1, 5, SOFT);
  }
  return encodePng(cv);
}

/** Спіраль на два витки: одна стрічка, радіус росте від 0:00 (всередині) до 24:00 (зовні); 0 і 12 угорі. Одна вибірка на піксель. */
function drawSpiralRibbon(cv, slots, cx, cy, R, th, pitch){
  var TAU = Math.PI * 2, rEnd = R - th / 2, rStart = rEnd - 2 * pitch, hole = rStart - th / 2;
  var tones = [];
  for(var i = 0; i < 48; i++) tones.push(paint(slots[i]));
  function clamp(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
  for(var y = Math.floor(cy - R - 1); y <= Math.ceil(cy + R + 1); y++){
    var dy = y + 0.5 - cy;
    for(var x = Math.floor(cx - R - 1); x <= Math.ceil(cx + R + 1); x++){
      var dx = x + 0.5 - cx, d2 = dx * dx + dy * dy;
      if(d2 > (R + 1) * (R + 1) || d2 < (hole - 1) * (hole - 1)) continue;
      var d = Math.sqrt(d2), a = Math.atan2(dx, -dy);
      if(a < 0) a += TAU;
      var f = a / TAU, u = (d - rStart) / pitch - f, k = Math.round(u);
      if(k < 0 || k > 1) continue;
      var cov = clamp(th / 2 - Math.abs((u - k) * pitch) + 0.5);
      if(!cov) continue;
      var pos = (k + f) * 24, idx = Math.min(47, pos | 0);
      var m = pos / 2, edge = clamp(1.4 - Math.abs(m - Math.round(m)) * 2 * (TAU / 24) * d) * 0.45; // межа години
      var tone = tones[idx], o = y * (cv.w * 3 + 1) + 1 + x * 3;
      for(var j = 0; j < 3; j++){
        var col = tone[j] * (1 - edge) + BG[j] * edge;
        cv.raw[o + j] = Math.round(cv.raw[o + j] * (1 - cov) + col * cov);
      }
    }
  }
}

function lum(c){ return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }
function hoursOf(n){ return Math.floor(n / 2) + (n % 2 ? ",5" : ""); }

async function renderSpiral(opts){
  var slots = opts.slots || [];
  while(slots.length < 48) slots = slots.concat(["none"]);
  var rows = mergeRows(opts.slots || []);
  var rowH = 42, W = 1140, foot = 66;
  var H = Math.max(590, 80 + rows.length * rowH + 20) + foot;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var cx = 300, cy = 298, R = 262, th = 46, pitch = 52;
  var TAU = Math.PI * 2, rStart = R - th / 2 - 2 * pitch;
  function at(pos){ // центр стрічки в позиції pos (півгодин від 0:00)
    var f = (pos % 24) / 24, rc = rStart + pitch * pos / 24, ang = f * TAU;
    return { x: cx + Math.sin(ang) * rc, y: cy - Math.cos(ang) * rc };
  }
  drawSpiralRibbon(cv, slots, cx, cy, R, th, pitch);
  // години на стрічці: чорні на світлому, світлі на темному
  for(var h = 0; h < 24; h++){
    var pt = at(h * 2 + 1), lab = (h < 10 ? "0" : "") + h; // посередині години, а не на межі
    var dark = (lum(paint(slots[h * 2])) + lum(paint(slots[h * 2 + 1]))) / 2 > 140;
    drawText(cv, lab, Math.round(pt.x - textWidth(lab, 5) / 2), Math.round(pt.y - 10), 5, dark ? [17, 24, 39] : [240, 243, 246]);
  }
  if(opts.nowFrac != null){
    var np = opts.nowFrac * 48, na = (np % 24) / 24 * TAU, nr = rStart + pitch * np / 24;
    var e0 = nr - th / 2 - 8, e1 = nr + th / 2 + 8;
    line(cv, cx + Math.sin(na) * e0, cy - Math.cos(na) * e0, cx + Math.sin(na) * e1, cy - Math.cos(na) * e1, 10, BG);
    line(cv, cx + Math.sin(na) * e0, cy - Math.cos(na) * e0, cx + Math.sin(na) * e1, cy - Math.cos(na) * e1, 5, MARK);
  }
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  var date = cleanText(opts.date), tm = cleanText(opts.time).trim();
  if(queue) drawText(cv, queue, cx - Math.round(textWidth(queue, 7) / 2), cy - 52, 7, INK);
  if(date) drawText(cv, date, cx - Math.round(textWidth(date, 4) / 2), cy + 6, 4, SOFT);
  if(tm) drawText(cv, tm, cx - Math.round(textWidth(tm, 5) / 2), cy + 46, 5, INK);
  // підсумок доби над списком відключень
  var cnt = { on: 0, off: 0 };
  (opts.slots || []).forEach(function(st){ if(st === "on") cnt.on++; else if(st === "off") cnt.off++; });
  var cuts = rows.filter(function(r){ return r.st === "off"; }).length;
  if((opts.slots || []).length){
    var sx = 640, sy = 18;
    sx += 14 + drawText(cv, "-" + hoursOf(cnt.off), sx, sy, 5, OFF);
    sx += 20 + drawText(cv, String(cuts), sx, sy, 5, MAYBE);
    drawText(cv, "+" + hoursOf(cnt.on), sx + 20, sy, 5, light ? [22, 140, 84] : ON); // білий «є» не видно на світлому
  }
  rows.forEach(function(row, idx){
    var y = 72 + idx * rowH;
    drawText(cv, T.hhmm(row.a) + " - " + T.hhmm(row.b), 640, y, 6, INK);
    swatch(cv, 950, y + 3, 120, 26, paint(row.st));
  });
  var y = H - 46, x = 42;
  [[ON, "є світло"], [OFF, "немає"], [MAYBE, "перемикання, світла може не бути"]].forEach(function(it){
    swatch(cv, x, y, 22, 22, it[0]);
    x += 34 + drawText(cv, it[1], x + 34, y + 1, 5, SOFT) + 36;
  });
  if(opts.nowFrac != null){
    line(cv, x + 6, y - 3, x + 6, y + 25, 5, MARK);
    drawText(cv, "зараз", x + 20, y + 1, 5, SOFT);
  }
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
    cv.fill(x, top, barW, chartH, light ? ON : NONE); // у світлій темі «є світло» — біла колонка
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
    swatch(cv, pad + 168, y, 72, 14, paint(r.st));
  });
  drawLegend(cv, 28, opts);
  return encodePng(cv);
}

function dim(c, k){ return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]; }

/** Усі 12 черг на добу. «Є світло» спокійне, відключення яскраві; своя черга вища; праворуч години без світла. */
async function renderMatrix(opts){
  var all = opts.all || {};
  var mine = String(opts.queue || "").replace(/[^\d.]/g, "");
  function faded(c){ return light ? c.map(function(v, j){ return Math.round(v * 0.55 + BG[j] * 0.45); }) : dim(c, 0.68); }
  var pad = 28, labW = 82, cell = 23, HW = cell * 2, sumW = 150, pairGap = 14;
  var TOTAL = 24 * HW, x0 = pad + labW, W = x0 + TOTAL + 16 + sumW + pad;
  var nowSlot = opts.nowFrac != null ? Math.min(47, Math.floor(opts.nowFrac * 48)) : null;
  var top = nowSlot != null ? 252 : 176;
  // рядки: своя черга вища, між парами черг відступ
  var rows = [], y = top;
  T.QUEUES.forEach(function(q, i){
    var h = q === mine ? 52 : 38;
    rows.push({ q: q, y: y, h: h });
    y += h + 4 + (i % 2 ? pairGap : 0);
  });
  var bottom = y - pairGap - 4;
  var periods = [], mine48 = all[mine] || opts.slots || [], run = -1;
  for(var pi = 0; pi <= mine48.length; pi++){
    var bad = pi < mine48.length && (mine48[pi] === "off" || mine48[pi] === "maybe");
    if(bad && run < 0) run = pi;
    if(!bad && run >= 0){ periods.push(T.hhmm(run) + " - " + T.hhmm(pi)); run = -1; }
  }
  var perLine = 5, lines = Math.max(1, Math.ceil(periods.length / perLine));
  var periodsY = bottom + 66, legendY = mine ? periodsY + 40 + lines * 52 + 24 : periodsY;
  var H = legendY + 50;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var tx = pad + drawText(cv, "Усі черги", pad, 30, 7, INK) + 28;
  var date = cleanText(opts.date);
  if(date) drawText(cv, date, tx, 46, 6, SOFT);
  var tm = cleanText(opts.time).trim();
  if(tm) drawText(cv, tm, W - pad - textWidth(tm, 6), 46, 6, INK);

  // головне для власника картки: що зараз і до котрої
  if(nowSlot != null && mine48[nowSlot]){
    var cur = mine48[nowSlot], till = nowSlot + 1;
    while(till < mine48.length && mine48[till] === cur) till++;
    var word = cur === "on" ? "є світло" : cur === "off" ? "немає світла" : "перемикання";
    cv.fill(pad - 12, 104, W - 2 * pad + 24, 70, PANEL);
    if(light && cur === "on") cv.fill(pad - 12, 104, 14, 70, MUTED);
    cv.fill(pad - 10, 106, cur === "on" && light ? 10 : 12, 66, cur === "on" && !light ? ON : paint(cur));
    drawText(cv, "Черга " + mine + " зараз: " + word + (till >= 48 ? " до кінця доби" : " до " + T.hhmm(till)), pad + 20, 124, 6, INK);
  }
  function axis(ay){
    cv.fill(x0, ay, TOTAL, 40, PANEL);
    for(var h = 0; h <= 24; h += 1){
      if(h === 24) break;
      var hl = (h < 10 ? "0" : "") + h;
      drawText(cv, hl, x0 + h * HW + Math.round((HW - textWidth(hl, 5)) / 2), ay + 10, 5, h % 3 === 0 ? INK : MUTED);
    }
  }
  axis(top - 52);
  axis(bottom + 8);
  drawText(cv, "немає", x0 + TOTAL + 16 + Math.round((sumW - textWidth("немає", 5)) / 2), top - 42, 5, SOFT);

  rows.forEach(function(row){
    var slots = all[row.q] || [];
    var own = row.q === mine;
    if(own) cv.fill(pad - 12, row.y - 6, W - 2 * pad + 24, row.h + 12, OWN);
    var scale = own ? 6 : 5;
    drawText(cv, row.q, pad, row.y + Math.round(row.h / 2) - (own ? 16 : 11), scale, own ? INK : SOFT);
    var off = 0;
    for(var i = 0; i < 48; i++){
      var st = slots[i];
      if(st === "off") off++;
      var col = st === "on" ? CALM : paint(st);
      if(nowSlot != null && i < nowSlot) col = faded(col); // минуле пригашене
      var x = x0 + i * cell, w = i % 2 ? cell - 1 : cell;
      cv.fill(x, row.y, w, row.h - 5, col);
      if(light && i % 2) cv.fill(x + w, row.y, 1, row.h - 5, GRID); // межі годин на білому
      cv.fill(x, row.y, w, 2, col.map(function(v){ return Math.round(v + (255 - v) * 0.22); }));
      cv.fill(x, row.y + row.h - 5, w, 5, dim(col, light ? 0.75 : 0.55));
    }
    var sum = slots.length ? String(off / 2).replace(".", ",") + " год" : "-";
    drawText(cv, sum, x0 + TOTAL + 6 + sumW - textWidth(sum, scale), row.y + Math.round(row.h / 2) - (own ? 16 : 11), scale, own ? INK : SOFT);
  });
  // тонкі лінії кожні 6 годин
  for(var g = 6; g < 24; g += 6) cv.fill(x0 + g * HW - 2, top - 8, 3, bottom - top + 14, GRID);
  if(opts.nowFrac != null){
    var nx = Math.round(x0 + opts.nowFrac * TOTAL);
    cv.fill(nx - 4, top - 12, 8, bottom - top + 18, BG);
    cv.fill(nx - 2, top - 12, 4, bottom - top + 18, MARK);
  }

  if(mine) drawText(cv, "Черга " + mine + ": без світла або перемикання", pad, periodsY, 5, SOFT);
  var px = pad;
  periods.forEach(function(t, i){
    if(i % perLine === 0) px = pad;
    var py = periodsY + 38 + Math.floor(i / perLine) * 52, bw = textWidth(t, 6) + 36;
    cv.fill(px, py, bw, 44, PANEL);
    cv.fill(px, py, 6, 44, OFF);
    drawText(cv, t, px + 22, py + 7, 6, INK);
    px += bw + 14;
  });
  if(mine && !periods.length) drawText(cv, mine48.length ? "відключень немає" : "графіка ще немає", pad, periodsY + 46, 6, INK);

  var lx = pad;
  [[CALM, "є світло"], [OFF, "немає"], [MAYBE, "перемикання, світла може не бути"]].forEach(function(it){
    swatch(cv, lx, legendY, 22, 22, it[0]);
    lx += 34 + drawText(cv, it[1], lx + 34, legendY + 1, 5, SOFT) + 36;
  });
  if(opts.nowFrac != null){
    cv.fill(lx + 4, legendY - 3, 4, 28, MARK);
    drawText(cv, "зараз", lx + 20, legendY + 1, 5, SOFT);
  }
  return (opts.encode || encodePng)(cv);
}
