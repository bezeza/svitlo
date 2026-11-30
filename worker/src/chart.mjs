/** Маленька PNG-діаграма тижня без шрифтів і wasm. Підпис українською лишається в тексті Telegram. */
var FONT = {
  " ": [0,0,0,0,0,0,0],
  "-": [0,0,0,31,0,0,0],
  ":": [0,12,12,0,12,12,0],
  ".": [0,0,0,0,0,12,12],
  ",": [0,0,0,0,0,6,4],
  "0": [14,17,19,21,25,17,14],
  "1": [4,12,4,4,4,4,14],
  "2": [14,17,1,2,4,8,31],
  "3": [14,17,1,6,1,17,14],
  "4": [2,6,10,18,31,2,2],
  "5": [31,16,30,1,1,17,14],
  "6": [6,8,16,30,17,17,14],
  "7": [31,1,2,4,8,8,8],
  "8": [14,17,17,14,17,17,14],
  "9": [14,17,17,15,1,2,12],
  "н": [17,17,31,17,17,17,17],
  "д": [14,4,4,4,31,17,31],
  "п": [31,17,17,17,17,17,17],
  "в": [30,17,17,30,17,17,30],
  "т": [31,4,4,4,4,4,4],
  "с": [14,17,16,16,16,17,14],
  "р": [30,17,17,30,16,16,16],
  "ч": [17,17,17,15,1,1,1],
  "б": [15,16,16,30,17,17,14],
  "з": [30,1,1,14,1,1,30],
  "о": [14,17,17,17,17,17,14]
};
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
    var x0 = Math.max(0, x), y0 = Math.max(0, y);
    var x1 = Math.min(w, x + rw), y1 = Math.min(h, y + rh);
    for(var yy = y0; yy < y1; yy++){
      for(var xx = x0; xx < x1; xx++) set(xx, yy, c);
    }
  }
  return { raw: raw, fill: fill, w: w, h: h };
}
export function drawText(cv, str, x, y, scale, color){
  var cx = x;
  for(var i = 0; i < str.length; i++){
    var g = FONT[str[i]] || FONT[" "];
    for(var gy = 0; gy < 7; gy++){
      var bits = g[gy];
      for(var gx = 0; gx < 5; gx++){
        if(bits & (1 << (4 - gx))) cv.fill(cx + gx * scale, y + gy * scale, scale, scale, color);
      }
    }
    cx += 6 * scale;
  }
  return cx - x;
}
export function textWidth(str, scale){ return str.length * 6 * scale - scale; }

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

export async function renderWeekChartPng(opts){
  var days = opts.days || [];
  var W = 720, H = 420, pad = 40;
  var cv = createCanvas(W, H);
  cv.fill(0, 0, W, H, BG);
  var max = 1;
  days.forEach(function(d){ if(d.hours > max) max = d.hours; });
  var base = 320, chartH = 210, gap = 18;
  var n = Math.max(days.length, 1);
  var barW = Math.floor((W - pad * 2 - gap * (n - 1)) / n);
  var queue = String(opts.queue || "").replace(/[^\d.]/g, "");
  if(queue) drawText(cv, queue, pad, 28, 3, INK);
  days.forEach(function(d, i){
    var x = pad + i * (barW + gap);
    var h = Math.max(6, Math.round((d.hours / max) * chartH));
    cv.fill(x, base - h, barW, h, BAR);
    var lab = String(d.label == null ? "" : d.label);
    var lw = textWidth(lab, 2);
    drawText(cv, lab, x + Math.floor((barW - lw) / 2), base - h - 22, 2, INK);
    var name = String(d.name || "");
    var nw = textWidth(name, 2);
    drawText(cv, name, x + Math.floor((barW - nw) / 2), base + 16, 2, MUTED);
  });
  return encodePng(cv);
}
