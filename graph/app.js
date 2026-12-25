import { match, ASPECTS } from "../lib/quiz.mjs";
import { describe } from "../lib/describe.mjs";
import { closeness, elsewhere, nearest, plain, spellings, splitMaker, viaAlias } from "../lib/search.mjs";
import { findEntries, toNode, saveExtra, withExtra } from "../lib/cloud.mjs";
import { chinese, clue, english, localize, localizeQuiz, other, tr, tx } from "../lib/lang.mjs";

const load = (name) => fetch(`../data/${name}.json`).then((r) => { if (!r.ok) throw new Error(`${name} 加载失败`); return r.json(); });
const [library, layout, dimensions] = await Promise.all(["graph", "layout", "dimensions"].map(load));
const graph = await localize(withExtra(library)); await localizeQuiz(dimensions);
for (const l of layout.lanes) l.name = tr(l.name);
// 从云端补进来的内容没有预先算好的坐标：艺术家放进所属流派的圆，作品靠着作者，其余按年代放在各自的横带里
const laneOf = (id) => layout.lanes.find((l) => l.id === id) ?? layout.lanes[0];
const timeX = (year) => { const t = layout.ticks, i = year >= t.at(-1)[0] ? t.length - 1 : Math.max(1, t.findIndex(([y]) => y >= year)), [a, b] = [t[i - 1], t[i]]; return a[1] + ((year - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); };
for (const n of [...graph.nodes].sort((a, b) => (a.type === "work") - (b.type === "work"))) {
  if (layout.positions[n.id]) continue;
  const seed = [...n.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7), at = (type, side) => graph.edges.find((e) => e[side] === n.id && e.type === type), home = at("member", "from"), maker = at("created", "to"), low = (id) => laneOf(id).bottom - 45;
  const put = (x, y, r) => { layout.positions[n.id] = r ? [x, y, r] : [x, y]; };
  if (n.type === "work") { const [x, y] = layout.positions[maker.from]; put(x + 15 * Math.cos(seed), y + 15 * Math.sin(seed)); }
  else if (n.type === "movement") put(timeX(n.start), low(n.area), 34);
  else if (n.type === "idea") put(timeX(1950) + seed, low("idea"), 24);
  else if (n.type === "city" || n.type === "place") put(timeX(1500) + seed * 5, low(n.type));
  else if (home) { const [x, y, r] = layout.positions[home.to]; put(x + r * 0.86 * Math.cos(seed), y + r * 0.86 * Math.sin(seed)); }
  else put(timeX((n.born ?? 1950) + 35), low("global") + (seed % 5) * 8);
}

const $ = (id) => document.getElementById(id);
const canvas = $("map"), ctx = canvas.getContext("2d"), panel = $("panel"), tip = $("tip");
const style = getComputedStyle(document.documentElement);
const AREAS = { europe: tx`欧洲`, americas: tx`美洲`, "east-asia": tx`东亚`, other: tx`亚洲其他地区、非洲、大洋洲`, global: tx`跨地区` };
const COLOR = {}, T = {}; // 地区色，画布的底色和墨色
const LIGHT = { colors: Object.keys(AREAS).map((a) => style.getPropertyValue(`--${a}`).trim()), paper: "#f8f7f3", ink: "#22211e", soft: "#6a675f", line: "#e9e6dd", flow: "#bdb7a9", tint: 0.1 };
const DARK = { colors: ["#6aa9f0", "#f08c5e", "#4fcf9f", "#a596f2", "#a3a9b3"], ink: "#eceae6", soft: "#a5a8ad", line: "#ffffff17", flow: "#ffffff3d", tint: 0.2 };
// 有的浏览器插件会把网页强制变成深色，但改不到画布：每次画之前看一眼页面实际的底色，跟着它走
function theme() {
  const paper = getComputedStyle(document.body).backgroundColor, [r, g, b, a = 1] = paper.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255], solid = a > 0.5 && paper.startsWith("rgb");
  if (T.from === paper) return;
  const dark = solid && (r * 299 + g * 587 + b * 114) / 1000 < 110, kit = dark ? DARK : LIGHT;
  Object.assign(T, kit, { paper: solid ? paper : LIGHT.paper, from: paper });
  Object.keys(AREAS).forEach((area, i) => { COLOR[area] = kit.colors[i]; });
  for (const b of document.querySelectorAll("#legend button")) b.firstChild.style.background = COLOR[b.dataset.area];
}
theme();
const TYPE = { movement: tx`流派`, artist: tx`艺术家`, idea: tx`艺术主张`, city: tx`城市`, work: tx`作品`, place: tx`美术馆与收藏地` };
const FONT = style.getPropertyValue("--serif");

/* ---------- 图 ---------- */
const nodes = graph.nodes.map((n) => {
  const [x, y, r] = layout.positions[n.id];
  return { ...n, x, y, r: n.type === "artist" ? 8 : n.type === "work" ? 3 : n.type === "place" ? 7 : n.type === "city" ? 12 : r };
});
const byId = new Map(nodes.map((n) => [n.id, n]));
const links = new Map(nodes.map((n) => [n.id, []]));
for (const e of graph.edges) { links.get(e.from).push(e); links.get(e.to).push(e); }
const from = (id, type) => links.get(id).filter((e) => e.from === id && e.type === type).map((e) => byId.get(e.to));
const to = (id, type) => links.get(id).filter((e) => e.to === id && e.type === type).map((e) => byId.get(e.from));
const both = (id, type) => [...from(id, type), ...to(id, type)];
const unique = (list) => [...new Set(list)];
const of = (type) => nodes.filter((n) => n.type === type);

// 颜色跟着地区走：艺术家随主要流派，作品随作者
for (const n of nodes) {
  if (n.type === "artist") {
    const own = links.get(n.id).filter((e) => e.type === "member").sort((a, b) => (b.origin === "editor") - (a.origin === "editor"))[0];
    n.area = own ? byId.get(own.to).area : "global";
  }
}
for (const n of nodes) if (n.type === "work") n.area = to(n.id, "created")[0].area;
const movements = of("movement"), artists = of("artist"), ideas = of("idea");
const flows = graph.edges.filter((e) => e.type === "derived" || e.type === "against").map((e) => ({ ...e, a: byId.get(e.to), b: byId.get(e.from) }));

const view = { x: 0, y: 0, k: 1 };
const hidden = new Set();
let spot = null; // 按职业筛出的艺术家
let showFlows = false; // 流派之间的箭头很多，默认收起
let selected = null, near = new Set(), hover = null, frame = 0;
// 放大到这个程度才画出来，免得全图时满是小点
const least = (n) => ({ work: 0.7, artist: 0.13, city: 0.13, place: 0.13 })[n.type] ?? 0;
const shown = (n) => !n.area || !hidden.has(n.area);
const sx = (x) => (x - view.x) * view.k, sy = (y) => (y - view.y) * view.k;
const request = () => { frame ||= requestAnimationFrame(() => { frame = 0; draw(); }); };

function arrow(a, b, color, width, dash = []) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  if (d < a.r + b.r) return;
  const x0 = sx(a.x + (dx / d) * a.r), y0 = sy(a.y + (dy / d) * a.r), x1 = sx(b.x - (dx / d) * (b.r + 3)), y1 = sy(b.y - (dy / d) * (b.r + 3));
  const bend = Math.min(60, d * view.k * 0.12), mx = (x0 + x1) / 2 - (dy / d) * bend, my = (y0 + y1) / 2 + (dx / d) * bend;
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke(); ctx.setLineDash([]);
  const t = Math.atan2(y1 - my, x1 - mx), s = 4 + width * 1.5;
  ctx.beginPath(); ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - s * Math.cos(t - 0.45), y1 - s * Math.sin(t - 0.45)); ctx.lineTo(x1 - s * Math.cos(t + 0.45), y1 - s * Math.sin(t + 0.45)); ctx.fill();
}

function draw() {
  const W = innerWidth, H = innerHeight, k = view.k, dpr = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  theme();
  ctx.fillStyle = T.paper; ctx.fillRect(0, 0, W, H);
  const visible = (n, pad = 60) => { const x = sx(n.x), y = sy(n.y), r = n.r * k + pad; return x > -r && x < W + r && y > -r && y < H + r; };
  const focus = selected ? near : spot;
  const lit = (n) => !focus || focus.has(n.id);

  // 年代的竖线只画写得下年份的；地区之间一条细线
  ctx.strokeStyle = T.line; ctx.lineWidth = 1; let before = -99;
  const years = layout.ticks.filter(([, x]) => { const left = sx(x); if (left < 30 || left > W - 30 || left - before < 74) return false; before = left; return true; });
  ctx.beginPath();
  for (const [, x] of years) { const left = Math.round(sx(x)) + 0.5; ctx.moveTo(left, 0); ctx.lineTo(left, H); }
  for (const l of layout.lanes.slice(1)) { const y = Math.round(sy(l.top)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  for (const m of movements) {
    if (!shown(m) || !visible(m)) continue;
    ctx.beginPath(); ctx.arc(sx(m.x), sy(m.y), m.r * k, 0, 7); ctx.globalAlpha = 1; ctx.fillStyle = T.paper; ctx.fill();
    ctx.globalAlpha = lit(m) ? T.tint : 0.04; ctx.fillStyle = COLOR[m.area]; ctx.fill();
    ctx.globalAlpha = lit(m) ? 0.8 : 0.15; ctx.strokeStyle = COLOR[m.area]; ctx.lineWidth = m === selected ? 3 : 1.2; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (!focus && showFlows) for (const f of flows) if (shown(f.a) && shown(f.b)) arrow(f.a, f.b, T.flow, 1, f.type === "derived" ? [] : [4, 4]);

  for (const n of nodes) {
    if (n.type === "movement" || !shown(n) || !visible(n, 10)) continue;
    if (k < least(n) && !(selected && near.has(n.id))) continue;
    const x = sx(n.x), y = sy(n.y), r = Math.max(n.r * k * (n.type === "idea" ? 0.5 : 1), n.type === "work" ? 1.5 : focus?.has(n.id) ? 4 : 1.6);
    ctx.globalAlpha = lit(n) ? 1 : 0.12;
    ctx.beginPath();
    if (n.type === "artist") { ctx.fillStyle = COLOR[n.area]; ctx.arc(x, y, r, 0, 7); }
    else if (n.type === "work") { ctx.fillStyle = T.paper; ctx.strokeStyle = COLOR[n.area]; ctx.lineWidth = 1.2; ctx.arc(x, y, r, 0, 7); ctx.stroke(); }
    else if (n.type === "idea") { ctx.fillStyle = T.ink; ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); }
    else if (n.type === "city") { ctx.fillStyle = COLOR[n.area]; ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); }
    else { ctx.fillStyle = T.soft; ctx.rect(x - r, y - r, 2 * r, 2 * r); }
    ctx.fill();
    if (n === selected) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.strokeStyle = T.ink; ctx.lineWidth = 2; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  if (selected) for (const e of links.get(selected.id)) {
    const back = ["derived", "against", "student", "influenced"].includes(e.type);
    const a = byId.get(back ? e.to : e.from), b = byId.get(back ? e.from : e.to);
    if (shown(a) && shown(b)) arrow(a, b, T.ink, 1.3, ["against", "opposes"].includes(e.type) ? [5, 4] : []);
  }

  // 文字：重要的先放，放不下就不放
  const boxes = [], signs = [], signFont = `600 14px ${FONT}`;
  ctx.font = signFont;
  for (const l of layout.lanes) { // 地区名先占好位置，流派名才不会压上去
    const y0 = Math.max(sy(l.top), 64), y1 = Math.min(sy(l.bottom), H - 30); if (y1 - y0 < 22) continue;
    signs.push([l.name, y0 + 7]); boxes.push([10, y0 + 3, 20 + ctx.measureText(l.name).width, y0 + 25]);
  }
  const label = (n, size, dy, bold, force) => {
    ctx.font = `${bold ? 600 : 400} ${size}px ${FONT}`;
    const w = ctx.measureText(n.name).width, x = sx(n.x), y = sy(n.y) + dy, box = [x - w / 2 - 3, y - size / 2 - 2, x + w / 2 + 3, y + size / 2 + 2];
    if (!force && boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
    boxes.push(box);
    ctx.lineWidth = 3.5; ctx.strokeStyle = T.paper; ctx.lineJoin = "round"; ctx.strokeText(n.name, x, y); ctx.fillStyle = T.ink; ctx.fillText(n.name, x, y);
  };
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (selected) label(selected, 15, selected.type === "movement" ? -selected.r * k - 12 : Math.max(selected.r * k, 6) + 14, true, true);
  const pool = focus ? nodes.filter((n) => n !== selected && focus.has(n.id)) : nodes;
  const want = (type) => pool.filter((n) => n.type === type && shown(n) && visible(n));
  const rounds = want("movement").sort((a, b) => b.r - a.r);
  for (const m of rounds) {
    const size = Math.max(12, Math.min(17, 10 + m.r * k * 0.06)), R = m.r * k;
    if (k > 0.42) { label(m, size, -R - 11, true); continue; }
    ctx.font = `600 ${size}px ${FONT}`;
    const w = ctx.measureText(m.name).width / 2 + 3, h = size / 2 + 2, x = sx(m.x), y = sy(m.y);
    const free = ([cx, cy]) => !boxes.some((b) => cx - w < b[2] && cx + w > b[0] && cy - h < b[3] && cy + h > b[1])
      && !rounds.some((o) => o !== m && Math.hypot(Math.max(Math.abs(sx(o.x) - cx) - w, 0), Math.max(Math.abs(sy(o.y) - cy) - h, 0)) < o.r * k);
    const spot = (w < R * 0.92 ? [[x, y]] : [[x, y + R + h], [x, y - R - h], [x + R + w + 1, y], [x - R - w - 1, y]]).find(free)
      // 大流派四周都满了也要有名字：写在自己的圆上，只要不压到别的字
      ?? (m.r > 125 && !boxes.some((b) => x - w < b[2] && x + w > b[0] && y - h < b[3] && y + h > b[1]) ? [x, y] : null);
    if (!spot) continue;
    boxes.push([spot[0] - w, spot[1] - h, spot[0] + w, spot[1] + h]);
    ctx.fillStyle = T.ink; ctx.lineWidth = 3; ctx.strokeStyle = T.paper; ctx.lineJoin = "round"; if (w >= R * 0.92) ctx.strokeText(m.name, ...spot); ctx.fillText(m.name, ...spot);
  }
  if (k > 0.75 || focus) for (const a of want("artist").sort((a, b) => links.get(b.id).length - links.get(a.id).length)) label(a, 13, Math.max(a.r * k, 4) + 9);
  if (k > 0.5 || selected) for (const i of want("idea")) label(i, 13, Math.max(i.r * k * 0.5, 4) + 10);
  if (k > 0.5 || selected) for (const p of [...want("city"), ...want("place")]) label(p, 13, Math.max(p.r * k, 4) + 10);
  if (k > 3 || selected && ["work", "artist", "place"].includes(selected.type)) for (const w of want("work")) label(w, 12, 12);

  // 地区名固定在左边
  ctx.font = signFont; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.lineWidth = 4; ctx.strokeStyle = T.paper; ctx.fillStyle = T.soft;
  for (const [name, y] of signs) { ctx.strokeText(name, 14, y); ctx.fillText(name, 14, y); }

  $("ticks").replaceChildren(...years.map(([year, x]) => { const s = document.createElement("span"); s.style.left = `${sx(x)}px`; s.textContent = year < 0 ? tx`公元前 ${-year}` : year === 1 ? tx`公元元年` : year; return s; }));
}

/* ---------- 视图 ---------- */
const lane = (id) => layout.lanes.find((l) => l.id === id);
const extent = [Math.min(...movements.map((n) => n.x - n.r)), layout.lanes[0].top, Math.max(...movements.map((n) => n.x + n.r)), lane("other").bottom];
const inset = () => ({ right: panel.hidden || innerWidth <= 760 ? 0 : 376, bottom: innerWidth > 760 ? (panel.hidden && !selected ? 112 : 30) : panel.hidden ? 150 : innerHeight * 0.52, top: 60 });
const MIN = 0.05, MAX = 6;
let flying = 0, touched = false;
function goTo([x0, y0, x1, y1], limit = 1.6, animate = true) {
  const p = inset(), w = innerWidth - p.right, h = innerHeight - p.top - p.bottom;
  const k = Math.max(MIN, Math.min(limit, w * 0.9 / (x1 - x0 || 1), h * 0.88 / (y1 - y0 || 1)));
  const end = { k, x: (x0 + x1) / 2 - w / 2 / k, y: (y0 + y1) / 2 - (p.top + h / 2) / k }, start = { ...view }, t0 = performance.now();
  cancelAnimationFrame(flying);
  if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) { Object.assign(view, end); return request(); }
  const cx = (v) => v.x + w / 2 / v.k, cy = (v) => v.y + (p.top + h / 2) / v.k;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 450), e = 1 - (1 - t) ** 3;
    view.k = start.k * (end.k / start.k) ** e;
    view.x = cx(start) + (cx(end) - cx(start)) * e - w / 2 / view.k;
    view.y = cy(start) + (cy(end) - cy(start)) * e - (p.top + h / 2) / view.k;
    draw(); if (t < 1) flying = requestAnimationFrame(step);
  };
  flying = requestAnimationFrame(step);
}
function zoom(factor, x = innerWidth / 2, y = innerHeight / 2) {
  touched = true;
  cancelAnimationFrame(flying);
  const k = Math.max(MIN, Math.min(MAX, view.k * factor));
  view.x += x / view.k - x / k; view.y += y / view.k - y / k; view.k = k; request();
}
const all = (animate) => goTo(innerWidth > 760 ? extent : [4300, lane("europe").top, 8300, lane("americas").bottom], 1.6, animate);

/* ---------- 选中与详情 ---------- */
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null)); return n; };
const years = (n) => {
  if (n.type === "work") return n.year ? tx`${n.year} 年` : "";
  if (n.type === "movement") return n.period;
  if (n.type !== "artist" || (!n.born && !n.died)) return "";
  const y = (v) => (v < 0 ? tx`公元前 ${-v}` : v);
  return (n.datesApprox ? tx`约 ` : "") + (n.born && n.died ? `${y(n.born)}–${y(n.died)}` : n.born ? tx`生于 ${y(n.born)} 年` : tx`卒于 ${y(n.died)} 年`);
};
const jump = (n, extra) => el("button", { onclick: () => select(n) }, n.name, extra ? el("small", {}, ` ${extra}`) : null);
const section = (title, list, extra = () => "") => list.length ? [el("h3", {}, title), el("div", { className: "links" }, ...unique(list).map((n) => jump(n, extra(n))))] : [];

const TABS = { overall: tx`总体`, structure: tx`造型`, atmosphere: tx`氛围`, idea: tx`观念` };
function similar(n) {
  const tabs = n.type === "idea" ? ["idea"] : ["overall", ...ASPECTS];
  const body = el("div"), bar = el("div", { className: "tabs", role: "tablist" });
  const show = (tab) => {
    const ids = dimensions.filter((d) => tab === "overall" || d.aspect === tab).map((d) => d.id);
    const rank = (title, items, top) => {
      const found = match(n.vector, items.filter((x) => x !== n && x.vector), ids, top);
      return found.length ? [el("div", { className: "rank-title" }, title), el("ol", { className: "rank" }, ...found.map((f) => el("li", {}, jump(byId.get(f.id)), el("span", {}, `${f.similarity}%`))))] : [];
    };
    const parts = [...rank(tx`艺术家`, artists, 5), ...rank(tx`流派`, movements, 5), ...(tab === "idea" ? rank(tx`艺术主张`, ideas, 5) : [])];
    body.replaceChildren(...(parts.length ? parts : [el("p", { className: "sub" }, tx`这方面没有明显偏向，不作比较。`)]));
    for (const b of bar.children) b.setAttribute("aria-selected", b.dataset.tab === tab);
  };
  for (const t of tabs) { const b = el("button", { role: "tab", onclick: () => show(t) }, TABS[t]); b.dataset.tab = t; bar.append(b); }
  show(tabs[0]);
  return [el("h3", {}, tx`最相似`), tabs.length > 1 ? bar : null, body].filter(Boolean);
}
const bars = (n) => [el("h3", {}, tx`审美数值`), el("div", { className: "dims" }, ...dimensions.filter((d) => d.id in n.vector).flatMap((d) => {
  const v = n.vector[d.id], b = el("b"); b.style.left = `${v}%`;
  return [el("span", { className: v > 50 ? "off" : "" }, d.left), el("div", { className: "bar", title: tx`${d.name}：${v}`, role: "img", ariaLabel: tx`${d.name}：${d.left} 0，${d.right} 100，此处 ${v}` }, b), el("span", { className: v < 50 ? "off" : "" }, d.right)];
}))];

const wiki = (page, text) => el("a", { href: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.replaceAll(" ", "_"))}`, target: "_blank", rel: "noopener" }, text);
function details(n) {
  const text = () => el("p", {}, describe(n, (type) => from(n.id, type), (type) => to(n.id, type)));
  const id = n.id, year = (x) => years(x);
  const proof = [...new Set(links.get(id).filter((e) => e.source).map((e) => e.source))].sort();
  if (n.type === "movement") return [
    text(), ...(n.vector ? similar(n) : []),
    ...section(tx`由此发展而来`, from(id, "derived")), ...section(tx`后来发展出`, to(id, "derived")), ...section(tx`反对`, from(id, "against")), ...section(tx`受到反对`, to(id, "against")),
    ...section(tx`相关主张`, from(id, "supports")), ...section(tx`代表城市`, from(id, "based")), ...section(tx`艺术家（${unique(to(id, "member")).length}）`, to(id, "member").sort((a, b) => links.get(b.id).length - links.get(a.id).length)), ...(n.vector ? bars(n) : []),
    proof.length ? el("p", { className: "fine" }, tx`流派关系的依据，维基百科（英文）：`, ...proof.flatMap((page, i) => [i ? tx`、` : "", wiki(page, page)])) : null];
  if (n.type === "artist") return [
    text(), n.also ? el("p", { className: "sub" }, tx`也是${(n.jobs ?? n.also).join(tx`、`)}`) : null, el("a", { className: "page", href: `../artist/#${encodeURIComponent(id)}` }, tx`查看详情和代表作品`), ...section(links.get(id).some((e) => e.origin === "guess") ? tx`可能相近的流派` : tx`流派`, from(id, "member")), ...(n.vector ? similar(n) : [el("p", { className: "sub" }, tx`公开资料里的线索太少，暂时没有审美数值。`)]),
    ...section(tx`老师`, from(id, "student")), ...section(tx`学生`, to(id, "student")), ...section(tx`受谁影响`, from(id, "influenced")), ...section(tx`影响了谁`, to(id, "influenced")), ...section(tx`伴侣`, both(id, "spouse")),
    ...section(tx`提出或代表的主张`, from(id, "proposed")), ...section(tx`代表作品`, from(id, "created"), year), ...section(tx`出生于`, from(id, "born")), ...section(tx`生活或工作过的城市`, from(id, "lived")), ...(n.vector ? bars(n) : [])];
  if (n.type === "idea") return [
    el("p", {}, n.claim), el("p", { className: "sub" }, tx`出处：${n.source}`), ...section(tx`提出或代表者`, to(id, "proposed")), ...section(tx`相关流派`, to(id, "supports")), ...section(tx`对立的主张`, both(id, "opposes")), ...(n.vector ? [...similar(n), ...bars(n)] : [])];
  if (n.type === "work") return [
    n.image ? el("a", { className: "picture", href: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(n.image.replaceAll(" ", "_"))}`, target: "_blank", rel: "noopener noreferrer" }, el("img", { alt: n.name, referrerPolicy: "no-referrer", src: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(n.image)}?width=500` })) : null, n.credit ? el("p", { className: "sub" }, tx`图片：${n.credit}`) : null,
    other(n) && other(n) !== n.name ? el("p", { className: "sub" }, other(n)) : null, n.url ? el("p", {}, el("a", { href: n.url, target: "_blank", rel: "noopener noreferrer" }, tx`去${/^[A-Z]/.test(n.site) ? ` ${n.site} ` : tr(n.site)}看这件作品`)) : null, ...section(tx`作者`, to(id, "created")), ...section(tx`收藏地`, from(id, "housed"))];
  if (n.type === "city") return [
    n.note ? el("p", {}, n.note + tx`。`) : null, n.caution ? el("p", { className: "sub" }, tx`当地有冲突或较高的安全风险，所以不会出现在居住推荐里。`) : null,
    ...section(tx`相关流派`, to(id, "based")), ...section(tx`美术馆与收藏地`, to(id, "located")), ...section(tx`在这里生活或工作过（${to(id, "lived").length}）`, to(id, "lived").sort((a, b) => links.get(b.id).length - links.get(a.id).length)), ...section(tx`出生在这里`, to(id, "born"))];
  return [other(n) && other(n) !== n.name ? el("p", { className: "sub" }, other(n)) : null, ...section(tx`所在城市`, from(id, "located")), ...section(tx`图谱中的馆藏`, to(id, "housed"), year)];
}
function select(n, { fly = true, push = true } = {}) {
  selected = n; hover = null; tip.hidden = true;
  near = new Set(n ? [n.id, ...links.get(n.id).flatMap((e) => [e.from, e.to])] : []);
  panel.hidden = !n; document.body.classList.toggle("open", !!n);
  if (push) history.pushState(null, "", n ? `#${encodeURIComponent(n.id)}` : location.pathname);
  document.title = n ? tx`${n.name} · 艺术图谱` : tx`艺术图谱`;
  if (!n) return request();
  if (n.area) hidden.delete(n.area), syncLegend();
  const sub = [n.type === "artist" ? [n.who, other(n)].filter(Boolean).join(" · ") : n.type === "city" ? [n.country, other(n)].filter(Boolean).join(" · ") : n.region, years(n)].filter(Boolean).join(" · ");
  panel.replaceChildren(...[
    el("div", { className: "top" }, TYPE[n.type], el("button", { className: "close", ariaLabel: tx`关闭详情`, onclick: () => select(null) }, "×")),
    el("h2", {}, n.name), sub ? el("p", { className: "sub" }, sub) : null, ...details(n),
    n.wiki ? el("p", { className: "fine" }, wiki(n.wiki, n.type === "artist" ? tx`维基百科（英文）` : tx`年代或出处的依据：维基百科（英文）`)) : ["movement", "idea"].includes(n.type) ? el("p", { className: "fine" }, tx`年代或出处待查证。`) : null,
    n.vector ? el("p", { className: "fine" }, n.estimated ? tx`审美数值是粗略估算，仅供参考。` + (n.basis ? tx`线索：${n.basis.map(clue).join(tx`，`)}。` : "") : tx`审美数值和相似度是编辑判断，不是艺术家本人的表态。`) : null].filter(Boolean));
  panel.scrollTop = 0; panel.focus({ preventScroll: true });
  if (fly) {
    const r = n.type === "movement" ? n.r * 1.5 : ["place", "city"].includes(n.type) ? 700 : 260;
    goTo([n.x - r, n.y - r, n.x + r, n.y + r]);
  } else request();
}
const fromHash = () => { let id = ""; try { id = decodeURIComponent(location.hash.slice(1)); } catch {} return byId.get(id) ?? null; };
addEventListener("popstate", () => select(fromHash(), { push: false }));

/* ---------- 鼠标与触摸 ---------- */
function pick(px, py) {
  const x = view.x + px / view.k, y = view.y + py / view.k, slack = 7 / view.k;
  let best = null, score = Infinity;
  for (const n of nodes) {
    if (n.type === "movement" || !shown(n) || view.k < least(n) && !(selected && near.has(n.id))) continue;
    const r = n.type === "idea" ? n.r * 0.5 : n.r, d = Math.hypot(n.x - x, n.y - y);
    if (d < r + slack && d - r * 0.3 < score) { best = n; score = d - r * 0.3; }
  }
  return view.k < 0.22 && best?.type === "artist" ? movements.find((m) => shown(m) && Math.hypot(m.x - x, m.y - y) < m.r) ?? best
    : best ?? movements.find((m) => shown(m) && Math.hypot(m.x - x, m.y - y) < m.r) ?? null;
}
const touches = new Map(); let moved = 0;
canvas.addEventListener("pointerdown", (e) => { cancelAnimationFrame(flying); if (!touches.size) moved = 0; touches.set(e.pointerId, [e.clientX, e.clientY]); try { canvas.setPointerCapture(e.pointerId); } catch {} canvas.classList.add("drag"); });
canvas.addEventListener("pointermove", (e) => {
  const old = touches.get(e.pointerId);
  if (!old) {
    if (e.pointerType !== "mouse") return;
    const n = pick(e.clientX, e.clientY); canvas.classList.toggle("hit", !!n); tip.hidden = !n;
    if (n) { if (n !== hover) tip.replaceChildren(n.name, el("small", {}, [TYPE[n.type], years(n)].filter(Boolean).join(" · "))); tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 270)}px`; tip.style.top = `${Math.min(e.clientY + 14, innerHeight - 60)}px`; }
    hover = n; return;
  }
  const dx = e.clientX - old[0], dy = e.clientY - old[1]; moved += Math.abs(dx) + Math.abs(dy); tip.hidden = true;
  if (touches.size === 2) {
    const other = [...touches].find(([id]) => id !== e.pointerId)[1];
    const before = Math.hypot(old[0] - other[0], old[1] - other[1]), after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
    view.x -= dx / 2 / view.k; view.y -= dy / 2 / view.k; zoom(after / (before || 1), (e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
  } else { touched = true; view.x -= dx / view.k; view.y -= dy / view.k; }
  touches.set(e.pointerId, [e.clientX, e.clientY]); request();
});
const release = (e) => {
  if (!touches.delete(e.pointerId)) return;
  if (!touches.size) canvas.classList.remove("drag");
  if (e.type === "pointerup" && moved < 6 && !touches.size) { const n = pick(e.clientX, e.clientY); if (n !== selected) select(n, { fly: n?.type !== "movement" ? view.k < 0.6 : view.k < 0.25 }); }
};
canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", release);
canvas.addEventListener("pointerleave", () => { tip.hidden = true; hover = null; });
canvas.addEventListener("wheel", (e) => { e.preventDefault(); tip.hidden = true; zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY); }, { passive: false });
$("flows").onclick = () => { showFlows = !showFlows; $("flows").setAttribute("aria-pressed", showFlows); request(); };
$("in").onclick = () => zoom(1.5); $("out").onclick = () => zoom(1 / 1.5); $("fit").onclick = () => { touched = false; all(); };
// 插件可能在页面打开之后才换颜色
new MutationObserver(request).observe(document.documentElement, { attributes: true, childList: true, subtree: false });
new MutationObserver(request).observe(document.head, { childList: true });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", request);
addEventListener("resize", () => (touched || selected ? request() : all(false)));

/* ---------- 地区 ---------- */
$("legend").append(...Object.entries(AREAS).map(([area, name]) => {
  const dot = el("i"); dot.style.background = COLOR[area];
  const b = el("button", { onclick: () => { hidden.has(area) ? hidden.delete(area) : hidden.add(area); syncLegend(); request(); } }, dot, name); b.dataset.area = area; return b;
}));
function syncLegend() { for (const b of $("legend").children) b.setAttribute("aria-pressed", !hidden.has(b.dataset.area)); }
syncLegend();

/* ---------- 职业 ---------- */
const jobs = new Map();
for (const a of artists) for (const j of a.also ?? []) jobs.set(j, (jobs.get(j) ?? 0) + 1);
$("job").append(...[...jobs].sort((a, b) => b[1] - a[1]).map(([j, count]) => new Option(tx`${tr(j)}（${count}）`, j)));
$("job").onchange = (e) => {
  const job = e.target.value;
  spot = job ? new Set(artists.filter((a) => a.also?.includes(job)).flatMap((a) => [a.id, ...from(a.id, "member").map((m) => m.id)])) : null;
  if (selected) select(null); touched = false; all();
};

/* ---------- 搜索 ---------- */
const index = nodes.map((n) => [n, plain(chinese(n)), plain(n.nameEn), [...(n.also ?? []), ...(n.jobs ?? []).map(plain)], spellings(n)]);
// 别名和其他译名另放一个文件，不挡住图谱先显示
let aliases = {};
load("aliases").then((data) => { aliases = data; for (const row of index) if (aliases[row[0].id]) row[4] = spellings(row[0], aliases[row[0].id]); if (!list.hidden) search(); }).catch(() => {});
// 不在图谱上、但详情页或中文维基条目里有的作品名。点进搜索框时才加载
let titles = null;
const loadTitles = () => { titles ??= load("works-index").then((rows) => { titles = rows.map(([a, , name, en]) => [byId.get(`a:${a}`), (english && en) || name, plain(name), plain(en)]).filter(([n]) => n); if (!list.hidden) search(); }).catch(() => { titles = null; }); };
const makers = index.filter(([n]) => n.type === "artist");
const order = ["movement", "artist", "idea", "city", "work", "place"];
const box = $("search"), list = $("hits"); let hits = [], at = 0;
const close = () => { list.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); };
const mark = () => { [...list.children].slice(0, hits.length).forEach((li, i) => li.setAttribute("aria-selected", i === at)); if (hits.length) { box.setAttribute("aria-activedescendant", `hit-${at}`); list.children[at]?.scrollIntoView({ block: "nearest" }); } };
const choose = (n) => { box.value = ""; close(); select(n); };
// 库里没有就到公开资料里交叉查找，选中后存进本机的图谱
function cloud(name) {
  const give = (text) => row.replaceWith(el("li", { className: "none" }, text), ...elsewhere(name).map(([site, url]) => el("li", { onpointerdown: (x) => { x.preventDefault(); open(url, "_blank", "noopener"); } }, tx`用${site}搜“${name}”`)));
  const row = el("li", { className: "cloud", onpointerdown: async (e) => {
    e.preventDefault(); row.onpointerdown = null; row.textContent = tx`正在扩大搜索…`;
    try {
      const found = await findEntries(name, undefined, graph.nodes);
      if (!found.length && !found.materials.length) return void give(tx`查了 ${found.asked} 个来源都没有找到，可以去这些网站接着找：`);
      row.replaceWith(...found.map((p) => {
        const li = el("li", { className: "person", onpointerdown: async (x) => {
          x.preventDefault(); li.onpointerdown = null; const mark = li.lastChild; mark.textContent = tx`加入中…`;
          try {
            const { node, edges, more, existing, error } = await toNode(p, graph.nodes, graph.edges);
            if (error) return void (mark.textContent = error);
            if (existing) return choose(byId.get(node.id));
            saveExtra(node, edges, more); location.hash = `#${encodeURIComponent(node.id)}`; location.reload();
          } catch { mark.textContent = tx`没有加成，请再试一次`; }
        } }, el("span", {}, (english && p.en) || p.name, el("small", {}, [p.typeName, p.about].filter(Boolean).join(" · "))), el("small", {}, tx`加入`));
        return li;
      }), ...found.materials.map((m) => el("li", { className: "person", onpointerdown: (x) => { x.preventDefault(); open(m.url, "_blank", "noopener"); } }, el("span", {}, m.title, el("small", {}, [tr(m.what), m.by, m.year, tr(m.site)].filter(Boolean).join(" · "))), el("small", {}, tx`打开`))), el("li", { className: "none" }, tx`查了 ${found.asked} 个来源${found.missed.length ? tx`，${found.missed.map(tr).join(tx`、`)}没连上` : ""}${found.busy ? tx`。维基查得太频繁，过一分钟再搜会更全` : ""}`));
    } catch (error) { give(error.busy ? tx`查得太频繁，请等一分钟再试，或者去这些网站找：` : tx`暂时连不上，请稍后再试，或者去这些网站找：`); }
  } }, tx`扩大搜索“${name}”`);
  return row;
}
function search() {
  const q = plain(box.value); if (!q) return close();
  // 先找写对了的；不够再放宽到差一两个字。“徐冰 引力剧场”先认出作者，再在其作品里找
  const split = splitMaker(box.value, makers), found = [], also = (n) => { const a = viaAlias(q, n, aliases[n.id]); return a && tx`又叫${a}`; };
  for (const [n, zh, en, also, names] of index) {
    let d = Math.min(nearest(q, names), also.includes(q) ? 2 : 9);
    if (split && n.type === "work" && to(n.id, "created")[0] === split.maker) d = Math.min(d, closeness(split.title, zh), closeness(split.title, en));
    if (d < 9) found.push([d * 10 + order.indexOf(n.type), n]);
  }
  const exact = found.filter(([d]) => d < 30);
  hits = (exact.length > 4 ? exact : found).sort((a, b) => a[0] - b[0] || links.get(b[1].id).length - links.get(a[1].id).length).slice(0, 20).map(([, n]) => n);
  const shownNames = new Set(hits.map((n) => plain(chinese(n)))), more = [];
  if (Array.isArray(titles) && q.length > 1) for (const [n, name, zh, en] of titles) {
    if (split && n !== split.maker) continue;
    const word = split ? split.title : q, d = Math.min(closeness(word, zh), closeness(word, en));
    if (d < 9 && !shownNames.has(zh)) more.push([d, n, name]);
  }
  more.sort((a, b) => a[0] - b[0]);
  const works = (more.some(([d]) => d < 3) ? more.filter(([d]) => d < 3) : more).slice(0, 6).map(([, n, name]) => el("li", { onpointerdown: (e) => { e.preventDefault(); location.href = `../artist/#${encodeURIComponent(n.id)}`; } }, name, el("small", {}, tx`${n.name}的作品`)));
  at = 0; list.hidden = false; box.setAttribute("aria-expanded", "true");
  list.replaceChildren(...hits.map((n, i) => el("li", { id: `hit-${i}`, role: "option", onpointerdown: (e) => { e.preventDefault(); choose(n); } }, n.name, el("small", {}, [n.type === "work" ? to(n.id, "created")[0].name : TYPE[n.type], also(n)].filter(Boolean).join(" · ")))),
    ...works, ...(hits.length || works.length ? [] : [el("li", { className: "none" }, tx`图谱里没有找到`)]), cloud(box.value.trim()));
  mark();
}
box.addEventListener("input", () => { loadTitles(); search(); }); box.addEventListener("focus", () => { loadTitles(); search(); }); box.addEventListener("blur", close);
box.addEventListener("keydown", (e) => {
  if (list.hidden || e.isComposing) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % (hits.length || 1); mark(); }
  else if (e.key === "Enter" && hits[at]) choose(hits[at]);
  else if (e.key === "Escape") { e.stopPropagation(); close(); }
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && selected) select(null); });

// 从测评报告过来时，可以直接回到那份报告
try { const report = sessionStorage.getItem("art-quiz-report"); if (/^#(r|vs)=/.test(report)) Object.assign(document.querySelector(".home"), { href: `../${report}`, textContent: report.startsWith("#vs") ? tx`返回对比` : tx`返回报告` }); } catch {}

all(false);
const first = fromHash(); if (first) select(first, { push: false });
