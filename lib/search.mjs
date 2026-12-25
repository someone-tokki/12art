// 按名字查找：不分大小写和空格，容许写错一两个字，也认得“徐冰 引力剧场”这种“作者加作品”的写法。
import { chinese, tx } from "./lang.mjs";
export const plain = (s) => (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f·．・.\s\-,'’"“”《》]/g, "").toLowerCase();
const HAN = /[\u4e00-\u9fff]/;

/** 改几个字能变成对方；超过 max 就不再细算 */
function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    if (Math.min(...next) > max) return max + 1;
    row = next;
  }
  return row[b.length];
}
/** 名字和要找的词有多接近：0 相同，1 开头相同，2 包含，3 差一两个字，9 不是。两边都要先 plain() */
export function closeness(q, name) {
  if (!q || !name) return 9;
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  const allowed = HAN.test(q) ? (q.length >= 6 ? 2 : q.length >= 3 ? 1 : 0) : q.length >= 9 ? 2 : q.length >= 5 ? 1 : 0;
  return allowed && edits(q, name, allowed) <= allowed ? 3 : 9;
}
/** 一个条目可以被搜到的写法：头两个是中外文全名，后面是名和姓分开的每一段，以及别名、其他译名 */
export const spellings = (n, aliases = []) => { const full = [plain(chinese(n)), plain(n.nameEn)], parts = `${chinese(n)} ${n.nameEn ?? ""}`.split(/[\s·]+/).map(plain).filter((w) => w.length >= (HAN.test(w) ? 2 : 5)), others = aliases.flatMap((a) => [plain(a), ...a.split(/[\s·]+/).map(plain).filter((w) => HAN.test(w) && w.length >= 2)]); return [...full, ...new Set([...parts, ...others])]; };
/** 是靠哪个别名对上的；用全名就能对上时返回空 */
export const viaAlias = (q, n, aliases = []) => (Math.min(closeness(q, plain(chinese(n))), closeness(q, plain(n.nameEn))) < 3 ? "" : aliases.find((a) => a.split(/[\s·]+/).some((w) => plain(w) === q) || closeness(q, plain(a)) < 9) ?? "");
export const nearest = (q, list) => Math.min(9, ...list.map((name, i) => { const d = closeness(q, name); return i > 1 && d < 3 ? Math.max(d, 1) : d; }));
/** 从“徐冰 引力剧场”“徐冰的引力剧场”里分出作者。artists 是 [节点, 简化的中文名, 简化的外文名, 兼任, 各种写法]，最后一项可以没有 */
export function splitMaker(text, artists) {
  const q = plain(text); let best = null;
  for (const [n, zh, en, , names] of artists) for (const name of names ?? [zh, en]) {
    if (!name || name.length < 2 || q.length <= name.length + 1 || (best && name.length <= best.length)) continue;
    const rest = q.startsWith(name) ? q.slice(name.length).replace(/^的/, "") : q.endsWith(name) ? q.slice(0, -name.length) : "";
    if (rest.length >= 2) best = { maker: n, title: rest, length: name.length };
  }
  return best;
}
/** 都查不到时，去这些网站接着找 */
export const elsewhere = (name) => { const q = encodeURIComponent(name); return [[tx`必应`, `https://www.bing.com/search?q=${q}`], [tx`百度`, `https://www.baidu.com/s?wd=${q}`], [tx`谷歌艺术与文化`, `https://artsandculture.google.com/search?q=${q}`]]; };
