// 计分、抽题、匹配。不依赖任何库，浏览器和 Node 都能用。
import { tx } from "./lang.mjs";

export const ANSWER = { strongly_agree: 100, agree: 75, neutral: 50, disagree: 25, strongly_disagree: 0 };
/** 看图题的五格刻度，从左到右。右图是 toward 那一端，所以越喜欢右边越算“同意” */
export const SIDES = [["strongly_disagree", tx`明显更喜欢左边`], ["disagree", tx`稍微喜欢左边`], ["neutral", tx`差不多`], ["agree", tx`稍微喜欢右边`], ["strongly_agree", tx`明显更喜欢右边`]];
/** 造型（形象、构图、繁简）、氛围（色彩、情绪、题材）、观念（目的、创作、传统、价值） */
export const ASPECTS = ["structure", "atmosphere", "idea"];

const rms = (values) => Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);

/** answers: { 题目id: "agree" } → { 维度id: 0–100 }，没答的维度是 50 */
export function score(dimensions, questions, answers) {
  const result = {};
  for (const { id } of dimensions) {
    const values = questions
      .filter((q) => q.dimension === id && Object.hasOwn(ANSWER, answers[q.id] ?? ""))
      .map((q) => (q.toward === "right" ? ANSWER[answers[q.id]] : 100 - ANSWER[answers[q.id]]));
    result[id] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 50;
  }
  return result;
}

/** 均方根距离：0 = 完全相同，100 = 完全相反 */
export const distance = (a, b, ids) => rms(ids.map((id) => a[id] - b[id]));

/** 方向相似度：只看偏好的方向，不看强烈程度。-1 到 1 */
export function direction(a, b, ids) {
  let dot = 0, aa = 0, bb = 0;
  for (const id of ids) {
    const x = a[id] - 50, y = b[id] - 50;
    dot += x * y; aa += x * x; bb += y * y;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

/** 相似度 0–100：一半看偏好方向，一半看数值差距。只看方向时，强烈程度不同的条目会并列 */
export const similarity = (a, b, ids) => (50 + 50 * direction(a, b, ids) + 100 - distance(a, b, ids)) / 2;

/**
 * 找最相似的条目（流派、艺术家、主张都用它）。
 * ids：参与比较的维度，至少 3 个，太少时区分不开。
 * 在这些维度上几乎全部中立时返回 []，页面显示“均衡”。
 */
export function match(user, items, ids, top = 3) {
  if (rms(ids.map((id) => user[id] - 50)) < 5) return [];
  return items
    .map((item) => ({ item, exact: similarity(user, item.vector, ids) }))
    .sort((a, b) => b.exact - a.exact)
    .slice(0, top)
    .map(({ item, exact }) => ({ id: item.id, name: item.name, similarity: Math.round(exact) }));
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const clamp = (v) => Math.max(0, Math.min(100, v));

/** 偏向程度，用在对比条上 */
export function lean(value) {
  const gap = Math.abs(value - 50);
  return { side: gap < 10 ? "balanced" : value < 50 ? "left" : "right", percent: Math.round(50 + gap), level: gap < 10 ? tx`均衡` : gap < 25 ? tx`偏向` : gap < 40 ? tx`明显` : tx`非常明显` };
}

/** 四象限坐标，两轴都是 0–100。两组维度在图谱里几乎不相关，所以点能铺满四个象限 */
export const COMPASS = {
  x: { ids: ["color", "mood", "detail"], left: tx`克制`, right: tx`热烈` },
  y: { ids: ["tradition", "craft", "form"], left: tx`传统`, right: tx`革新` },
};
export const compass = (vector) => ({ x: mean(COMPASS.x.ids.map((id) => vector[id])), y: mean(COMPASS.y.ids.map((id) => vector[id])) });

/**
 * 推荐居住的城市。每座城市的审美数值来自与它有关的流派：一半看最像你的那个流派，一半看城市整体。
 * 城市整体数值按所有城市的平均和离散程度校准，否则流派多的城市会变得没有特点。
 */
export function matchCities(user, nodes, edges, ids, top = 5) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const based = new Map();
  for (const e of edges) if (e.type === "based") based.set(e.to, [...(based.get(e.to) ?? []), byId.get(e.from)]);
  const cities = nodes.filter((n) => n.type === "city" && !n.caution && based.has(n.id));
  const raw = cities.map((c) => ids.map((id) => mean(based.get(c.id).map((m) => m.vector[id]))));
  const scale = ids.map((_, i) => { const column = raw.map((r) => r[i]), m = mean(column); return [m, Math.sqrt(mean(column.map((v) => (v - m) ** 2)))]; });
  return cities.map((city, k) => {
    const own = Object.fromEntries(ids.map((id, i) => [id, clamp(50 + ((raw[k][i] - scale[i][0]) / scale[i][1]) * 20)]));
    const movements = based.get(city.id).map((m) => ({ id: m.id, name: m.name, exact: similarity(user, m.vector, ids) })).sort((a, b) => b.exact - a.exact);
    return { city, movements, exact: (movements[0].exact + similarity(user, own, ids)) / 2 };
  }).sort((a, b) => b.exact - a.exact).slice(0, top).map(({ city, movements, exact }) => ({ id: city.id, name: city.name, similarity: Math.round(exact), movements: movements.filter((m) => m.exact > movements[0].exact - 8).slice(0, 2).map(({ id, name }) => ({ id, name })) }));
}

/**
 * 每个维度抽 perDimension 题（偶数），两端各半，再打乱顺序。
 * 看图题（有 pictures）限量：图多的维度每 4 题左右 1 道，图少的维度约三次测评出现一次。
 */
export function pick(dimensions, questions, perDimension, random = Math.random) {
  if (perDimension % 2) throw new Error("perDimension 必须是偶数");
  const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  return shuffle(dimensions.flatMap(({ id }) => {
    const own = questions.filter((q) => q.dimension === id), sides = shuffle(["left", "right"]), pictures = own.filter((q) => q.pictures).length;
    const share = pictures >= 8 ? Math.floor(perDimension / 4) : pictures && random() < 0.35 ? 1 : 0;
    return sides.flatMap((side, i) => {
      const pool = shuffle(own.filter((q) => q.toward === side)), seen = pool.filter((q) => q.pictures).slice(0, Math.floor((share + 1 - i) / 2));
      const list = [...seen, ...pool.filter((q) => !q.pictures).slice(0, perDimension / 2 - seen.length)];
      if (list.length < perDimension / 2) throw new Error(`${id} 的 ${side} 题不够`);
      return list;
    });
  }));
}
