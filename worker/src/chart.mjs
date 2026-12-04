/** Маленька PNG-діаграма тижня без шрифтів і wasm. Підпис українською лишається в тексті Telegram. */
import { FONTS } from "./font-data.mjs";

export var BG = [13, 17, 23];
var BAR = [255, 107, 107];
export var INK = [240, 243, 246];
export var MUTED = [139, 148, 158];

export function createCanvas(w, h){
  var raw = new Uint8Array((w * 3 + 1) * h);
  function set(x, y, c){
    if(x < 0 || y < 0 || x >= w || y >= h) return;
    var o = y * (w * 3 + 1) + 1 + x * 3;
    raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
  }
  function fill(x, y, rw, rh, c){
    x = Math.round(x); y = Math.round(y); rw = Math.round(rw); rh = Math.round(rh);
    var x0 = Math.max(0, x), y0 = Math.max(0, y);
    var x1 = Math.min(w, x + rw), y1 = Math.min(h, y + rh);
    for(var yy = y0; yy < y1; yy++){
      for(var xx = x0; xx < x1; xx++) set(xx, yy, c);
    }
  }
  return { raw: raw, fill: fill, w: w, h: h };
}
var glyphCache = {};
function glyph(scale, ch){
  var set = FONTS[scale] || FONTS[2];
  var key = scale + ch;
  if(glyphCache[key]) return glyphCache[key];
  var g = set.g[ch] || set.g[" "];
  var bin = g[5] ? atob(g[5]) : "";
  var px = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);
  glyphCache[key] = { adv: g[0], xo: g[1], yo: g[2], w: g[3], h: g[4], px: px };
  return glyphCache[key];
}
/** Текст справжнім шрифтом Inter (заздалегідь згладжені літери). y — верх великої літери. */
export function drawText(cv, str, x, y, scale, color){
  var cx = x;
  for(var i = 0; i < str.length; i++){
    var g = glyph(scale, str[i]);
    var gx0 = Math.round(cx + g.xo), gy0 = Math.round(y + g.yo);
    for(var gy = 0; gy < g.h; gy++){
      var py = gy0 + gy;
      if(py < 0 || py >= cv.h) continue;
      for(var gx = 0; gx < g.w; gx++){
        var a = g.px[gy * g.w + gx];
        if(!a) continue;
        var pxx = gx0 + gx;
        if(pxx < 0 || pxx >= cv.w) continue;
        var o = py * (cv.w * 3 + 1) + 1 + pxx * 3, k = a / 255;
        cv.raw[o] = Math.round(cv.raw[o] * (1 - k) + color[0] * k);
        cv.raw[o + 1] = Math.round(cv.raw[o + 1] * (1 - k) + color[1] * k);
        cv.raw[o + 2] = Math.round(cv.raw[o + 2] * (1 - k) + color[2] * k);
      }
    }
    cx += g.adv;
  }
  return cx - x;
}
export function textWidth(str, scale){
  var w = 0;
  for(var i = 0; i < str.length; i++) w += glyph(scale, str[i]).adv;
  return Math.round(w);
}

function crc32(buf){
  var c = ~0;
  for(var i = 0; i < buf.length; i++){
    c ^= buf[i];
    for(var k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function u32(n){ return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
function chunk(type, data){
  var head = [type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)];
  var crcIn = new Uint8Array(4 + data.length);
  crcIn.set(head, 0);
  crcIn.set(data, 4);
  var c = crc32(crcIn);
  var out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  out.set(head, 4);
  out.set(data, 8);
  out.set(u32(c), 8 + data.length);
  return out;
}
async function zlibDeflate(raw){
  var stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function encodePng(cv){
  var ihdr = new Uint8Array(13);
  ihdr.set(u32(cv.w), 0);
  ihdr.set(u32(cv.h), 4);
  ihdr[8] = 8; ihdr[9] = 2;
  var sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  var parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", await zlibDeflate(cv.raw)), chunk("IEND", new Uint8Array(0))];
  var len = parts.reduce(function(s, p){ return s + p.length; }, 0);
  var png = new Uint8Array(len);
  var o = 0;
  parts.forEach(function(p){ png.set(p, o); o += p.length; });
  return png;
}

/** Кольори тла й тексту для темної та світлої теми. */
export function themeColors(name){
  return name === "light"
    ? { bg: [226, 231, 238], ink: [17, 24, 39], muted: [100, 108, 122], bar: [220, 59, 59] }
    : { bg: BG, ink: INK, muted: MUTED, bar: BAR };
}

export async function renderWeekChartPng(opts){
  var th = themeColors(opts.theme);
  var days = opts.days || [];
  var W = 720, H = 420, pad = 40;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, th.bg);
  var max = 1;
  days.forEach(function(d){ if(d.hours > max) max = d.hours; });
  var base = 320, chartH = 210, gap = 18;
  var n = Math.max(days.length, 1);
  var barW = Math.floor((W - pad * 2 - gap * (n - 1)) / n);
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  if(queue) drawText(cv, queue, pad, 28, 3, th.ink);
  days.forEach(function(d, i){
    var x = pad + i * (barW + gap);
    var h = Math.max(6, Math.round((d.hours / max) * chartH));
    cv.fill(x, base - h, barW, h, th.bar);
    var lab = String(d.label == null ? "" : d.label);
    var lw = textWidth(lab, 2);
    drawText(cv, lab, x + Math.floor((barW - lw) / 2), base - h - 22, 2, th.ink);
    var name = String(d.name || "");
    var nw = textWidth(name, 2);
    drawText(cv, name, x + Math.floor((barW - nw) / 2), base + 16, 2, th.muted);
  });
  return encodePng(cv);
}
