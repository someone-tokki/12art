// 中英文切换。界面文字以中文原文为词条：tx`共 ${3} 题` 会去 data/en/ui.json 找“共 {0} 题”。没有译文就显示中文。
// 内容（流派、题目等）的英文在 data/en/graph.json 和 data/en/quiz.json，按编号对应。浏览器和 Node 都能用，Node 里一律是中文。
const KEY = "art-lang", web = typeof window !== "undefined";
function choose() {
  if (!web) return "zh";
  const asked = new URLSearchParams(location.search).get("lang"); // 网址里可以指定，比如 ?lang=en
  if (asked === "en" || asked === "zh") { try { localStorage.setItem(KEY, asked); } catch {} return asked; }
  try { const saved = localStorage.getItem(KEY); if (saved === "en" || saved === "zh") return saved; } catch {}
  return /^zh/i.test(navigator.language) ? "zh" : "en";
}
const read = async (name) => { const r = await fetch(new URL(`../data/en/${name}.json`, import.meta.url)); if (!r.ok) throw new Error(name); return r.json(); };
let picked = choose(), words = {};
if (picked === "en") try { words = await read("ui"); } catch { picked = "zh"; }
export const lang = picked, english = picked === "en";

/** 翻译一个词或一句话，没有译文就原样返回 */
export const tr = (s) => (english && Object.hasOwn(words, s ?? "") ? words[s] : s);
/** 模板写法：tx`你和${name}` */
export const tx = (parts, ...values) => tr(parts.reduce((all, s, i) => `${all}{${i - 1}}${s}`)).replace(/\{(\d)\}/g, (_, i) => values[i]);
/** “美国华盛顿” → “Washington, USA”。没有整句译文时原样返回 */
export const nameOf = (x) => (english && x?.nameEn) || x?.name;
/** 估算审美数值的线索（estimate.mjs 写的中文短语）。英文页面里逐条换成英文 */
export function clue(s) {
  if (!english) return s;
  const born = s.match(/^(\d+) 年代前后出生$/); if (born) return `born around the ${born[1]}s`;
  const tied = s.match(/^与(.+)的关系$/); if (tied) return /[\u4e00-\u9fff]/.test(tied[1]) ? "links to other artists" : `links to ${tied[1].replaceAll("、", ", ")}`;
  return s.split("、").map(tr).join(", ");
}
/** 名字的另一种写法：中文页面给外文名，英文页面给中文名（只限东亚的条目） */
export const other = (n) => (english ? !n.far && n.nameZh : n.nameEn) || "";
/** 一个条目属于哪一类。英文用单数，标题里的“流派”“艺术家”用复数，所以分开写 */
export const TYPE = english ? { movement: "Movement", artist: "Artist", idea: "Idea about art", city: "City", work: "Work", place: "Museum or collection" } : { movement: "流派", artist: "艺术家", idea: "艺术主张", city: "城市", work: "作品", place: "美术馆与收藏地" };
/** 英文句子的开头要大写：“from 1960” → “From 1960” */
export const cap = (s) => (english && s ? s[0].toUpperCase() + s.slice(1) : s);
/** 这个地名是不是在用汉字的地方。别处的馆和人，英文页面里不必再写中文译名 */
export const nearby = (place) => /中国|香港|澳门|台湾|日本|韩国|朝鲜/.test(place ?? "");
/** 本来的中文名。按名字查找、认展览时用 */
export const chinese = (n) => n.nameZh ?? n.name;
/** 图片署名：英文页里换成英文标点 */
export const byline = (s) => (english && s ? tr(s).replaceAll("，", ", ") : s);

/** 把一个节点换成当前语言。英文页面里 name 是英文名，原来的中文名在 nameZh */
export function localizeNode(n, texts) {
  if (!english || n.nameZh) return n;
  // 联网补进来的条目自己带着英文（en）
  const { name, about, ...rest } = { ...n.en, ...texts };
  const title = name ?? n.nameEn;
  if (title && title !== n.name) { n.nameZh = n.name; n.name = title; n.nameEn ??= title; }
  // 还没有英文的介绍和短评不显示，改按图谱里的关系自动写一段，免得夹着中文
  if (n.type !== "city") n.about = about;
  if (n.type === "artist") { n.note = undefined; n.jobs = n.also?.map(tr); }
  for (const k of ["kind", "country", "who"]) if (n[k]) n[k] = tr(n[k]);
  if (n.credit) n.credit = byline(n.credit);
  return Object.assign(n, rest);
}
/** 把整个图谱换成当前语言 */
export async function localize(graph) {
  if (!english) return graph;
  const texts = await read("graph").catch(() => ({})), byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const east = (n) => (n.type === "movement" ? n.area === "east-asia" : n.type === "artist" ? !n.who || nearby(n.who) || /代|三国/.test(n.who) : nearby(n.country));
  for (const n of graph.nodes) n.far = !east(n);
  // 作品和主张跟着作者走，美术馆跟着城市走
  for (const e of graph.edges) { const from = byId.get(e.from), to = byId.get(e.to); if (e.type === "created" || e.type === "proposed") { if (from && to && !from.far) to.far = false; } else if (e.type === "located" && from && to && !to.far) from.far = false; }
  for (const n of graph.nodes) localizeNode(n, texts[n.id]);
  return graph;
}
/** 十条轴和题目 */
export async function localizeQuiz(dimensions, questions = []) {
  if (!english) return;
  const texts = await read("quiz");
  for (const d of dimensions) Object.assign(d, texts.dimensions[d.id]);
  for (const q of questions) q.text = q.pictures ? tr(q.text) : texts.questions[q.id] ?? q.text;
}

/** 网页里写死的文字，和切换语言的按钮 */
if (web) {
  document.documentElement.lang = english ? "en" : "zh-CN";
  if (english) {
    const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const s = walk.currentNode.data.trim(); if (s && tr(s) !== s) walk.currentNode.data = walk.currentNode.data.replace(s, () => tr(s)); }
    for (const e of document.querySelectorAll("[placeholder], [aria-label], meta[name=description]")) for (const a of ["placeholder", "aria-label", "content"]) if (e.hasAttribute(a)) e.setAttribute(a, tr(e.getAttribute(a)));
  }
  for (const b of document.querySelectorAll(".lang")) {
    b.textContent = english ? "中文" : "English"; b.lang = english ? "zh-CN" : "en"; b.hidden = false;
    b.onclick = () => { try { localStorage.setItem(KEY, english ? "zh" : "en"); } catch {} const url = new URL(location.href); url.searchParams.delete("lang"); history.replaceState(history.state, "", url); location.reload(); };
  }
}
