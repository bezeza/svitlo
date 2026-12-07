/** Мінімальний baseline JPEG (4:4:4) для Viber: його API приймає картинки лише в JPEG. */
var ZZ = [0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63];
var QY = [16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99];
var QC = [17,18,24,47,99,99,99,99,18,21,26,66,99,99,99,99,24,26,56,99,99,99,99,99,47,66,99,99,99,99,99,99].concat(new Array(32).fill(99));
// стандартні таблиці Гаффмана з додатка K специфікації JPEG
var DC_Y = [[0,1,5,1,1,1,1,1,1,0,0,0,0,0,0,0], [0,1,2,3,4,5,6,7,8,9,10,11]];
var DC_C = [[0,3,1,1,1,1,1,1,1,1,1,0,0,0,0,0], [0,1,2,3,4,5,6,7,8,9,10,11]];
function hex(s){ return s.match(/../g).map(function(h){ return parseInt(h, 16); }); }
var AC_Y = [[0,2,1,3,3,2,4,3,5,5,4,4,0,0,1,125], hex(
  "01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa")];
var AC_C = [[0,2,1,2,4,4,3,4,7,5,4,4,0,1,2,119], hex(
  "000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa")];

function codes(t){
  var out = [], code = 0, k = 0;
  for(var len = 1; len <= 16; len++){
    for(var i = 0; i < t[0][len - 1]; i++) out[t[1][k++]] = [code++, len];
    code <<= 1;
  }
  return out;
}
function scaled(q, quality){
  var s = quality < 50 ? 5000 / quality : 200 - quality * 2;
  return q.map(function(v){ return Math.max(1, Math.min(255, Math.floor((v * s + 50) / 100))); });
}
var COS = new Float64Array(64);
for(var u = 0; u < 8; u++) for(var x = 0; x < 8; x++) COS[u * 8 + x] = (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16);

/** cv — полотно з chart.mjs: raw із байтом фільтра на початку кожного рядка. */
export function encodeJpeg(cv, quality){
  var w = cv.w, h = cv.h, raw = cv.raw, stride = w * 3 + 1, q = quality || 90;
  var qy = scaled(QY, q), qc = scaled(QC, q);
  var out = [], bits = 0, nbits = 0;
  function byte(b){ out.push(b & 255); }
  function word(v){ byte(v >> 8); byte(v); }
  function put(code, len){
    for(var i = len - 1; i >= 0; i--){
      bits = (bits << 1) | ((code >> i) & 1);
      if(++nbits === 8){ byte(bits); if(bits === 255) byte(0); bits = 0; nbits = 0; }
    }
  }
  function seg(marker, data){ word(marker); word(data.length + 2); data.forEach(byte); }
  word(0xffd8);
  seg(0xffe0, [74,70,73,70,0,1,1,0,0,1,0,1,0,0]);
  seg(0xffdb, [0].concat(ZZ.map(function(i){ return qy[i]; })));
  seg(0xffdb, [1].concat(ZZ.map(function(i){ return qc[i]; })));
  seg(0xffc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  [[0x00, DC_Y], [0x10, AC_Y], [0x01, DC_C], [0x11, AC_C]].forEach(function(t){ seg(0xffc4, [t[0]].concat(t[1][0], t[1][1])); });
  seg(0xffda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);

  var dcy = codes(DC_Y), acy = codes(AC_Y), dcc = codes(DC_C), acc = codes(AC_C);
  var blocks = [new Float64Array(64), new Float64Array(64), new Float64Array(64)];
  var tmp = new Float64Array(64), co = new Int32Array(64), prev = [0, 0, 0];
  // суцільні блоки (більшість картки) повторюються: DC рахується без DCT
  function transform(src, quant){
    var flat = true, i, u, v, x, s;
    for(i = 1; i < 64; i++) if(src[i] !== src[0]){ flat = false; break; }
    if(flat){ co.fill(0); co[0] = Math.round(src[0] * 8 / quant[0]); return; }
    for(v = 0; v < 8; v++) for(u = 0; u < 8; u++){
      for(s = 0, x = 0; x < 8; x++) s += src[v * 8 + x] * COS[u * 8 + x];
      tmp[v * 8 + u] = s;
    }
    for(u = 0; u < 8; u++) for(v = 0; v < 8; v++){
      for(s = 0, x = 0; x < 8; x++) s += tmp[x * 8 + u] * COS[v * 8 + x];
      co[v * 8 + u] = Math.round(s / quant[v * 8 + u]);
    }
  }
  function value(table, run, v){
    var a = Math.abs(v), size = 0;
    while(a){ size++; a >>= 1; }
    var c = table[(run << 4) | size];
    put(c[0], c[1]);
    if(size) put(v < 0 ? v + (1 << size) - 1 : v, size);
  }
  function encode(n, quant, dc, ac){
    transform(blocks[n], quant);
    value(dc, 0, co[0] - prev[n]);
    prev[n] = co[0];
    var run = 0;
    for(var k = 1; k < 64; k++){
      var v = co[ZZ[k]];
      if(!v){ run++; continue; }
      while(run > 15){ put(ac[0xf0][0], ac[0xf0][1]); run -= 16; }
      value(ac, run, v);
      run = 0;
    }
    if(run) put(ac[0][0], ac[0][1]);
  }
  for(var by = 0; by < h; by += 8){
    for(var bx = 0; bx < w; bx += 8){
      for(var yy = 0; yy < 8; yy++){
        var row = Math.min(h - 1, by + yy) * stride + 1;
        for(var xx = 0; xx < 8; xx++){
          var o = row + Math.min(w - 1, bx + xx) * 3, r = raw[o], g = raw[o + 1], b = raw[o + 2], i = yy * 8 + xx;
          blocks[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          blocks[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          blocks[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      encode(0, qy, dcy, acy);
      encode(1, qc, dcc, acc);
      encode(2, qc, dcc, acc);
    }
  }
  if(nbits) put((1 << (8 - nbits)) - 1, 8 - nbits);
  word(0xffd9);
  return new Uint8Array(out);
}
