// 计算图谱坐标，写入 data/layout.json。改动 graph.json 后运行：node scripts/layout.mjs
// 左右 = 时间，上下 = 地区。每个地区一条横带。流派是圆，艺术家在圆内，作品围绕艺术家。
import fs from "node:fs";

const file = (name) => new URL(`../data/${name}.json`, import.meta.url);
const { nodes, edges } = JSON.parse(fs.readFileSync(file("graph")));
const byId = new Map(nodes.map((n) => [n.id, n]));
const of = (type) => nodes.filter((n) => n.type === type);

// 近代流派密，所以越往后每年占的宽度越大
const TIME = [[-40000, 0], [-3000, 200], [-500, 520], [1000, 1050], [1300, 1600], [1500, 2350], [1700, 3250], [1850, 4300], [1900, 6700], [1950, 9500], [1980, 11300], [2010, 12400]];
export function timeX(year) {
  const i = Math.max(1, TIME.findIndex(([y]) => y >= year));
  const [[y0, x0], [y1, x1]] = year >= TIME.at(-1)[0] ? TIME.slice(-2) : [TIME[i - 1], TIME[i]];
  return x0 + ((year - y0) / (y1 - y0)) * (x1 - x0);
}
// 每个地区占一条横带，从上到下；最上面是主张，最下面是城市和收藏地
const LANES = [["idea", "艺术主张"], ["europe", "欧洲"], ["americas", "美洲"], ["global", "跨地区"], ["east-asia", "东亚"], ["other", "亚洲其他地区、非洲、大洋洲"]];
const GAP = 80, PAD = 120; // 圆与圆之间留出写名字的地方

// 每位艺术家只画在一个主要流派里
const home = new Map();
for (const e of edges) if (e.type === "member" && (!home.has(e.from) || e.origin === "editor" && home.get(e.from).origin !== "editor")) home.set(e.from, e);
const members = new Map(of("movement").map((m) => [m.id, []]));
const loose = [];
for (const a of of("artist")) home.has(a.id) ? members.get(home.get(a.id).to).push(a) : loose.push(a);

// 没有流派的艺术家：地区看生活、出生的城市或师友，时间按 35 岁
const areaOf = (a) => {
  for (const e of edges) if (e.from === a.id && ["lived", "born"].includes(e.type)) { const c = byId.get(e.to).area; if (c && c !== "global") return c; }
  for (const e of edges) if (e.from === a.id || e.to === a.id) { const m = home.get(e.from === a.id ? e.to : e.from); if (m) return byId.get(m.to).area; }
  return "global";
};
// 主张的时间：提出者 40 岁，其次是相关流派的开始
const mean = (list) => list.reduce((s, x) => s + x, 0) / list.length;
const ideaX = (i) => {
  const near = edges.filter((e) => e.to === i.id), who = near.filter((e) => e.type === "proposed").map((e) => byId.get(e.from)).filter((a) => a.born).map((a) => timeX(a.born + 40));
  const from = who.length ? who : near.filter((e) => e.type === "supports").map((e) => timeX(byId.get(e.from).start));
  return from.length ? mean(from) : timeX(1900);
};
const bodies = [
  ...of("movement").map((m) => ({ id: m.id, lane: m.area, r: 34 + 24 * Math.sqrt(members.get(m.id).length), x: timeX(m.start) })),
  ...loose.map((a) => ({ id: a.id, lane: areaOf(a), r: 24, x: a.born ? timeX(a.born + 35) : a.died ? timeX(a.died - 30) : timeX(1900) })),
  ...of("idea").map((i) => ({ id: i.id, lane: "idea", r: 24, x: ideaX(i) })),
];

// 横向位置就是年代，最多挪几年；纵向从带子中线往两边找最近的空位，大的先放
const lanes = []; let top = 0;
for (const [lane, name] of LANES) {
  const placed = [];
  for (const b of bodies.filter((x) => x.lane === lane).sort((p, q) => q.r - p.r || p.x - q.x || (p.id < q.id ? -1 : 1))) {
    let best = null;
    for (const shift of [0, 70, -70, 140, -140, 210, -210, 280]) {
      const x = b.x + shift, near = placed.map((p) => ({ p, need: p.r + b.r + (p.r < 30 && b.r < 30 ? 30 : GAP), dx: Math.abs(p.x - x) })).filter((n) => n.dx < n.need);
      const spots = [0, ...near.flatMap(({ p, need, dx }) => { const dy = Math.sqrt(need ** 2 - dx ** 2) + 0.01; return [p.y + dy, p.y - dy]; })].sort((u, v) => Math.abs(u) - Math.abs(v));
      const y = spots.find((y) => near.every(({ p, need }) => Math.hypot(p.x - x, p.y - y) >= need)), cost = Math.abs(y) + 1.4 * Math.abs(shift);
      if (!best || cost < best.cost) best = { x, y, cost };
    }
    b.x = best.x; b.y = best.y;
    placed.push(b);
  }
  const low = Math.min(...placed.map((b) => b.y - b.r)), high = Math.max(...placed.map((b) => b.y + b.r));
  for (const b of placed) b.y += top + PAD - low;
  lanes.push({ id: lane, name, top: Math.round(top), bottom: Math.round(top += high - low + PAD * 2) });
}

const out = {};
const put = (id, x, y, r) => { out[id] = [Math.round(x), Math.round(y), ...(r ? [Math.round(r)] : [])]; };
const degree = new Map();
for (const e of edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
const putWorks = (artist, x, y) => {
  const works = edges.filter((e) => e.type === "created" && e.from === artist);
  works.forEach((e, i) => {
    const angle = (i / works.length) * 2 * Math.PI - Math.PI / 2;
    put(e.to, x + 15 * Math.cos(angle), y + 15 * Math.sin(angle));
  });
};
for (const b of bodies) {
  const node = byId.get(b.id);
  put(b.id, b.x, b.y, b.r);
  if (node.type === "artist") putWorks(b.id, b.x, b.y);
  if (node.type !== "movement") continue;
  const list = members.get(b.id).sort((p, q) => degree.get(q.id) - degree.get(p.id));
  list.forEach((a, i) => {
    const rad = list.length === 1 ? 0 : 24 * Math.sqrt(i + 0.5), angle = i * 2.39996;
    const x = b.x + rad * Math.cos(angle), y = b.y + rad * Math.sin(angle);
    put(a.id, x, y);
    putWorks(a.id, x, y);
  });
}
// 城市和收藏地各占一条带子，左右按相关条目的平均位置排
const width = TIME.at(-1)[1];
const rows = (type, name, link, side, count, gap) => {
  const list = of(type), near = (n) => { const xs = edges.filter((e) => link.includes(e.type) && e[side] === n.id).map((e) => out[side === "to" ? e.from : e.to]?.[0]).filter((x) => x !== undefined); return xs.length ? mean(xs) : width / 2; };
  list.map((n) => [near(n), n]).sort((a, b) => a[0] - b[0]).forEach(([, n], i, all) => put(n.id, (Math.floor(i / count) + 0.5) * (width / Math.ceil(all.length / count)), top + PAD + (i % count) * gap));
  lanes.push({ id: type, name, top: Math.round(top), bottom: Math.round(top += PAD * 2 + (count - 1) * gap) });
};
rows("city", "城市", ["based"], "to", 5, 90);
rows("place", "美术馆与收藏地", ["housed"], "to", 4, 90);

const missing = nodes.filter((n) => !out[n.id]);
if (missing.length) throw new Error(`没有坐标：${missing.map((n) => n.name)}`);
fs.writeFileSync(file("layout"), JSON.stringify({ ticks: [-3000, 1, 1000, 1300, 1500, 1600, 1700, 1800, 1850, 1900, 1925, 1950, 1975, 2000].map((y) => [y, Math.round(timeX(y))]), lanes, positions: out }));
console.log(`已写入 ${Object.keys(out).length} 个坐标；`, lanes.map((l) => `${l.name} ${l.bottom - l.top}`).join("，"));
