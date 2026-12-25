// 没有写明流派的人，按线索估算审美数值：媒介、年代、地区、老师和受谁影响。
// 做法：在图谱里找线索最接近的艺术家，按接近程度加权平均。结果只是粗略估计，一律标 estimated。

// 文字里的线索 → 图谱里的流派。第一项是显示用的名称
const MEDIA = [
  ["录像", /video|film|moving image|录像|影像|电影|導演|导演|新媒体|new media/i, ["m:video-art"]],
  ["动画与漫画", /animat|cartoon|comic|manga|动画|漫画/i, ["m:comics-animation"]],
  ["数字艺术", /digital|computer|generative|数字|数码|电脑/i, ["m:digital-art"]],
  ["摄影", /photo|摄影/i, ["m:contemporary-photography", "m:documentary-photography", "m:straight-photography", "m:surreal-photography", "m:dusseldorf-photography", "m:pictorialism"]],
  ["装置", /install|装置/i, ["m:installation-art"]],
  ["行为", /performance|行为艺术/i, ["m:performance-art"]],
  ["声音", /sound art|声音/i, ["m:sound-art"]],
  ["雕塑", /sculpt|雕塑|雕刻/i, ["m:modern-sculpture", "m:post-minimalism", "m:minimalism", "m:baroque", "m:neoclassicism"]],
  ["建筑", /architect|建筑/i, ["m:modern-architecture"]],
  ["时装", /fashion|costume|时装|时尚/i, ["m:fashion-design"]],
  ["设计", /poster|graphic|product design|furniture|lighting|designer|设计/i, ["m:modern-design"]],
  ["插画", /illustrat|插画|插图/i, ["m:golden-age-illustration", "m:comics-animation"]],
  ["水墨", /\bink\b|calligraph|水墨|书法|国画/i, ["m:nanga", "m:modern-chinese-art", "m:nihonga", "m:fifth-moon", "m:shanghai-school", "m:lingnan-school"]],
  ["版画", /printmak|\bprint\b|etcher|版画/i, ["m:sosaku-hanga", "m:shin-hanga", "m:chinese-woodcut", "m:ukiyo-e"]],
  ["街头艺术", /street art|graffiti|涂鸦|街头/i, ["m:street-art"]],
  ["观念艺术", /conceptual|观念/i, ["m:conceptual-art"]],
  ["绘画", /paint|画家|绘画|油画/i, null],
];
const NOT_PAINTING = new Set(["m:video-art", "m:modern-architecture", "m:fashion-design", "m:modern-design", "m:sound-art", ...MEDIA[3][2]]);
export const AREA_NAME = { europe: "欧洲", americas: "美洲", "east-asia": "东亚", other: "亚洲其他地区、非洲与大洋洲" };

/** clues：{ text 媒介和职业的文字, area 地区, near 老师和受影响对象的编号 }。返回 { vector, movements, basis }，线索太少时返回 null */
export function estimate(node, clues, nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n])), of = new Map();
  for (const e of edges) if (e.type === "member") of.set(e.from, [...(of.get(e.from) ?? []), byId.get(e.to)]);
  const text = clues.text ?? "", media = MEDIA.filter(([, test]) => test.test(text)), wanted = media.filter(([, , ids]) => ids), painting = media.some(([, , ids]) => !ids);
  const near = new Set(clues.near ?? []), born = node.born ?? (node.died ? node.died - 65 : null);
  const teachers = [...near].map((id) => byId.get(id)).filter((n) => n?.vector);
  if (!media.length && !teachers.length && !(born && clues.area)) return null;

  const pool = [];
  for (const a of nodes) {
    if (a.type !== "artist" || !a.vector || a.estimated || a.id === node.id) continue;
    const own = (of.get(a.id) ?? []).filter(Boolean); let w = 1;
    if (near.has(a.id)) { pool.push([a, 6, own]); continue; }
    if (wanted.length) { const hits = wanted.filter(([, , ids]) => own.some((m) => ids.includes(m.id))).length; w *= hits ? hits : painting ? 0.3 : 0.02; }
    if (painting && own.some((m) => NOT_PAINTING.has(m.id)) && !wanted.length) w *= 0.05;
    if (born && a.born) w *= Math.exp(-(((born - a.born) / 18) ** 2) / 2) + 0.002; else if (born) w *= 0.05;
    if (clues.area) w *= own.some((m) => m.area === clues.area) ? 3 : own.some((m) => m.area === "global") ? 1.2 : 0.5;
    pool.push([a, w, own]);
  }
  pool.sort((a, b) => b[1] - a[1]);
  const top = pool.slice(0, 15), sum = top.reduce((s, [, w]) => s + w, 0);
  if (!sum) return null;
  const vector = Object.fromEntries(Object.keys(top[0][0].vector).map((k) => [k, Math.round(top.reduce((s, [a, w]) => s + a.vector[k] * w, 0) / sum)]));

  // 相近的流派：媒介直接对应的优先，否则取这些艺术家里最集中的
  const votes = new Map();
  for (const [, w, own] of top) for (const m of own) votes.set(m, (votes.get(m) ?? 0) + w);
  const direct = new Set(wanted.flatMap(([, , ids]) => ids)), ranked = [...votes].filter(([m]) => !direct.size || direct.has(m.id)).sort((a, b) => b[1] - a[1]);
  // 流派的地区和年代都要说得通：不知道出生年就不猜；开始得太晚或早已过去的不算；别的地区的不算
  const possible = (m) => born && m.start <= born + 60 && m.start >= born - 60 && (m.area === "global" || !clues.area || m.area === clues.area);
  const movements = ranked.filter(([m, w]) => w >= sum * 0.25 && possible(m)).slice(0, 2).map(([m]) => m.id);
  const basis = [media.length && media.slice(0, 3).map(([name]) => name).join("、"), clues.area && AREA_NAME[clues.area], born && `${Math.floor(born / 10) * 10} 年代前后出生`, teachers.length && `与${teachers.slice(0, 2).map((t) => t.name).join("、")}的关系`].filter(Boolean);
  return { vector, movements, basis };
}
