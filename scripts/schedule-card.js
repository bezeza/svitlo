"use strict";
var fs = require("fs");
var path = require("path");
var { Resvg } = require("@resvg/resvg-js");

var FONT_DIR = path.join(__dirname, "fonts");
var W = 1080;
var PAD = 56;

function esc(s){
  return String(s).replace(/[&<>"]/g, function(c){
    return { "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;" }[c];
  });
}
function pad(n){ return (n<10?"0":"")+n; }
function hhmm(slot){
  if(slot>=48) return "24:00";
  var m = slot*30;
  return pad(Math.floor(m/60)%24)+":"+pad(m%60);
}
function spanLabel(a,b){ return hhmm(a)+"–"+hhmm(b); }
function durMin(mins){
  mins = Math.max(0, Math.round(mins));
  var h = Math.floor(mins/60), m = mins%60;
  if(h && m) return h+" год "+m+" хв";
  if(h) return h+" год";
  return m+" хв";
}
function totalsLine(slots){
  var off = 0, may = 0;
  for(var i=0;i<slots.length;i++){
    if(slots[i]==="off") off++;
    else if(slots[i]==="maybe") may++;
  }
  var parts = [];
  if(off) parts.push("без світла "+durMin(off*30));
  if(may) parts.push("перемикання "+durMin(may*30));
  return parts.length ? parts.join(", ") : "без відключень";
}
function merge(slots){
  var res = [], i = 0;
  while(i<slots.length){
    var st = slots[i], j = i+1;
    while(j<slots.length && slots[j]===st) j++;
    res.push({ a:i, b:j, st:st });
    i = j;
  }
  return res;
}
function statusWord(st){
  return st==="on"?"Є світло":st==="off"?"Немає":st==="maybe"?"Перемикання":"Немає даних";
}
function statusColor(st){
  return st==="on"?"#3ddc84":st==="off"?"#ff6b6b":st==="maybe"?"#fbbf24":"#8b949e";
}
function fillFor(st){
  if(st==="on") return "#3ddc84";
  if(st==="off") return "url(#pat-off)";
  if(st==="maybe") return "url(#pat-maybe)";
  return "url(#pat-none)";
}

function cardSvg(opts){
  var slots = opts.slots;
  var rows = merge(slots);
  var rowH = 68;
  var headerH = 248;
  var stripBlock = 128;
  var H = PAD + headerH + stripBlock + rows.length*rowH + 88;
  var inner = W - PAD*2;
  var x0 = PAD;
  var y = PAD;
  var parts = [];
  parts.push(
    '<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'">',
    "<defs>",
    '<pattern id="pat-off" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#ff6b6b"/><rect width="3" height="8" fill="#ffffff" opacity="0.42"/></pattern>',
    '<pattern id="pat-maybe" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#fbbf24"/><rect width="3" height="8" fill="#1c1404" opacity="0.45"/></pattern>',
    '<pattern id="pat-none" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#232a33"/><rect width="2" height="8" fill="#8b949e" opacity="0.45"/></pattern>',
    "</defs>",
    '<rect width="'+W+'" height="'+H+'" fill="#0d1117"/>',
    '<text x="'+x0+'" y="'+(y+28)+'" fill="#8b949e" font-family="Noto Sans" font-size="22">Світло · Полтавська область</text>',
    '<text x="'+x0+'" y="'+(y+92)+'" fill="#f0f3f6" font-family="Noto Sans" font-size="54" font-weight="700">'+esc(opts.queueLabel)+'</text>',
    '<text x="'+x0+'" y="'+(y+142)+'" fill="#f0f3f6" font-family="Noto Sans" font-size="32">'+esc(opts.dateLabel)+'</text>',
    '<text x="'+x0+'" y="'+(y+186)+'" fill="#8b949e" font-family="Noto Sans" font-size="24">'+esc(opts.totals)+'</text>'
  );
  y += headerH;
  var stripH = 52;
  var cellW = inner/48;
  parts.push('<rect x="'+x0+'" y="'+y+'" width="'+inner+'" height="'+stripH+'" rx="10" fill="#232a33"/>');
  for(var i=0;i<48;i++){
    parts.push('<rect x="'+(x0+i*cellW)+'" y="'+y+'" width="'+(cellW+0.4)+'" height="'+stripH+'" fill="'+fillFor(slots[i])+'"/>');
  }
  parts.push('<rect x="'+x0+'" y="'+y+'" width="'+inner+'" height="'+stripH+'" rx="10" fill="none" stroke="#30363d"/>');
  if(opts.nowFrac!=null){
    var nx = x0 + opts.nowFrac*inner;
    parts.push('<line x1="'+nx+'" y1="'+(y-6)+'" x2="'+nx+'" y2="'+(y+stripH+6)+'" stroke="#f0f3f6" stroke-width="3"/>');
    parts.push('<circle cx="'+nx+'" cy="'+(y-6)+'" r="7" fill="#f0f3f6"/>');
  }
  y += stripH + 28;
  for(var h=0;h<=24;h++){
    var lx = x0 + (h/24)*inner;
    var anchor = h===0?"start":h===24?"end":"middle";
    parts.push('<text x="'+lx+'" y="'+y+'" fill="#8b949e" font-family="JetBrains Mono" font-size="16" text-anchor="'+anchor+'">'+pad(h===24?24:h)+'</text>');
  }
  y += 36;
  rowsLoop:
  for(var r=0;r<rows.length;r++){
    var w = rows[r];
    var ry = y + r*rowH;
    if(r>0) parts.push('<line x1="'+x0+'" y1="'+ry+'" x2="'+(W-PAD)+'" y2="'+ry+'" stroke="#30363d"/>');
    parts.push('<text x="'+x0+'" y="'+(ry+40)+'" fill="#f0f3f6" font-family="JetBrains Mono" font-size="26">'+esc(spanLabel(w.a,w.b))+'</text>');
    var trackX = x0 + 250;
    var trackW = inner - 250 - 220;
    var trackY = ry + 24;
    parts.push('<rect x="'+trackX+'" y="'+trackY+'" width="'+trackW+'" height="14" rx="7" fill="#232a33"/>');
    var segX = trackX + (w.a/48)*trackW;
    var segW = Math.max(4, ((w.b-w.a)/48)*trackW);
    parts.push('<rect x="'+segX+'" y="'+trackY+'" width="'+segW+'" height="14" rx="7" fill="'+fillFor(w.st)+'"/>');
    if(opts.nowFrac!=null && opts.nowFrac>=w.a/48 && opts.nowFrac<w.b/48){
      var kx = trackX + opts.nowFrac*trackW;
      parts.push('<circle cx="'+kx+'" cy="'+(trackY+7)+'" r="8" fill="#ffffff" stroke="#111111" stroke-width="2"/>');
    }
    parts.push('<text x="'+(W-PAD)+'" y="'+(ry+42)+'" fill="'+statusColor(w.st)+'" font-family="Noto Sans" font-size="26" font-weight="700" text-anchor="end">'+esc(statusWord(w.st))+'</text>');
  }
  y += rows.length*rowH + 28;
  parts.push('<text x="'+x0+'" y="'+(y+8)+'" fill="#8b949e" font-family="Noto Sans" font-size="20">'+esc(opts.footer)+'</text>');
  parts.push("</svg>");
  return parts.join("");
}

function renderSchedulePng(opts){
  var svg = cardSvg(opts);
  var resvg = new Resvg(svg, {
    font: {
      fontFiles: [
        path.join(FONT_DIR, "NotoSans-Regular.ttf"),
        path.join(FONT_DIR, "NotoSans-Bold.ttf"),
        path.join(FONT_DIR, "JetBrainsMono-Regular.ttf")
      ],
      loadSystemFonts: false,
      defaultFontFamily: "Noto Sans"
    }
  });
  return Buffer.from(resvg.render().asPng());
}

function weekSvg(opts){
  var days = opts.days;
  var W = 1080, H = 720, PAD = 56;
  var max = 1;
  days.forEach(function(d){ if(d.hours > max) max = d.hours; });
  var parts = [];
  parts.push('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'">');
  parts.push('<rect width="'+W+'" height="'+H+'" fill="#0d1117"/>');
  parts.push('<text x="'+PAD+'" y="78" fill="#8b949e" font-family="Noto Sans" font-size="22">Світло · тиждень</text>');
  parts.push('<text x="'+PAD+'" y="136" fill="#f0f3f6" font-family="Noto Sans" font-size="48" font-weight="700">'+esc(opts.queueLabel)+'</text>');
  parts.push('<text x="'+PAD+'" y="180" fill="#8b949e" font-family="Noto Sans" font-size="24">Години без світла за день</text>');
  var baseY = 560, chartH = 300, gap = 24;
  var barW = (W - PAD*2 - gap*(days.length-1)) / days.length;
  days.forEach(function(d, i){
    var x = PAD + i*(barW+gap);
    var h = Math.max(4, (d.hours/max)*chartH);
    parts.push('<rect x="'+x+'" y="'+(baseY-h)+'" width="'+barW+'" height="'+h+'" rx="8" fill="#ff6b6b"/>');
    parts.push('<text x="'+(x+barW/2)+'" y="'+(baseY-h-12)+'" fill="#f0f3f6" font-family="Noto Sans" font-size="22" text-anchor="middle">'+esc(d.label)+'</text>');
    parts.push('<text x="'+(x+barW/2)+'" y="'+(baseY+36)+'" fill="#8b949e" font-family="Noto Sans" font-size="20" text-anchor="middle">'+esc(d.name)+'</text>');
  });
  parts.push('<text x="'+PAD+'" y="'+(H-36)+'" fill="#8b949e" font-family="Noto Sans" font-size="20">'+esc(opts.footer)+'</text>');
  parts.push('</svg>');
  return parts.join("");
}
function renderWeekPng(opts){
  var svg = weekSvg(opts);
  var resvg = new Resvg(svg, {
    font: {
      fontFiles: [
        path.join(FONT_DIR, "NotoSans-Regular.ttf"),
        path.join(FONT_DIR, "NotoSans-Bold.ttf")
      ],
      loadSystemFonts: false,
      defaultFontFamily: "Noto Sans"
    }
  });
  return Buffer.from(resvg.render().asPng());
}
module.exports = {
  renderSchedulePng: renderSchedulePng,
  renderWeekPng: renderWeekPng,
  totalsLine: totalsLine,
  cardSvg: cardSvg
};
