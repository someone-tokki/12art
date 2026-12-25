// 多人对比：链接格式、两两相似度、共同接近的条目。不依赖页面，浏览器和 Node 都能用。
import { similarity } from "./quiz.mjs";
import { tx } from "./lang.mjs";

export const MOST = 4, NAME = 12;
/** 每个人一种形状，配合颜色使用，色弱或黑白打印时也能分清。坐标以 0,0 为中心，半径约 10 */
export const SHAPES = [
  "M-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z",
  "M-8 -8H8V8H-8Z",
  "M0 -11L11 0L0 11L-11 0Z",
  "M0 -10L10.5 8.5H-10.5Z",
];

/** 名字去掉多余空白和残缺的表情符号，最多 12 个字 */
export const tidy = (name) => [...String(name ?? "").replace(/\p{Surrogate}/gu, "").replace(/[\s\p{Cc}]+/gu, " ").trim()].slice(0, NAME).join("");
export const keyOf = (vector, ids) => ids.map((id) => Math.round(vector[id])).join("-");
function readValues(text, ids) {
  if (!/^\d{1,3}(-\d{1,3})*$/.test(text ?? "")) return null;
  const values = text.split("-").map(Number);
  return values.length === ids.length && values.every((v) => v <= 100) ? Object.fromEntries(ids.map((id, i) => [id, values[i]])) : null;
}

/* 对比链接：#vs=名字~10 个数值~图谱编号/名字~10 个数值。名字没填就留空，图谱编号只有艺术家和流派才有 */
const pack = (text) => encodeURIComponent(text).replaceAll("~", "%7E");
const unpack = (text) => { try { return decodeURIComponent(text ?? ""); } catch { return ""; } };
export const encodePeople = (people, ids) => "#vs=" + people.map((p) => [pack(tidy(p.name)), keyOf(p.vector, ids), ...(p.id ? [pack(p.id)] : [])].join("~")).join("/");
/** 不是对比链接时返回 null；broken 表示有人的数据不完整，已跳过 */
export function decodePeople(hash, ids) {
  if (!/^#vs(=|$)/.test(hash)) return null;
  const parts = hash.slice(4).split("/").filter(Boolean);
  const people = parts.map((part) => { const [name, values, id] = part.split("~"), vector = readValues(values?.match(/^[\d-]+/)?.[0], ids); return vector && { name: tidy(unpack(name)), vector, ...(id ? { id: unpack(id) } : {}) }; }).filter(Boolean);
  return { people: people.slice(0, MOST), broken: people.length < parts.length };
}
/** 从粘贴的文字里认出结果链接或对比链接，认不出返回 [] */
export function readLink(text, ids) {
  const many = text.match(/#vs=[^\s"<>]+/)?.[0];
  if (many) return decodePeople(many, ids).people;
  const vector = readValues(text.match(/#r=([\d-]+)/)?.[1], ids);
  return vector ? [{ name: "", vector }] : [];
}

/** 两两相似度，从高到低。a、b 是在 people 里的位置 */
export const pairs = (people, ids) => people.flatMap((p, a) => people.slice(a + 1).map((q, k) => ({ a, b: a + 1 + k, exact: similarity(p.vector, q.vector, ids) }))).map((x) => ({ ...x, similarity: Math.round(x.exact) })).sort((x, y) => y.exact - x.exact);
/** 每个维度上最远的两个人差多少，从小到大 */
export const spreads = (people, dimensions) => dimensions.map((d) => { const v = people.map((p) => p.vector[d.id]); return { d, gap: Math.max(...v) - Math.min(...v) }; }).sort((a, b) => a.gap - b.gap);
/** 大家都接近的条目：按其中相似度最低的那个人排，一个人很喜欢、另一个人讨厌的不会靠前 */
export const shared = (people, items, ids, top = 5) => items.map((item) => ({ id: item.id, name: item.name, exact: Math.min(...people.map((p) => similarity(p.vector, item.vector, ids))) })).sort((a, b) => b.exact - a.exact).slice(0, top).map((x) => ({ ...x, similarity: Math.round(x.exact) }));
/** a 接近而 b 不接近的条目，差距最大的一个 */
export const divides = (a, b, items, ids) => items.map((item) => { const mine = similarity(a.vector, item.vector, ids), theirs = similarity(b.vector, item.vector, ids); return { id: item.id, name: item.name, mine: Math.round(mine), theirs: Math.round(theirs), gap: mine - theirs }; }).sort((x, y) => y.gap - x.gap)[0];
// 分界参照 287 位知名艺术家两两之间的相似度：一成低于 43，一半低于 63，一成高于 81
export const verdict = (value) => (value >= 90 ? tx`几乎一模一样` : value >= 78 ? tx`审美很合拍` : value >= 62 ? tx`有不少共同点` : value >= 46 ? tx`各有各的口味` : tx`审美差得很远`);

/** 坐标图上几乎重合的点往右挪一点，免得后画的盖住先画的。只影响显示 */
export function part(spots, size) {
  const result = [];
  for (const [x, y] of spots) { let at = x; while (result.some(([a, b]) => Math.hypot(a - at, b - y) < size * 0.8)) at += size; result.push([at, y]); }
  return result;
}
/** 数值太近的标记会叠在一起。返回每个人上下错开的格数（0 是正中） */
export function stack(values, near = 4.5) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), result = values.map(() => 0);
  for (let i = 0; i < order.length;) {
    let j = i + 1;
    while (j < order.length && order[j][0] - order[j - 1][0] < near) j++;
    // 同一堆里按人的先后从上往下放
    order.slice(i, j).map((x) => x[1]).sort((a, b) => a - b).forEach((who, k) => (result[who] = k - (j - i - 1) / 2));
    i = j;
  }
  return result;
}
