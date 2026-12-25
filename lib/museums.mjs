// 推荐美术馆：只用本地资料计算，不联网。data/venues.json 是美术馆名单，data/holdings.json 是每家馆有哪些艺术家的作品。
import { similarity } from "./quiz.mjs";

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const clamp = (v) => Math.max(0, Math.min(100, v));
/** 至少有这么多位艺术家，才能看出一家馆的整体偏好 */
export const ENOUGH = 8;

/**
 * 和推荐城市同一个思路：一半看馆里最像你的三位艺术家，一半看馆藏整体。
 * 馆藏整体按所有馆的平均和离散程度校准，否则什么都收的大馆会永远排在前面。
 */
export function matchMuseums(user, venues, held, artists, ids) {
  const byId = new Map(artists.map((a) => [a.id, a]));
  const rows = venues.map((venue) => ({ venue, own: Object.entries(held[venue.name] ?? {}).map(([id, count]) => ({ artist: byId.get(id), count })).filter((x) => x.artist?.vector) })).filter((r) => r.own.length >= ENOUGH);
  const raw = rows.map(({ own }) => ids.map((id) => mean(own.map((x) => x.artist.vector[id]))));
  const scale = ids.map((_, i) => { const column = raw.map((r) => r[i]), m = mean(column); return [m, Math.sqrt(mean(column.map((v) => (v - m) ** 2))) || 1]; });
  return rows.map(({ venue, own }, k) => {
    const whole = Object.fromEntries(ids.map((id, i) => [id, clamp(50 + ((raw[k][i] - scale[i][0]) / scale[i][1]) * 20)]));
    const near = own.map((x) => ({ ...x, exact: similarity(user, x.artist.vector, ids) })).sort((a, b) => b.exact - a.exact).slice(0, 5);
    const exact = (mean(near.slice(0, 3).map((x) => x.exact)) + similarity(user, whole, ids)) / 2;
    return { venue, exact, similarity: Math.round(exact), artists: near.map(({ artist, count }) => ({ id: artist.id, name: artist.name, count })) };
  }).sort((a, b) => b.exact - a.exact);
}

/** 去掉重音和标点，两头留空格，方便整词比较 */
export const words = (s) => ` ${(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^the /, "").replace(/[^a-z0-9+\u3400-\u9fff]+/g, " ").trim()} `;
/** 按展览资料里写的馆名找到名单里的馆。两边用词常有出入，所以一方包含另一方就算；同时对上几家时取名字最长的 */
export function venueFinder(venues) {
  const names = venues.flatMap((v) => [v.name, v.nameEn, ...(v.aka ?? [])].map((n) => [words(n), v])).filter(([n]) => n.trim().length > 1).sort((a, b) => b[0].length - a[0].length);
  // “Museum of Modern Art”“National Gallery”这类通用名字，别的城市也有，只认完全相同的
  const generic = /^ (museum of (modern|fine) arts?|national gallery( of art)?|museum of contemporary art|nationalmuseum|tate|m\+) $/;
  return (name) => {
    const q = words(name);
    return (names.find(([n]) => n === q) ?? names.find(([n]) => !generic.test(n) && (/[\u3400-\u9fff]/.test(n) ? q.includes(n.trim()) : q.includes(n))))?.[1] ?? null;
  };
}
