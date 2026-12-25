// 把美术馆公开的藏品资料整理成 data/museums.json，供“库里没有”时查找，也给详情页补馆藏作品。
// 来源：M+（香港）、MoMA（纽约）和 Tate（英国）的开放数据，都是 CC0。只有文字，不含图片。
// 先把四个文件下载到同一个文件夹：
//   constituents.csv、objects.csv  https://github.com/mplusmuseum/collection-data
//   Artists.csv                    https://github.com/MuseumofModernArt/collection
//   artist_data.csv                https://github.com/tategallery/collection （2014 年后不再更新）
// 再运行：node scripts/museums.mjs 文件夹路径      （繁转简用到 macOS 自带的功能）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dir = process.argv[2];
if (!dir) { console.log("用法：node scripts/museums.mjs 文件夹路径"); process.exit(1); }

function csv(name) {
  const s = fs.readFileSync(path.join(dir, name), "utf8").replace(/^\ufeff/, ""), rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
function simplify(list) {
  const a = path.join(os.tmpdir(), `art-${process.pid}-in.json`), b = path.join(os.tmpdir(), `art-${process.pid}-out.json`);
  fs.writeFileSync(a, JSON.stringify(list));
  execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("Foundation");$.NSString.stringWithContentsOfFileEncodingError(${JSON.stringify(a)},4,null).stringByApplyingTransformReverse("Hant-Hans",false).writeToFileAtomicallyEncodingError(${JSON.stringify(b)},true,4,null);`]);
  const out = JSON.parse(fs.readFileSync(b)); fs.rmSync(a); fs.rmSync(b);
  if (out.length !== list.length) throw new Error("繁转简后数量不对");
  return out;
}
const json = (s) => { try { return JSON.parse(s || "[]") ?? []; } catch { return []; } };
const number = (s) => { const y = parseInt(s, 10); return y > 0 ? y : null; };
const key = (s) => (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g)?.sort().join("") ?? "";

const graph = JSON.parse(fs.readFileSync(new URL("../data/graph.json", import.meta.url)));
const artists = graph.nodes.filter((n) => n.type === "artist"), byName = new Map(artists.map((n) => [n.name, n])), byKey = new Map(artists.map((n) => [key(n.nameEn), n]));
// 同名还要年份对得上，才算同一个人；两边都没有年份时只认中文名
const same = (n, born) => n && (born && n.born ? Math.abs(born - n.born) <= 2 : false);
const inGraph = (zh, en, born) => [byName.get(zh), key(en) && byKey.get(key(en))].find((n) => same(n, born))?.id;

/* M+ */
const works = new Map();
for (const o of csv("objects.csv")) {
  if (o.publicAccess && o.publicAccess !== "true" || o.archivalLevel) continue;
  for (const id of json(o.constituents)) { if (!works.has(String(id))) works.set(String(id), []); works.get(String(id)).push(o); }
}
const people = csv("constituents.csv").filter((c) => c.type === "Individual" && c.publicAccess === "true" && works.has(c.id));
// 一个人最多留 12 件，轮流取不同年份和类别，避免全是同一套
const some = (list) => { const groups = new Map(); for (const o of list) { const k = o.category + o.beginDate; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); } const out = []; for (let i = 0; out.length < Math.min(12, list.length); i++) for (const g of groups.values()) if (g[i] && out.length < 12) out.push(g[i]); return out.sort((a, b) => a.beginDate - b.beginDate); };
const picked = people.map((c) => some(works.get(c.id)));
const words = [...new Set([...people.flatMap((c) => [c.nameTC, c.nationalityTC]), ...picked.flat().flatMap((o) => [o.titleTC, ...json(o.categoryTC)])])], simple = simplify(words), zh = new Map(words.map((w, i) => [w, simple[i]]));
const mplus = people.map((c, i) => {
  const name = zh.get(c.nameTC) || c.name, born = number(c.beginDate), all = works.get(c.id), count = {};
  for (const o of all) for (const k of json(o.category)) count[k] = (count[k] ?? 0) + 1;
  const e = {
    id: c.id, name, nameEn: c.name, tw: c.nameTC && c.nameTC !== name ? c.nameTC : undefined, born, died: number(c.endDate),
    from: zh.get(c.nationalityTC)?.replace(/籍$/, "") || undefined, nation: c.nationality || undefined,
    kinds: Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k), roles: json(c.roles).filter((r) => /^[A-Z]/.test(r)), total: all.length,
    node: inGraph(name, c.name, born),
    works: picked[i].map((o) => [zh.get(o.titleTC) || o.title, o.title, number(o.beginDate), json(o.categoryTC).map((k) => zh.get(k)).slice(-1)[0] ?? "", o.objectNumber]),
  };
  if (/未详|待考|研究/.test(e.from ?? "") || e.nation === "Research Needed") delete e.from, delete e.nation;
  return e;
});

/* MoMA：有 Wikidata 编号的人不必重复收 */
const moma = csv("Artists.csv").filter((a) => a.Gender && !a["Wiki QID"] && !inGraph("", a.DisplayName, number(a.BeginDate)))
  .map((a) => [+a.ConstituentID, a.DisplayName, a.Nationality.replace("Nationality unknown", ""), number(a.BeginDate), number(a.EndDate)]);

/* Tate：姓名原来是“姓, 名” */
const tate = csv("artist_data.csv").filter((a) => a.gender && a.url).map((a) => [+a.id, a.name.split(", ").reverse().join(" ").trim(), a.placeOfBirth, number(a.yearOfBirth), number(a.yearOfDeath), a.url.replace(/^.*\/artists\//, "")])
  .filter(([, name, , born]) => !inGraph("", name, born));

const lines = (list) => list.map((x) => JSON.stringify(x)).join(",\n");
fs.writeFileSync(new URL("../data/museums.json", import.meta.url), `{\n"mplus": [\n${lines(mplus)}\n],\n"moma": [\n${lines(moma)}\n],\n"tate": [\n${lines(tate)}\n]\n}\n`);
console.log(`M+ ${mplus.length} 人（${mplus.filter((e) => e.node).length} 人已在图谱里），MoMA ${moma.length} 人，Tate ${tate.length} 人`);
