// Світло · Полтавська область: віджет для iPhone (застосунок Scriptable).
// Черга пишеться в параметрі віджета, наприклад 6.2. Проєкт неофіційний.

// ті самі джерела, поріг свіжості та коди, що в Android-віджеті
const URLS = [
  "https://raw.githubusercontent.com/bezeza/svitlo/main/data/poe.json",
  "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
  "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json",
];
// оголошення про аварійні відключення (ГАВ, СГАВ), його кладе в репозиторій роутер
const EMERGENCY_URL = "https://raw.githubusercontent.com/bezeza/svitlo/main/data/emergency.json";
const STALE = 3 * 3600e3, SLACK = 10 * 60e3;
const NONE = 0, ON = 1, OFF = 2, MAYBE = 3;
const PAIRS = { yes: [ON, ON], no: [OFF, OFF], first: [OFF, ON], second: [ON, OFF], mfirst: [MAYBE, ON],
  msecond: [OFF, MAYBE], mfirst_no: [MAYBE, OFF], yes_msecond: [ON, MAYBE], maybe: [MAYBE, MAYBE] };
const C = { bg: "#141519", text: "#f7f3ea", soft: "#c9c3b6", faint: "#8a857a", accent: "#d9b877", chip: "#232428" };
const FILL = ["#383a40", "#ede8dc", "#e0525a", "#f2b84b"];

function kyiv(date) {
  const p = {};
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).forEach(x => p[x.type] = x.value);
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute),
    hm: `${p.hour}:${p.minute}`, dm: `${p.day}.${p.month}` };
}

// 96 півгодин: сьогодні й завтра
function schedule(json, queue, now) {
  const days = [kyiv(now).day, kyiv(new Date(now.getTime() + 24 * 3600e3)).day];
  const slots = new Array(96).fill(NONE);
  for (const [ts, groups] of Object.entries(json.fact.data)) {
    const d = days.indexOf(kyiv(new Date(ts * 1000)).day);
    const g = groups["GPV" + queue];
    if (d < 0 || !g) continue;
    for (let h = 0; h < 24; h++) (PAIRS[g[h + 1]] || [NONE, NONE]).forEach((v, i) => slots[d * 48 + h * 2 + i] = v);
  }
  return slots;
}

function outages(slots, start) {
  const out = [];
  const dark = v => v === OFF || v === MAYBE;
  for (let i = 0; i < 48; i++) {
    if (!dark(slots[start + i])) continue;
    let j = i;
    while (j < 48 && dark(slots[start + j])) j++;
    const sure = [];
    for (let k = i; k < j; k++) if (slots[start + k] === OFF) sure.push(k);
    out.push(sure.length ? { from: i, to: j, a: sure[0], b: sure[sure.length - 1] + 1, sure: true }
      : { from: i, to: j, a: i, b: j, sure: false });
    i = j;
  }
  return out;
}

const time = s => String(Math.floor(s / 2)).padStart(2, "0") + ":" + (s % 2 ? "30" : "00");
const word = v => ["Немає графіка", "Світло є", "Світла нема", "Можливо без світла"][v];

function next(slots, cur) {
  const from = slots[cur];
  if (from === NONE) return "на сьогодні даних ще нема";
  let i = cur + 1;
  while (i < 96 && slots[i] === from) i++;
  if (i === 96 || slots[i] === NONE) return i <= 48 ? "до кінця доби без змін" : "до кінця завтра без змін";
  const to = slots[i];
  const verb = from === MAYBE ? (to === ON ? "можуть увімкнути" : "можуть вимкнути") : to === ON ? "увімкнуть"
    : to === OFF ? "вимкнуть" : from === OFF ? "можуть увімкнути" : "можуть вимкнути";
  return verb + (i === 48 ? " опівночі" : (i > 48 ? " завтра о " : " о ") + time(i % 48));
}

async function load(now) {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.documentsDirectory(), "svitlo-poe.json");
  const stamp = j => { const t = Date.parse(j.lastUpdated); return t && t <= now.getTime() + SLACK ? t : 1; };
  const today = j => Object.keys(j.fact.data).some(ts => kyiv(new Date(ts * 1000)).day === kyiv(now).day);
  const rank = j => (today(j) ? 1e15 : 0) + stamp(j);
  let best = null;
  for (let i = 0; i < URLS.length; i++) {
    try {
      const r = new Request(URLS[i] + "?t=" + now.getTime());
      r.timeoutInterval = 8;
      const j = await r.loadJSON();
      if (!j.fact || !j.fact.data) continue;
      if (!best || rank(j) > rank(best)) best = j;
      if (i === 0 && today(j) && now - stamp(j) <= STALE) break;
    } catch (e) { /* пробуємо наступне джерело */ }
  }
  const saved = fm.fileExists(file) ? JSON.parse(fm.readString(file)) : null;
  if (saved && (!best || rank(saved) > rank(best))) return saved;
  if (best) fm.writeString(file, JSON.stringify(best));
  return best;
}

// "08:30" — з якої години сьогодні діють аварійні відключення, або null
function emergency(list, now) {
  const t = kyiv(now), today = t.day.split("-").reverse().join("-");
  let from = null;
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || (x.unloadingtypeid !== 1 && x.unloadingtypeid !== 2) || x.unloaddata !== today
      || t.min >= x.endhour * 60 + x.endminute) continue;
    const begin = x.beginhour * 60 + x.beginminute;
    if (from === null || begin < from) from = begin;
  }
  const two = n => String(n).padStart(2, "0");
  return from === null ? null : two(Math.floor(from / 60)) + ":" + two(from % 60);
}

// без мережі лишається останнє отримане оголошення
async function loadEmergency(now) {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.documentsDirectory(), "svitlo-emergency.json");
  try {
    const r = new Request(EMERGENCY_URL + "?t=" + now.getTime());
    r.timeoutInterval = 8;
    const list = await r.loadJSON();
    if (Array.isArray(list)) {
      fm.writeString(file, JSON.stringify(list));
      return list;
    }
  } catch (e) { /* беремо збережене */ }
  return fm.fileExists(file) ? JSON.parse(fm.readString(file)) : [];
}

function draw(family, queue, json, now, gav) {
  const [w, h] = { small: [158, 158], medium: [338, 158], large: [338, 354] }[family];
  const d = new DrawContext();
  d.size = new Size(w, h);
  d.opaque = true;
  d.respectScreenScale = true;
  const box = (x, y, bw, bh, color, r) => {
    const p = new Path();
    p.addRoundedRect(new Rect(x, y, bw, bh), r, r);
    d.addPath(p);
    d.setFillColor(new Color(color));
    d.fillPath();
  };
  const text = (s, x, y, size, color, bold, align, width) => {
    d.setFont(bold ? Font.boldSystemFont(size) : Font.systemFont(size));
    d.setTextColor(new Color(color));
    if (align === "right") d.setTextAlignedRight();
    else if (align === "center") d.setTextAlignedCenter();
    else d.setTextAlignedLeft();
    const tw = width || w - 32;
    const tx = align === "right" ? x - tw : align === "center" ? x - tw / 2 : x;
    d.drawTextInRect(s, new Rect(tx, y, tw, size * 1.35));
  };
  box(0, 0, w, h, C.bg, 0);
  if (!queue) {
    text("Впишіть чергу", w / 2, h / 2 - 18, 16, C.text, true, "center");
    text("параметр віджета, напр. 6.2", w / 2, h / 2 + 6, 10, C.soft, false, "center", w - 12);
    return d.getImage();
  }
  if (!json) {
    text("Немає даних", w / 2, h / 2 - 10, 16, C.text, true, "center");
    return d.getImage();
  }
  const slots = schedule(json, queue, now);
  const t = kyiv(now), cur = Math.floor(t.min / 30), state = slots[cur];
  const stale = !(now - Date.parse(json.lastUpdated) <= STALE);
  const updated = kyiv(new Date(json.lastUpdated));
  const foot = gav ? `⚠️ Аварійні відключення з ${gav}` + (stale ? " · дані застаріли" : "")
    : (stale ? "⚠️ дані застаріли · " : "за графіком · дані ") + updated.dm + " " + updated.hm;
  const warn = stale || Boolean(gav);
  const dot = () => { d.setFillColor(new Color(FILL[state])); d.fillEllipse(new Rect(16, 19, 11, 11)); };

  if (family === "small") {
    dot();
    text("Черга " + queue, w - 14, 16, 12, C.accent, true, "right", 90);
    const lines = state === ON ? ["Світло", "є"] : state === OFF ? ["Світла", "нема"]
      : state === MAYBE ? ["Можливо", "без світла"] : ["Немає", "графіка"];
    text(lines[0], 16, 42, 23, C.text, true);
    text(lines[1], 16, 68, 23, C.text, true);
    const n = next(slots, cur), at = n.search(/ (о|опівночі|завтра)( |$)/);
    text(at < 0 ? n : n.slice(0, at), 16, 102, 12, C.soft, false);
    if (at >= 0) text(n.slice(at + 1), 16, 118, 14, C.accent, true);
    if (warn) text(gav ? "⚠️ Аварійні з " + gav : "⚠️ дані застаріли", 16, 138, 10, FILL[MAYBE], true);
    return d.getImage();
  }

  dot();
  text(word(state), 34, 13, 19, C.text, true, "left", w - 120);
  box(w - 88, 14, 72, 21, C.chip, 10);
  text("Черга " + queue, w - 52, 17, 11, C.accent, true, "center", 72);
  text(next(slots, cur), 16, 40, 13, C.soft, false);

  const bar = (from, y, bh, mark) => {
    const x = 16, bw = w - 32, cell = bw / 48;
    for (let i = 0; i < 48; i++) {
      d.setFillColor(new Color(FILL[slots[from + i]]));
      d.fillRect(new Rect(x + i * cell, y, cell + 0.5, bh));
    }
    d.setFillColor(new Color(C.bg, 0.35));
    for (let hr = 1; hr < 24; hr++) d.fillRect(new Rect(x + hr * 2 * cell - 0.5, y, 1, bh));
    if (mark) box(x + t.min / 1440 * bw - 1.5, y - 3, 3, bh + 6, C.accent, 1);
    for (let hr = 0; hr <= 24; hr += 4) {
      const align = hr === 0 ? "left" : hr === 24 ? "right" : "center";
      text(String(hr), x + hr * 2 * cell, y + bh + 2, 9.5, C.soft, false, align, 24);
    }
  };
  const rows = (start, y, max) => {
    let list = outages(slots, start);
    if (!list.length) {
      const known = slots.slice(start, start + 48).every(v => v !== NONE);
      text(known ? "Відключень не заплановано" : "Графіка ще нема", w / 2, y + 3, 13, C.soft, true, "center");
      return;
    }
    // спершу ховаємо минулі, решту, що не влізла, згортаємо в останній рядок
    while (start === 0 && list.length > max && list[0].to <= cur) list.shift();
    const rest = list.length > max ? list.splice(max - 1) : [];
    list.forEach((o, i) => {
      const top = y + i * 24, past = start === 0 && o.to <= cur;
      box(16, top, w - 32, 21, C.chip, 7);
      box(23, top + 5, 4, 11, FILL[o.sure ? OFF : MAYBE], 2);
      text(`з ${time(o.a)} до ${time(o.b)}`, 35, top + 2, 13, past ? C.faint : C.text, true, "left", 150);
      const m = (o.b - o.a) * 30, len = [Math.floor(m / 60) && Math.floor(m / 60) + " год", m % 60 && m % 60 + " хв"];
      const note = !o.sure ? "можуть вимкнути"
        : o.from < o.a && o.to > o.b ? `можливо ${time(o.from)}–${time(o.to)}`
        : o.to > o.b ? "можливо до " + time(o.to) : o.from < o.a ? "можливо з " + time(o.from)
        : len.filter(Boolean).join(" ");
      text(note, w - 25, top + 3, 11.5, past ? C.faint : C.soft, false, "right", 130);
    });
    if (rest.length) {
      const top = y + list.length * 24;
      box(16, top, w - 32, 21, C.chip, 7);
      const more = rest.map(o => `${time(o.a)}–${time(o.b)}${o.sure ? "" : "?"}`).join(",  ");
      text("ще: " + more, w / 2, top + 3, 12, C.soft, true, "center");
    }
  };

  if (family === "medium") {
    bar(0, 68, 30, true);
    const list = outages(slots, 0).filter(o => o.to > cur).slice(0, 2);
    const line = list.map(o => `${time(o.a)}–${time(o.b)}${o.sure ? "" : "?"}`).join("   ");
    text(line ? "Далі без світла: " + line : "Відключень більше не заплановано", 16, 118, 12, C.text, true);
    text(foot, 16, 138, 9.5, warn ? FILL[MAYBE] : C.faint, warn);
    return d.getImage();
  }

  const known = slots.slice(48).some(v => v !== NONE);
  // розкладка однакова, є графік на завтра чи ні: тоді смужка завтра просто сіра
  bar(0, 66, 22, true);
  rows(0, 108, 4);
  text(known ? "Завтра" : "Завтра: графіка ще немає", 16, 210, 13, C.accent, true);
  bar(48, 232, 18, false);
  if (known) rows(48, 268, 2);
  text(foot, w / 2, 333, 10, warn ? FILL[MAYBE] : C.faint, warn, "center");
  return d.getImage();
}

const now = new Date();
const queue = (String(args.widgetParameter || "").match(/[1-6]\.[12]/) || [])[0]
  || (config.runsInWidget ? null : "1.1");
const json = queue ? await load(now) : null;
const gav = queue ? emergency(await loadEmergency(now), now) : null;
const family = config.widgetFamily || "large";
const widget = new ListWidget();
widget.backgroundImage = draw(["small", "medium"].includes(family) ? family : "large", queue, json, now, gav);
widget.url = "https://bezeza.github.io/svitlo/";
widget.refreshAfterDate = new Date(now.getTime() + 15 * 60e3);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
