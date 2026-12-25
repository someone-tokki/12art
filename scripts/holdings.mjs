// 统计 data/venues.json 里每家美术馆有哪些艺术家的作品，推荐美术馆时要用。运行：node scripts/holdings.mjs
// 改了 data/venues.json、data/works/，或图谱里作品的收藏地，都要重跑。
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const at = (name) => new URL(`../data/${name}`, import.meta.url), load = (name) => JSON.parse(fs.readFileSync(at(name)));
const { nodes, edges } = load("graph.json"), venues = load("venues.json"), byId = new Map(nodes.map((n) => [n.id, n]));
const venueOf = new Map(venues.flatMap((v) => [v.name, v.nameEn, ...(v.aka ?? [])].map((name) => [name, v.name])));
const held = Object.fromEntries(venues.map((v) => [v.name, {}]));
/** 同一件作品会在图谱和 data/works 里各出现一次，按标题去重 */
const seen = new Set();
const add = (place, artist, title) => {
  let name = venueOf.get(place);
  // 科隆这两家 1976 年分家，二十世纪的作品归了路德维希，公开资料里有些还写着旧馆名
  if (name === "瓦尔拉夫-里夏茨博物馆" && byId.get(artist)?.born >= 1870) name = "路德维希博物馆";
  const key = `${name} ${artist} ${title}`;
  if (!name || !byId.get(artist)?.vector || seen.has(key)) return;
  seen.add(key); held[name][artist] = (held[name][artist] ?? 0) + 1;
};
const maker = new Map(edges.filter((e) => e.type === "created").map((e) => [e.to, e.from]));
for (const e of edges) if (e.type === "housed") add(byId.get(e.to).name, maker.get(e.from), byId.get(e.from).name);
for (const file of fs.readdirSync(at("works/"))) for (const w of load(`works/${file}`)) if (w.place) add(w.place, `a:${file.slice(0, -5)}`, w.name);
// 节点上记着三家馆的编号，就算没列出作品，也说明馆里有
for (const n of nodes) for (const [key, place] of [["mplus", "M+"], ["moma", "MoMA"], ["tate", "Tate"]]) if (n[key] && n.vector) held[venueOf.get(place)][n.id] ??= 1;

// 查台湾的展览要对照繁体名字。浏览器不会繁简转换，所以把名字里用到的繁体字先转好（用到 macOS 自带的功能）
const names = [...new Set([...nodes.filter((n) => ["artist", "movement"].includes(n.type)).map((n) => n.name), ...Object.values(load("aliases.json")).flat()].join("").match(/[\u3400-\u9fff]/g))];
const input = path.join(os.tmpdir(), `art-${process.pid}-in.txt`), output = path.join(os.tmpdir(), `art-${process.pid}-out.txt`);
fs.writeFileSync(input, names.join(""));
execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("Foundation");$.NSString.stringWithContentsOfFileEncodingError(${JSON.stringify(input)},4,null).stringByApplyingTransformReverse("Hans-Hant",false).writeToFileAtomicallyEncodingError(${JSON.stringify(output)},true,4,null);`]);
const traditional = [...fs.readFileSync(output, "utf8")]; fs.rmSync(input); fs.rmSync(output);
if (traditional.length !== names.length) throw new Error("简转繁后字数不对");
const han = names.map((c, i) => (c === traditional[i] ? "" : traditional[i] + c)).join("");

const kept = Object.entries(held).map(([name, artists]) => [name, Object.fromEntries(Object.entries(artists).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)))]).filter(([, a]) => Object.keys(a).length);
fs.writeFileSync(at("holdings.json"), `{\n"han": ${JSON.stringify(han)},\n"held": {\n${kept.map(([name, a]) => `${JSON.stringify(name)}: ${JSON.stringify(a)}`).join(",\n")}\n}}\n`);
console.log(`${kept.length} 家馆，${kept.reduce((s, [, a]) => s + Object.keys(a).length, 0)} 条“馆和艺术家”，繁简对照 ${han.length / 2} 字`);
