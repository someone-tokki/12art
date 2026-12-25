// 把三家美术馆的开放目录接进来：国立台湾美术馆、惠特尼美术馆、美国国家美术馆（华盛顿）。只有文字，不含图片。
// 图谱里已有的艺术家 → 作品补进 data/works/；图谱里没有的 → 记进 data/museums-more.json，供“扩大搜索”查找。
// 先把这些文件下载到同一个文件夹：
//   ntmofa.json           https://collections.culture.tw/getMetadataList.aspx?FORMAT=OpenData&DN=ntmofa （台湾政府资料开放授权条款第 1 版，要注明来源）
//   whitney-artists.csv、whitney-artworks.csv   https://github.com/whitneymuseum/open-access （CC0）
//   nga-constituents.csv、nga-objects_constituents.csv、nga-objects.csv   https://github.com/NationalGalleryOfArt/opendata （CC0，后两个共约 120 MB）
// 再运行：node scripts/museum-works.mjs 文件夹路径 ，然后 node scripts/works-index.mjs     （繁转简用到 macOS 自带的功能）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dir = process.argv[2];
if (!dir) { console.log("用法：node scripts/museum-works.mjs 文件夹路径"); process.exit(1); }
const root = new URL("../data/", import.meta.url), at = (name) => path.join(dir, name);

/** 一行一行读 CSV，不把大文件整个放进内存 */
function* rows(file) {
  const fd = fs.openSync(file), buffer = Buffer.alloc(1 << 20), decoder = new TextDecoder(); let head, row = [], cell = "", quoted = false, maybe = false;
  const done = () => { row.push(cell.replace(/\r$/, "")); cell = ""; const r = row; row = []; if (!head) { head = r.map((h) => h.replace(/^\ufeff/, "")); return null; } return Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])); };
  for (let n; (n = fs.readSync(fd, buffer));) for (const c of decoder.decode(buffer.subarray(0, n), { stream: true })) {
    if (maybe) { maybe = false; if (c === '"') { cell += c; continue; } quoted = false; }
    if (quoted) { if (c === '"') maybe = true; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { const r = done(); if (r) yield r; }
    else cell += c;
  }
  if (cell || row.length) { const r = done(); if (r) yield r; }
  fs.closeSync(fd);
}
function simplify(list) {
  const a = path.join(os.tmpdir(), `art-${process.pid}-a.json`), b = path.join(os.tmpdir(), `art-${process.pid}-b.json`);
  fs.writeFileSync(a, JSON.stringify(list));
  execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("Foundation");$.NSString.stringWithContentsOfFileEncodingError(${JSON.stringify(a)},4,null).stringByApplyingTransformReverse("Hant-Hans",false).writeToFileAtomicallyEncodingError(${JSON.stringify(b)},true,4,null);`]);
  const out = JSON.parse(fs.readFileSync(b)); fs.rmSync(a); fs.rmSync(b);
  if (out.length !== list.length) throw new Error("繁转简后数量不对");
  return out;
}
const words = (s) => ((s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g) ?? []).sort().join(" ");
const plain = (s) => (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f\W_]/gu, (c) => (/[\u3400-\u9fff\u3040-\u30ff]/.test(c) ? c : "")).toLowerCase();
const year = (s) => parseInt(String(s ?? "").match(/\b1\d{3}\b|\b20\d\d\b/)?.[0], 10) || null;
const dull = /^\W*(untitled|無題|无题)\W*$|^\[?plate|^page|^folio|^study$|^sketch\b|^verso|^cover|^title page/i;

const graph = JSON.parse(fs.readFileSync(new URL("graph.json", root))), artists = graph.nodes.filter((n) => n.type === "artist"), aliases = JSON.parse(fs.readFileSync(new URL("aliases.json", root)));
const byQ = new Map(artists.filter((n) => n.wikidata).map((n) => [n.wikidata, n])), byWords = new Map(artists.map((n) => [words(n.nameEn), n])), byHan = new Map();
for (const n of artists) for (const name of [n.name, ...(aliases[n.id] ?? [])]) if (/^[\u4e00-\u9fff]{2,4}$/.test(name) && !byHan.has(name)) byHan.set(name, n);

const mine = new Map(), others = { ntmofa: [], whitney: [] };
const give = (n, w) => { if (!mine.has(n.id)) mine.set(n.id, []); mine.get(n.id).push(w); };
/** 从很多件里挑几件：先挑有名字的、重要门类的，同一年同一类不要太多 */
const choose = (list, count, rank) => { const seen = new Set(), used = new Map(), out = [], sorted = list.filter((w) => w.name && !dull.test(w.name) && w.name.length < 90).sort((a, b) => rank(a) - rank(b)); for (const loose of [false, true]) for (const w of sorted) { const k = plain(w.name), g = `${w.kind}${w.year}`; if (out.length >= count || seen.has(k) || (!loose && (used.get(g) ?? 0) >= 2)) continue; seen.add(k); used.set(g, (used.get(g) ?? 0) + 1); out.push(w); } return out; };

/* 国立台湾美术馆 */
{
  const all = JSON.parse(fs.readFileSync(at("ntmofa.json"))).filter((w) => w.Creator?.trim() && !/待查|不詳|佚名/.test(w.Creator)), zh = simplify(all.flatMap((w) => [w.Creator.trim(), w.MainTitle.trim(), w.Type.split("\\").pop()])), people = new Map();
  all.forEach((w, i) => { const name = zh[i * 3].replace(/[（(].*/, "").replace(/\s+/g, ""); if (!people.has(name)) people.set(name, { tw: w.Creator.trim().replace(/[（(].*/, ""), list: [] }); people.get(name).list.push({ name: zh[i * 3 + 1], year: year(w.CreatedYear), kind: zh[i * 3 + 2], id: w.Identifier }); });
  const url = (id) => `https://collections.culture.tw/Object.aspx?SYSUID=12&RNO=${Buffer.from(id).toString("base64").replace(/=+$/, "")}`, big = ["油画", "水墨", "雕塑", "胶彩画", "版画", "新媒体艺术", "复合媒材", "书法", "摄影", "水彩画"], rank = (w) => { const i = big.indexOf(w.kind); return (i < 0 ? 20 : i) + (w.year ? 0 : 5); };
  for (const [name, { tw, list }] of people) {
    const n = byHan.get(name) ?? byHan.get(tw), pick = choose(list, n ? 16 : 6, rank);
    if (n) for (const w of pick) give(n, { name: w.name, year: w.year, kind: w.kind, place: "国立台湾美术馆", url: url(w.id), site: "国立台湾美术馆" });
    else if (/^[\u3400-\u9fff·]{2,}$/.test(name)) others.ntmofa.push([name, tw === name ? "" : tw, list.length, pick.map((w) => [w.name, w.year, w.kind, w.id])]);
  }
}
/* 惠特尼 */
{
  const KIND = { Paintings: "绘画", Sculpture: "雕塑", Installations: "装置", Photographs: "摄影", Prints: "版画", Drawings: "素描", Video: "录像", "Digital Art": "数字艺术", Film: "电影", "Sound Work": "声音", "Performance Art": "行为" }, order = ["绘画", "雕塑", "装置", "录像", "电影", "数字艺术", "声音", "行为", "摄影", "素描", "版画"], rank = (w) => { const i = order.indexOf(w.kind); return i < 0 ? 20 : i; };
  const works = new Map();
  for (const w of rows(at("whitney-artworks.csv"))) { const id = w.artist_ids.split(/[,;|]/)[0].trim(); if (!works.has(id)) works.set(id, []); works.get(id).push({ name: w.title, year: year(w.display_date), kind: KIND[w.classification], id: w.id }); }
  for (const a of rows(at("whitney-artists.csv"))) {
    const born = +a.begin_date || null, same = byWords.get(words(a.display_name)), n = byQ.get(a.wikidata_id) ?? (same && born && same.born && Math.abs(born - same.born) <= 1 ? same : null), pick = choose(works.get(a.id) ?? [], n ? 12 : 5, rank);
    if (n) for (const w of pick) give(n, { name: w.name, year: w.year, kind: w.kind, place: "惠特尼美术馆", url: `https://whitney.org/collection/works/${w.id}`, site: "惠特尼美术馆" });
    else if (pick.length) others.whitney.push([+a.id, a.display_name, born, +a.end_date || null, a.wikidata_id || "", pick.map((w) => [w.name, w.year, w.kind ?? "", w.id])]);
  }
}
/* 美国国家美术馆：只补图谱里已有的人；没有收录的多数在 Wikidata 能查到 */
{
  const cache = at("nga.json"); let found;
  if (fs.existsSync(cache)) found = JSON.parse(fs.readFileSync(cache));
  else {
    const who = new Map(), owner = new Map(); found = {};
    for (const r of rows(at("nga-constituents.csv"))) { const born = parseInt(r.beginyear, 10), same = byWords.get(words(r.forwarddisplayname)), n = byQ.get(r.wikidataid) ?? (same?.born === born ? same : null); if (n) who.set(r.constituentid, n.id); }
    for (const r of rows(at("nga-objects_constituents.csv"))) if (who.has(r.constituentid) && r.roletype === "artist" && !owner.has(r.objectid)) owner.set(r.objectid, who.get(r.constituentid));
    for (const r of rows(at("nga-objects.csv"))) { const id = owner.get(r.objectid); if (id) (found[id] ??= []).push([r.title, r.beginyear, r.classification, r.objectid, r.attribution]); }
    fs.writeFileSync(cache, JSON.stringify(found));
  }
  const KIND = { Painting: "绘画", Sculpture: "雕塑", Photograph: "摄影", Print: "版画", Drawing: "素描", Portfolio: "作品集", "Decorative Art": "工艺", "Time-Based Media Art": "影像" }, order = ["绘画", "雕塑", "影像", "摄影", "素描", "版画"], rank = (w) => { const i = order.indexOf(w.kind); return i < 0 ? 20 : i; }, byId = new Map(artists.map((n) => [n.id, n]));
  for (const [id, list] of Object.entries(found)) {
    // 注明“仿”“后人作”“画室”的不收
    const own = list.filter((r) => !/after|follower|studio|workshop|imitator|circle of|attributed|style of|manner of|copy/i.test(r[4])).map(([name, y, kind, no]) => ({ name, year: +y || null, kind: KIND[kind], id: no }));
    for (const w of choose(own, 12, rank)) give(byId.get(id), { name: w.name, year: w.year, kind: w.kind, place: "美国国家美术馆", url: `https://www.nga.gov/collection/art-object-page.${w.id}.html`, site: "美国国家美术馆" });
  }
}

/* 写入：重跑时先去掉这三家旧的，再放新的 */
const PLACES = new Set(["国立台湾美术馆", "惠特尼美术馆", "美国国家美术馆"]), made = new Map();
for (const e of graph.edges) if (e.type === "created") { if (!made.has(e.from)) made.set(e.from, []); made.get(e.from).push(e.to); }
const node = new Map(graph.nodes.map((n) => [n.id, n])); let added = 0, people = 0;
const json = (x) => JSON.stringify(x).replaceAll('":', '": ').replaceAll(',"', ', "');
for (const n of artists) {
  const file = new URL(`works/${n.id.slice(2)}.json`, root), old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)).filter((w) => !PLACES.has(w.site)) : [], fresh = mine.get(n.id) ?? [];
  if (!old.length && !fresh.length) continue;
  const have = new Set([...old, ...(made.get(n.id) ?? []).map((id) => node.get(id))].flatMap((w) => [plain(w.name), plain(w.nameEn)]).filter(Boolean)), keep = fresh.filter((w) => { const k = plain(w.name); return k && !have.has(k) && have.add(k); });
  if (keep.length) people++; added += keep.length;
  // 不知道年份的作品，目录里常填作者的出生年：早于十几岁的年份一律不要
  for (const w of keep) if (w.year && n.born && w.year < n.born + 12) delete w.year;
  for (const w of keep) for (const k of Object.keys(w)) if (w[k] == null) delete w[k];
  const list = [...old, ...keep]; n.more = list.length;
  fs.writeFileSync(file, `[\n${list.map((w) => JSON.stringify(w)).join(",\n")}\n]\n`);
}
const lines = (list) => list.map((x) => JSON.stringify(x)).join(",\n");
fs.writeFileSync(new URL("museums-more.json", root), `{\n"ntmofa": [\n${lines(others.ntmofa)}\n],\n"whitney": [\n${lines(others.whitney)}\n]\n}\n`);
fs.writeFileSync(new URL("graph.json", root), `{\n"nodes": [\n${graph.nodes.map(json).join(",\n")}\n],\n"edges": [\n${graph.edges.map(json).join(",\n")}\n]\n}\n`);
console.log(`给 ${people} 位艺术家补了 ${added} 件；图谱外：台湾美术馆 ${others.ntmofa.length} 人，惠特尼 ${others.whitney.length} 人`);
