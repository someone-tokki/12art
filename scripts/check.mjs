// 检查图谱并模拟匹配效果。运行：node scripts/check.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { SIDES, score, pick, match, distance, ASPECTS } from "../lib/quiz.mjs";
import { missingEnglish } from "./english.mjs";
import { matchMuseums } from "../lib/museums.mjs";
import { MOVEMENTS, findShows, mergeShows, rankShows, reader } from "../lib/shows.mjs";
import { MOST, decodePeople, encodePeople, pairs, readLink, shared, stack, tidy } from "../lib/compare.mjs";

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const [graph, layout, dimensions, questions] = ["graph", "layout", "dimensions", "questions"].map(load);
const { nodes, edges } = graph;
const byId = new Map(nodes.map((n) => [n.id, n]));
const of = (type) => nodes.filter((n) => n.type === type);
const all = dimensions.map((d) => d.id);
const idsOf = (aspect) => dimensions.filter((d) => d.aspect === aspect).map((d) => d.id);

// 1. 题目和维度
assert.equal(new Set(questions.map((q) => q.id)).size, questions.length, "题目 id 重复");
const written = questions.filter((q) => !q.pictures), shown = questions.filter((q) => q.pictures);
assert.equal(new Set(written.map((q) => q.text)).size, written.length, "题目重复");
assert.equal(new Set(shown.map((q) => q.pictures.map((p) => p.image).sort().join())).size, shown.length, "看图题重复");
const credited = new Set(nodes.filter((n) => n.credit).map((n) => n.image));
for (const q of shown) {
  assert.equal(q.pictures.length, 2, `${q.id} 要有两张图`);
  // 看图题上没有地方署名，所以只用公版图片
  for (const p of q.pictures) assert.ok(p.image && /^[0-9a-f]{2}$/.test(p.hash) && p.size?.length === 2 && !credited.has(p.image), `${q.id} 的图片资料不全，或需要署名`);
}
// 新加的界面文字、题目和条目都要有英文，见 scripts/english.mjs
{ const wrong = missingEnglish(); assert.ok(!wrong.length, `英文没译全，共 ${wrong.length} 处：\n${wrong.slice(0, 20).join("\n")}`); }
// 看图题的五格要等距计分：最左边完全偏向左图，最右边完全偏向右图（右图在 toward 那一端）
for (const q of shown) assert.deepEqual(SIDES.map(([value]) => score(dimensions, questions, { [q.id]: value })[q.dimension]), q.toward === "right" ? [0, 25, 50, 75, 100] : [100, 75, 50, 25, 0], `${q.id} 的五格计分不对`);
for (const d of dimensions) {
  assert.ok(ASPECTS.includes(d.aspect), d.id);
  const count = (side) => questions.filter((q) => q.dimension === d.id && q.toward === side).length;
  assert.equal(count("left"), count("right"), `${d.id} 两端题数不等`);
}

// 2. 节点
assert.equal(byId.size, nodes.length, "节点 id 重复");
for (const n of nodes) {
  assert.ok(n.name, `${n.id} 没有名字`);
  assert.ok(layout.positions[n.id], `${n.name} 没有坐标，请运行 node scripts/layout.mjs`);
  if (!["movement", "artist", "idea"].includes(n.type)) continue;
  assert.deepEqual(Object.keys(n.vector).sort(), [...(n.type === "idea" ? idsOf("idea") : all)].sort(), `${n.name} 维度不对`);
  assert.ok(Object.values(n.vector).every((v) => v >= 0 && v <= 100), `${n.name} 数值越界`);
}

// 3. 关系：两端类型正确、不重复、不指向自己
const RULES = {
  member: ["artist", "movement"], derived: ["movement", "movement"], against: ["movement", "movement"],
  student: ["artist", "artist"], influenced: ["artist", "artist"], spouse: ["artist", "artist"],
  supports: ["movement", "idea"], proposed: ["artist", "idea"], opposes: ["idea", "idea"],
  created: ["artist", "work"], housed: ["work", "place"], located: ["place", "city"],
  based: ["movement", "city"], lived: ["artist", "city"], born: ["artist", "city"],
};
const seen = new Set();
for (const e of edges) {
  const key = `${e.from} ${e.to} ${e.type}`;
  assert.ok(!seen.has(key), `关系重复：${key}`); seen.add(key);
  assert.notEqual(e.from, e.to, key);
  assert.deepEqual([byId.get(e.from)?.type, byId.get(e.to)?.type], RULES[e.type], `关系类型不对：${key}`);
  assert.ok(["editor", "wikidata", "wikipedia", "mplus", "moma", "tate", "web", "guess"].includes(e.origin), key);
}
const used = new Set(edges.flatMap((e) => [e.from, e.to]));
const alone = nodes.filter((n) => !used.has(n.id));
assert.deepEqual(alone.map((n) => n.name), [], "有孤立节点");
const next = new Map(nodes.map((n) => [n.id, []]));
for (const e of edges) { next.get(e.from).push(e.to); next.get(e.to).push(e.from); }
const reach = new Set([nodes[0].id]);
for (const id of reach) for (const to of next.get(id)) reach.add(to);
const tally = (list) => Object.entries(Object.groupBy(list, (x) => x.type)).map(([k, v]) => `${k} ${v.length}`).join("，");
const sure = (list, test) => `${list.filter(test).length}/${list.length}`;
console.log(`已查证：流派 ${sure(of("movement"), (n) => n.checked)}，主张 ${sure(of("idea"), (n) => n.checked)}，流派关系 ${sure(edges.filter((e) => ["derived", "against"].includes(e.type)), (e) => e.origin === "wikipedia")}`);
console.log(`节点 ${nodes.length}（${tally(nodes)}）\n关系 ${edges.length}（${tally(edges)}）\n连成一片的节点：${reach.size}/${nodes.length}`);

// 美术馆名单和馆藏统计。展览识别只跑本地样例，不联网
const venues = load("venues"), holdings = load("holdings"), artistsAll = of("artist");
assert.equal(new Set(venues.map((v) => v.name)).size, venues.length, "美术馆名单重复");
for (const v of venues) assert.ok(v.city && /^https?:\/\//.test(v.url) && ["asia", "europe", "americas", "oceania"].includes(v.area) && (!v.id || byId.get(v.id)?.type === "place"), `${v.name} 的美术馆资料不对`);
for (const [name, held] of Object.entries(holdings.held)) assert.ok(venues.some((v) => v.name === name) && Object.keys(held).every((id) => byId.get(id)?.type === "artist"), `${name} 的馆藏统计过期，请运行 node scripts/holdings.mjs`);
for (const [id] of MOVEMENTS) assert.ok(byId.has(`m:${id}`), `展览识别里的流派不存在：${id}`);
const read = reader({ artists: artistsAll, movements: of("movement"), aliases: load("aliases"), han: holdings.han }), seenIn = (title, text) => read({ title, text }).map(([id, via]) => `${byId.get(id).name}${via === "text" ? "~" : ""}`).join();
assert.equal(seenIn("Monet, peindre le temps"), "莫奈");
assert.equal(seenIn("Post-Impressionism and after"), "后印象派");
assert.equal(seenIn("顏水龍的工藝精神"), "颜水龙");
assert.equal(seenIn("André Malraux"), "");
assert.equal(seenIn("Untitled", "with works by Andy Warhol"), "安迪·沃霍尔~");
const now = new Date(2027, 0, 10), fake = (rows) => [{ name: "样例", find: async () => rows }], show = { title: "Claude Monet", start: "2026-12-01", end: "2027-02-01", place: "Musée d'Orsay" };
const got = await findShows({ venues, read, now }, [...fake([show, { ...show, start: "2026-12-03" }, { ...show, end: "2027-01-09" }, { ...show, title: "Monet later", start: "2027-06-01", end: "2027-07-01" }, { ...show, title: "Monet forever", start: "2020-01-01", end: "2030-01-01" }, { ...show, place: "Rijksmuseum", start: "2027-03-01", end: "2027-04-01" }]), { name: "坏掉的来源", find: async () => { throw new Error(); } }]);
assert.equal(mergeShows(got.items, [{ ...got.items[0], title: "莫奈特展", start: "2026-09-01" }]).length, got.items.length, "同一个展览在两处登记，应当合并");
assert.equal(seenIn("Raphaël Zarka—Geometry"), "");
assert.deepEqual([got.items.length, got.items[0].venue, got.failed], [2, "奥赛博物馆", ["坏掉的来源"]], "展览的筛选或合并不对");
assert.equal(rankShows(byId.get("m:impressionism").vector, got.items, byId, all)[0].stops.length, 2, "巡回展没有合成一条");
assert.equal(rankShows(byId.get("a:henri-matisse").vector, [{ title: "x", start: "", hits: [["a:henri-matisse", "text"], ["a:andy-warhol", "title"]] }], byId, all)[0].near[0].n.name, "安迪·沃霍尔", "标题里的主角应当优先");
// 亚洲各馆的展览，由 scripts/shows.mjs 更新
const shows = load("shows"), DATE = /^20\d\d-\d\d-\d\d$/, age = Math.round((Date.now() - Date.parse(shows.day)) / 86400000);
for (const x of shows.items) assert.ok(x.title && DATE.test(x.start) && DATE.test(x.end) && x.start <= x.end && venues.some((v) => v.name === x.venue) && /^https?:\/\//.test(x.url) && x.hits.every(([id]) => byId.has(id)), `展览资料不对，请运行 node scripts/shows.mjs：${x.title}`);
console.log(`亚洲展览 ${shows.items.length} 个，来自 ${shows.places.length} 家馆，${age} 天前更新${age > 14 ? "，该更新了：node scripts/shows.mjs" : ""}`);
const winners = of("movement").map((m) => matchMuseums(m.vector, venues, holdings.held, artistsAll, all)[0].venue.name);
console.log(`美术馆 ${venues.length} 家；按每个流派的口味推荐，出现过 ${new Set(winners).size} 家第一名`);

// 4. 每个条目最像的应当是自己
for (const type of ["movement", "artist", "idea"]) {
  const list = of(type), ids = type === "idea" ? idsOf("idea") : all;
  for (const x of list) assert.equal(match(x.vector, list, ids, 1)[0]?.id, x.id, `${x.name} 匹配不到自己`);
  const pairs = list.flatMap((a, i) => list.slice(0, i).map((b) => [distance(a.vector, b.vector, ids), a.name, b.name])).sort((a, b) => a[0] - b[0]);
  console.log(`${type} 最相近：`, pairs.slice(0, 3).map(([d, a, b]) => `${a}/${b} ${d.toFixed(1)}`).join("，"));
}

console.log(`题目 ${questions.length}，其中看图题 ${shown.length}`);

// 5. 模拟同一个人测两次。参数可只跑一种题量：node scripts/check.mjs 6
// 对比链接：写进去再读出来要一样，坏数据不能让页面出错
{
  const vector = (v) => Object.fromEntries(all.map((id, i) => [id, (v + i * 7) % 101]));
  const group = [{ name: "小林~/#&=%", vector: vector(3) }, { name: "", vector: vector(60) }, { name: "莫奈", vector: vector(20), id: "a:monet" }], link = encodePeople(group, all);
  assert.deepEqual(decodePeople(link, all), { people: group, broken: false }, "对比链接读写不一致");
  assert.ok(!/[\s"<>?]/.test(link), "对比链接里有会断开的字符");
  assert.deepEqual(readLink(`来看看 http://x/${link} `, all), group);
  assert.deepEqual(readLink(`http://x/#vs=小林~${all.map(() => 50).join("-")}，快来`, all).map((p) => p.name), ["小林"]);
  assert.equal(readLink(`结果 http://x/#r=${all.map(() => 50).join("-")}，快来`, all).length, 1);
  for (const bad of ["", "你好", "#r=1-2", "#r=" + all.map(() => 101).join("-"), "#vs=a~1-2/b", "#vs=%E0%A4%A~" + "9-".repeat(3)]) assert.equal(readLink(bad, all).length, 0, bad);
  assert.equal(decodePeople("#r=1", all), null); assert.equal(decodePeople("#vs=a~1", all).broken, true); assert.deepEqual(decodePeople("#vs", all).people, []);
  assert.equal(decodePeople(encodePeople(Array(9).fill(group[1]), all), all).people.length, MOST);
  assert.equal(tidy("  一二三四五六七八九十甲乙丙丁 "), "一二三四五六七八九十甲乙"); assert.equal(tidy("a\ud83d"), "a");
  assert.deepEqual(stack([10, 50, 90]), [0, 0, 0]); assert.deepEqual(stack([50, 51]), [-0.5, 0.5]);
  assert.equal(pairs(group, all).length, 3); assert.equal(shared([group[0], group[0]], [{ id: "x", name: "x", vector: group[0].vector }], all)[0].similarity, 100);
}
let seed = 7;
const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
const clamp = (v) => Math.max(0, Math.min(100, v));
const names = ["strongly_disagree", "disagree", "neutral", "agree", "strongly_agree"];
const take = (truth, per) => score(dimensions, questions, Object.fromEntries(pick(dimensions, questions, per, random).map((q) => {
  const lean = q.toward === "right" ? truth[q.dimension] : 100 - truth[q.dimension];
  return [q.id, names[Math.round(clamp(lean + 25 * normal()) / 25)]];
})));
const kinds = [["总体流派", "movement", all], ["总体艺术家", "artist", all], ["知名艺术家", "known", all], ["主张", "idea", idsOf("idea")],
  ...[["造型", "structure"], ["氛围", "atmosphere"], ["观念", "idea"]].flatMap(([n, a]) => [[`${n}流派`, "movement", idsOf(a)], [`${n}艺术家`, "artist", idsOf(a)]])].map(([n, t, ids]) => [n, t === "known" ? of("artist").filter((a) => a.known) : of(t), ids]);
const people = 800;
for (const per of process.argv[2] ? [Number(process.argv[2])] : [4, 6, 10]) {
  const stat = kinds.map(() => ({ n: 0, same: 0, top5: 0, count: {} }));
  for (let i = 0; i < people; i++) {
    const truth = Object.fromEntries(all.map((id) => [id, clamp(50 + 20 * normal())]));
    const a = take(truth, per), b = take(truth, per);
    kinds.forEach(([, list, ids], j) => {
      const x = match(a, list, ids, 5), y = match(b, list, ids, 5), s = stat[j];
      if (!x.length || !y.length) return;
      s.n++; s.same += x[0].id === y[0].id; s.top5 += y.some((v) => v.id === x[0].id);
      s.count[x[0].name] = (s.count[x[0].name] ?? 0) + 1;
    });
  }
  console.log(`\n${per * dimensions.length} 题`);
  kinds.forEach(([name, list], j) => {
    const s = stat[j], rank = Object.entries(s.count).sort((p, q) => q[1] - p[1]), pct = (v) => `${((100 * v) / s.n).toFixed(0)}%`;
    console.log(`${name}：重测同第一 ${pct(s.same)}，仍在前五 ${pct(s.top5)}，出现过 ${rank.length}/${list.length}，最多 ${rank[0][0]} ${pct(rank[0][1])}`);
  });
}
