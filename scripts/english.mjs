// 检查英文有没有译全。check.mjs 会调用，也可以单独运行：node scripts/english.mjs
// 界面文字：源码里每个 tx`…` 都要在 data/en/ui.json 里。内容：题目、流派、主张、城市、艺术家身份都要有英文。
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { AREA_NAME } from "../lib/estimate.mjs";
import { SOURCES } from "../lib/sources.mjs";
import * as shows from "../lib/shows.mjs";

const root = new URL("../", import.meta.url), text = (p) => fs.readFileSync(new URL(p, root), "utf8"), load = (p) => JSON.parse(text(`data/${p}.json`));
const HAN = /[\u3400-\u9fff]/, holes = (s) => [...s.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join();

/** 源码里所有 tx`…` 的词条：${…} 依次换成 {0}、{1}。模板可以套模板，所以要逐字读 */
export function keysOf(src) {
  const keys = new Set(); let i = 0;
  const past = (mark, from) => { const at = src.indexOf(mark, from); return at < 0 ? src.length : at + mark.length; };
  const template = () => {
    let key = "", n = 0;
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") { key += src[i + 1]; i += 2; }
      else if (src[i] === "$" && src[i + 1] === "{") { i += 2; key += `{${n++}}`; code(true); i++; }
      else key += src[i++];
    }
    i++; return key;
  };
  const code = (inside) => {
    let depth = 0, last = "";
    while (i < src.length) {
      const c = src[i], next = src[i + 1];
      if (inside && c === "}" && depth === 0) return;
      if (c === "/" && next === "/") { i = past("\n", i); continue; }
      if (c === "/" && next === "*") { i = past("*/", i + 2); continue; }
      if (c === "/" && (last === "" || "(,=:[!&|?{};+>".includes(last))) { // 正则
        let set = false;
        for (i++; i < src.length && (src[i] !== "/" || set); i++) { if (src[i] === "\\") i++; else if (src[i] === "[") set = true; else if (src[i] === "]") set = false; }
        i++; last = "x"; continue;
      }
      if (c === '"' || c === "'") { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++; i++; last = "x"; continue; }
      if (c === "`") { const tagged = /\btx$/.test(src.slice(Math.max(0, i - 3), i)); i++; const key = template(); if (tagged) keys.add(key); last = "x"; continue; }
      if (c === "{") depth++; if (c === "}") depth--;
      if (!/\s/.test(c)) last = c;
      i++;
    }
  };
  code(false); return keys;
}

/** 返回一串问题，空的就是都译好了 */
export function missingEnglish() {
  const ui = load("en/ui"), graph = load("graph"), texts = load("en/graph"), quiz = load("en/quiz"), wrong = [];
  const word = (s, where) => { if (s && HAN.test(s) && !Object.hasOwn(ui, s)) wrong.push(`${where}：ui.json 里没有“${s}”`); };
  for (const dir of ["quiz", "graph", "artist", "lib"]) for (const f of fs.readdirSync(new URL(`${dir}/`, root)).filter((f) => /\.m?js$/.test(f) && f !== "lang.mjs")) for (const key of keysOf(text(`${dir}/${f}`))) word(key, `${dir}/${f}`);
  for (const [zh, en] of Object.entries(ui)) {
    if (holes(zh) !== holes(en)) wrong.push(`ui.json：“${zh}”的空位和译文不一样`);
    if (HAN.test(en)) wrong.push(`ui.json：“${zh}”的译文里还有中文`);
  }
  // 数据里直接显示的词
  for (const n of graph.nodes) { for (const k of ["kind", "country", "credit"]) word(n[k], n.id); for (const s of n.also ?? []) word(s, n.id); }
  for (const s of Object.values(AREA_NAME)) word(s, "地区");
  for (const s of [...SOURCES, ...Object.values(shows).filter((x) => Array.isArray(x) && x[0]?.find).flat()]) word(s.name, "来源");
  for (const v of load("venues").venues ?? load("venues")) { word(v.city, v.name); word(v.note, v.name); if (!v.nameEn) wrong.push(`${v.name} 没有外文名`); }
  for (const e of load("museums").mplus) { word(e.from, "M+ 的艺术家"); for (const w of e.works) word(w[3], "M+ 的藏品"); }
  // 内容
  const need = { movement: ["name", "period", "region", "features", "fit", "about"], idea: ["name", "claim", "source"], city: ["note"], artist: ["who"] };
  for (const n of graph.nodes) for (const k of need[n.type] ?? []) if ((k === "name" || n[k]) && !(texts[n.id]?.[k])) wrong.push(`${n.id} 的 ${k} 没有英文`);
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const [id, t] of Object.entries(texts)) { if (!ids.has(id)) wrong.push(`en/graph.json 里的 ${id} 已经不在图谱里`); if (HAN.test(JSON.stringify(t))) wrong.push(`${id} 的英文里还有中文`); }
  for (const d of load("dimensions")) if (!quiz.dimensions[d.id]) wrong.push(`维度 ${d.id} 没有英文`);
  for (const q of load("questions")) if (q.pictures) word(q.text, q.id); else if (!quiz.questions[q.id]) wrong.push(`${q.id} 没有英文`);
  return wrong;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const wrong = missingEnglish(); console.log(wrong.length ? wrong.join("\n") : "英文都译全了"); process.exitCode = wrong.length ? 1 : 0; }
