import { ASPECTS, COMPASS, compass, lean } from "../lib/quiz.mjs";
import { SHAPES, part, stack } from "../lib/compare.mjs";
import { english, tx } from "../lib/lang.mjs";

// 分享图片：在浏览器里用画布画好，不上传。3:4 竖图，适合手机保存和发到社交平台
const W = 1080, H = 1440, M = 72;
// 颜色和 quiz/style.css 一致；画布读不到样式表，改一处要改两处
const PAPER = "#f8f7f3", INK = "#22211e", SOFT = "#6a675f", LINE = "#dedacf", EDGE = "#a39d8f", SEAL = "#a8322a", FONT = (english ? 'Baskerville, "Palatino Linotype", Palatino, Georgia, ' : "") + '"Songti SC", "Source Han Serif SC", "Noto Serif CJK SC", STSong, SimSun, serif';
const COLOR = { structure: "#2874ab", atmosphere: "#a85420", idea: "#5b3d88" };
const LOGO = "M2 10l9-7v39M20 12.5a10 10 0 0 1 20 0c0 9-19.5 17.5-20 28h22M73.5 18v24M83 18v24M83 28c1-6 5.5-9.5 12-9.5M104 6v28.5c0 4 2.5 6 6.5 6h4M98 19.5h16";
const TINT = { "01": COLOR.idea, "11": COLOR.atmosphere, "00": COLOR.structure, "10": "#4f9d70" };

/** 一张空白的纸，和几样常用的画法 */
function paper() {
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = canvas.getContext("2d");
  const font = (size, bold) => { c.font = `${bold ? 600 : 400} ${size}px ${FONT}`; };
  const text = (value, x, y, { size = 28, bold = false, color = INK, align = "left", max = Infinity, min = 18 } = {}) => {
    font(size, bold);
    while (c.measureText(value).width > max && size > min) font((size -= 1), bold);
    if (c.measureText(value).width > max) { value = [...value]; while (value.length > 1 && c.measureText(`${value.join("")}…`).width > max) value.pop(); value = `${value.join("")}…`; }
    c.fillStyle = color; c.textAlign = align; c.fillText(value, x, y);
    return c.measureText(value).width;
  };
  const rule = (y) => { c.fillStyle = LINE; c.fillRect(M, y, W - 2 * M, 2); };
  // 描一圈底色，压在线和点上也看得清
  const halo = (value, x, y, align, size = 20, bold = false, color = INK) => { font(size, bold); c.textAlign = align; c.lineWidth = 6; c.lineJoin = "round"; c.strokeStyle = PAPER; c.strokeText(value, x, y); c.fillStyle = color; c.fillText(value, x, y); };
  const wide = (value, size, bold) => { font(size, bold); return c.measureText(value).width; };
  // 右下角的字标，路径和页面左上角的一样。right、base 是右边缘和字的底线
  const logo = (right, base) => {
    const s = 30 / 44; c.save(); c.translate(right - 114.5 * s, base - 42 * s); c.scale(s, s); c.lineWidth = 3; c.lineJoin = "miter"; c.lineCap = "butt";
    c.strokeStyle = INK; c.stroke(new Path2D(LOGO)); c.beginPath(); c.arc(62, 30, 11, 0, 7); c.strokeStyle = SEAL; c.stroke(); c.restore();
  };
  c.textBaseline = "alphabetic"; c.fillStyle = PAPER; c.fillRect(0, 0, W, H);
  return { canvas, c, text, rule, halo, wide, logo };
}
// 10 条轴排成两列。先按方面排，颜色才会连在一起
const GAP = 64, WIDTH = (W - 2 * M - GAP) / 2;
const grid = (dimensions, draw) => { const list = ASPECTS.flatMap((a) => dimensions.filter((d) => d.aspect === a)), half = Math.ceil(list.length / 2); list.forEach((d, i) => draw(d, M + Math.floor(i / half) * (WIDTH + GAP), 486 + (i % half) * 99)); };
// 四象限的底图：左上角 X, Y，边长 S
const S = 350, X = M, Y = 1000, px = (v) => X + (v / 100) * S, py = (v) => Y + S - (v / 100) * S;
function quadrants({ c, text, halo }, data) {
  for (const [key, color] of Object.entries(TINT)) {
    const [a, b] = key.split("").map(Number);
    c.globalAlpha = 0.09; c.fillStyle = color; c.fillRect(X + (a * S) / 2, Y + ((1 - b) * S) / 2, S / 2, S / 2); c.globalAlpha = 1;
    text(data.quadrants[key], a ? X + S - 10 : X + 10, b ? Y + 28 : Y + S - 12, { size: 18, color: SOFT, align: a ? "right" : "left" });
  }
  c.fillStyle = INK; c.fillRect(X, Y + S / 2 - .75, S, 1.5); c.fillRect(X + S / 2 - .75, Y, 1.5, S);
  c.globalAlpha = 0.25; for (const m of data.movements) { const p = compass(m.vector); c.beginPath(); c.arc(px(p.x), py(p.y), 3, 0, 7); c.fill(); } c.globalAlpha = 1;
  text(COMPASS.y.right, X + S / 2, Y - 10, { size: 22, align: "center" }); text(COMPASS.y.left, X + S / 2, Y + S + 28, { size: 22, align: "center" });
  halo(COMPASS.x.left, X + 8, Y + S / 2 - 9, "left"); halo(COMPASS.x.right, X + S - 8, Y + S / 2 - 9, "right");
}

/**
 * data: { mine, best, similarity, facts: [[标题, 名字]], user, dimensions, movements, closest: [{ name, similarity }], quadrants, aspects }
 */
export function drawShare(data) {
  const page = paper(), { canvas, c, text, rule, halo, logo } = page;

  // 标题
  text(data.mine ? tx`我的审美最接近` : tx`这份审美最接近`, M, 112, { size: 32, color: SOFT });
  text(data.best.name, M - 4, 236, { size: 108, bold: true, max: W - 2 * M, min: 56 });
  text(data.best.fit, M, 300, { size: 32, max: W - 2 * M, min: 24 });
  rule(338);
  const col = (W - 2 * M) / data.facts.length;
  data.facts.forEach(([title, name], i) => { text(title, M + i * col, 382, { size: 24, color: SOFT }); text(name, M + i * col, 424, { size: 34, bold: true, max: col - 24, min: 22 }); });

  grid(data.dimensions, (d, x, y) => {
    const width = WIDTH, value = data.user[d.id], { side, percent } = lean(value), even = side === "balanced", color = even ? "#746f64" : COLOR[d.aspect];
    text(d.name, x, y, { size: 26, bold: true });
    text(even ? tx`均衡` : `${percent}% ${d[side]}`, x + width, y, { size: 24, bold: !even, color: even ? SOFT : color, align: "right" });
    c.fillStyle = LINE; c.fillRect(x, y + 19, width, 2);
    const at = x + (value / 100) * width, middle = x + width / 2;
    c.fillStyle = color; c.fillRect(Math.min(at, middle), y + 17, Math.abs(at - middle), 6);
    c.fillStyle = EDGE; c.fillRect(middle - 1, y + 10, 2, 20);
    c.beginPath(); c.arc(at, y + 20, 10, 0, 7); c.fillStyle = PAPER; c.fill(); c.lineWidth = 5; c.strokeStyle = color; c.stroke();
    text(d.left, x, y + 50, { size: 20, color: side === "left" ? INK : SOFT, bold: side === "left" });
    text(d.right, x + width, y + 50, { size: 20, color: side === "right" ? INK : SOFT, bold: side === "right", align: "right" });
  });

  const me = compass(data.user);
  quadrants(page, data);
  c.beginPath(); c.arc(px(me.x), py(me.y), 11, 0, 7); c.fillStyle = SEAL; c.fill(); c.lineWidth = 3; c.strokeStyle = PAPER; c.stroke();
  halo(data.mine ? tx`我` : tx`这里`, Math.max(X + 28, Math.min(X + S - 28, px(me.x))), py(me.y) + (me.y > 88 ? 42 : -22), "center", 24, true, SEAL);

  // 右侧：象限名和最接近的流派
  const R = X + S + 72, room = W - M - R;
  text(tx`所在象限`, R, Y + 16, { size: 24, color: SOFT });
  text(data.quadrants[`${me.x < 50 ? 0 : 1}${me.y < 50 ? 0 : 1}`], R, Y + 70, { size: 48, bold: true, max: room });
  text(tx`最像的流派`, R, Y + 130, { size: 24, color: SOFT });
  data.closest.slice(0, 5).forEach((m, i) => { const y = Y + 172 + i * 44; text(m.name, R, y, { size: 30, bold: i === 0, max: room - 90, min: 22 }); text(`${m.similarity}%`, W - M, y, { size: 28, color: SOFT, align: "right" }); });

  logo(W - M, H - 32);
  return canvas;
}

/**
 * 对比图，2–4 人。
 * data: { people: [{ name, vector, color, nearest }], headline, word, note, dimensions, movements, quadrants, rows: [[标题, [[名字, 数值]]]], source }
 */
export function drawCompare(data) {
  const page = paper(), { canvas, c, text, rule, halo, wide, logo } = page, { people } = data;
  const mark = (i, x, y, scale = 1) => { const p = new Path2D(SHAPES[i]); c.save(); c.translate(x, y); c.scale(scale, scale); c.lineWidth = 5; c.lineJoin = "round"; c.strokeStyle = PAPER; c.stroke(p); c.fillStyle = people[i].color; c.fill(p); c.restore(); };

  // 标题：两个人写相似度，更多人写谁和谁最像
  text(data.label, M, 112, { size: 32, color: SOFT });
  const used = text(data.headline, M - 4, 236, { size: 108, bold: true, max: W - 2 * M - (data.word ? wide(data.word, 40) + 28 : 0), min: 44 });
  if (data.word) text(data.word, M + used + 24, 236, { size: 40 });
  text(data.note, M, 300, { size: 30, max: W - 2 * M, min: 22 });
  rule(338);
  const col = (W - 2 * M) / people.length;
  people.forEach((p, i) => { mark(i, M + i * col + 11, 374, 1.1); text(p.name, M + i * col + 34, 384, { size: 32, bold: true, max: col - 54, min: 20 }); text(p.nearest, M + i * col, 424, { size: 23, color: SOFT, max: col - 20, min: 17 }); });

  grid(data.dimensions, (d, x, y) => {
    const values = people.map((p) => p.vector[d.id]), low = Math.min(...values), high = Math.max(...values), gap = Math.round(high - low), rows = stack(values, 5), most = 2 * Math.max(...rows) + 1;
    const step = most > 1 ? Math.min(19, 36 / (most - 1)) : 0, at = (v) => x + (v / 100) * WIDTH;
    text(d.name, x, y, { size: 26, bold: true });
    text(gap < 6 ? tx`几乎一样` : tx`${people.length > 2 ? tx`最多` : ""}相差 ${gap}`, x + WIDTH, y, { size: 22, color: gap < 25 ? SOFT : INK, bold: gap >= 25, align: "right" });
    c.fillStyle = LINE; c.fillRect(x, y + 23, WIDTH, 2);
    c.fillStyle = EDGE; c.fillRect(at(low), y + 22, at(high) - at(low), 4); c.fillRect(x + WIDTH / 2 - 1, y + 14, 2, 20);
    text(d.left, x, y + 54, { size: 20, color: SOFT }); text(d.right, x + WIDTH, y + 54, { size: 20, color: SOFT, align: "right" });
    values.forEach((v, i) => mark(i, at(v), y + 24 + rows[i] * step));
  });

  quadrants(page, data);
  const spots = part(people.map((p) => { const at = compass(p.vector); return [px(at.x), py(at.y)]; }), 22), taken = spots.map(([x, y]) => [x - 12, y - 12, x + 12, y + 12]);
  spots.forEach(([x, y], i) => mark(i, x, y, 1.1));
  people.forEach((p, i) => {
    const [x, y] = spots[i], name = [...p.name].length > (english ? 12 : 6) ? `${[...p.name].slice(0, english ? 11 : 5).join("")}…` : p.name, w = wide(name, 22, true);
    const place = [[x, y + 36], [x, y - 20], [x + w / 2 + 20, y + 8], [x - w / 2 - 20, y + 8], [x, y + 60], [x, y - 44]].find(([a, b]) => a - w / 2 > X && a + w / 2 < X + S && b - 20 > Y && b + 4 < Y + S && !taken.some((q) => a - w / 2 < q[2] && a + w / 2 > q[0] && b - 18 < q[3] && b + 4 > q[1]));
    if (!place) return; // 上面的图例已经写了名字，挤不下就不写
    taken.push([place[0] - w / 2, place[1] - 18, place[0] + w / 2, place[1] + 4]); halo(name, place[0], place[1], "center", 22, true);
  });

  // 右侧：几组排名
  const R = X + S + 72, room = W - M - R;
  let y = Y + 16;
  for (const [title, list] of data.rows) {
    text(title, R, y, { size: 24, color: SOFT }); y += 42;
    for (const [name, value] of list) { text(name, R, y, { size: 28, bold: true, max: room - 90, min: 20 }); text(`${value}%`, W - M, y, { size: 28, color: SOFT, align: "right" }); y += 40; }
    y += 16;
  }
  if (data.source) text(data.source, M, H - 28, { size: 20, color: SOFT, max: 640 });
  logo(W - M, H - 28);
  return canvas;
}
