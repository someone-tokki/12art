import { ASPECTS, similarity } from "../lib/quiz.mjs";
import { SHAPES } from "../lib/compare.mjs";
import { english, tx } from "../lib/lang.mjs";
import { qr } from "../lib/qr.mjs";

// 分享图片：在浏览器里用画布画好，不上传。3:4 竖图，适合手机保存和发到社交平台
const W = 1200, H = 1600, M = 72;
// 颜色和 quiz/style.css 一致；画布读不到样式表，改一处要改两处
const PAPER = "#f8f7f3", INK = "#22211e", SOFT = "#6a675f", FONT = (english ? 'Baskerville, "Palatino Linotype", Palatino, Georgia, ' : "") + '"Songti SC", "Source Han Serif SC", "Noto Serif CJK SC", STSong, SimSun, serif';
const SITE = "someone-tokki.github.io/12art";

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
  // 最下面：左边网址，右边二维码。hash 是结果或对比的那段（#r=、#vs=），扫码直接打开它；太长放不下就只到首页。返回左边还剩多宽
  const foot = (hash, hint, note) => {
    const own = qr(`https://${SITE}/${hash}`, 15), code = own ?? qr(`https://${SITE}/`), n = Math.max(3, Math.min(5, Math.floor(250 / code.length))), size = n * code.length, x = W - M - size, y = H - M - size, side = x - M - 40;
    c.fillStyle = INK; code.forEach((row, j) => row.forEach((on, i) => { if (on) c.fillRect(x + i * n, y + j * n, n, n); }));
    text(own ? `${SITE}${english ? "  " : "　"}${hint}` : SITE, M, H - M, { size: 28, color: SOFT, max: side, min: 20 });
    if (note) text(note, M, H - M - 44, { size: 20, color: SOFT, max: side });
    return { side, corner: y };
  };
  c.textBaseline = "alphabetic"; c.fillStyle = PAPER; c.fillRect(0, 0, W, H);
  return { canvas, c, text, foot };
}

/** 把名字排进 w × h 的框里，字尽量大。中文按字换行，外文按词，人名里的“·”处换行 */
function fit(c, name, w, h) {
  const han = /\p{Script=Han}/u.test(name), glue = han ? "" : " ", tight = han ? 1.04 : 0.9;
  const units = !han ? name.split(/\s+/) : name.includes("·") ? name.split("·") : [...name];
  c.font = `900 100px ${FONT}`;
  const wide = (list) => c.measureText(list.join(glue)).width;
  let best = { size: 0 };
  const split = (rest, lines) => {
    if (!rest.length) { const width = Math.max(...lines.map(wide)), size = Math.min(430, (w / width) * 100, h / lines.length / tight); if (size > best.size + 0.01 || (size > best.size - 0.01 && lines.length === best.lines.length && width < best.width)) best = { size, width, lines: lines.map((l) => l.join(glue)), step: size * tight }; return; }
    if (lines.length < 3) for (let k = rest.length; k; k--) split(rest.slice(k), [...lines, rest.slice(0, k)]);
  };
  split(units, []);
  return best;
}
/** 网点：在 x, y, w, h 里按 ink(x, y)（0–1，墨的浓淡）铺圆点，angle 是网线的角度 */
function dots(c, [x0, y0, w, h], ink, { color, angle, grid = 9.8 }) {
  const a = (angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), n = Math.ceil(Math.hypot(w, h) / grid / 1.7) + 1;
  c.fillStyle = color; c.beginPath();
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const u = (i + (j & 1) / 2) * grid, v = j * grid * 0.866, x = x0 + w / 2 + u * cos - v * sin, y = y0 + h / 2 + u * sin + v * cos;
    if (x < x0 - grid || y < y0 - grid || x > x0 + w + grid || y > y0 + h + grid) continue;
    const r = Math.sqrt(ink(x, y)) * grid * 0.6;
    if (r > grid * 0.12) { c.moveTo(x + r, y); c.arc(x, y, r, 0, 7); }
  }
  c.fill();
}

/** OKLCH 换成 sRGB 十六进制，超出色域就降饱和度 */
function ink(l, chroma, hue) {
  const a = Math.cos((hue * Math.PI) / 180), b = Math.sin((hue * Math.PI) / 180);
  for (let k = chroma; ; k -= 0.004) {
    const [L, M1, S] = [l + (0.3963377774 * a + 0.2158037573 * b) * k, l - (0.1055613458 * a + 0.0638541728 * b) * k, l - (0.0894841775 * a + 1.291485548 * b) * k].map((v) => v ** 3);
    const rgb = [4.0767416621 * L - 3.3077115913 * M1 + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M1 - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M1 + 1.707614701 * S];
    if (k <= 0 || rgb.every((v) => v >= 0 && v <= 1)) return `#${rgb.map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("")}`;
  }
}
// 八种颜料围成一圈：石绿、青碧、石青、黛紫、胭脂、朱、赭、土黄。每种是 [明度, 鲜艳程度, 色相]
const PIGMENTS = [[0.54, 0.105, 160], [0.48, 0.085, 208], [0.5, 0.115, 250], [0.42, 0.13, 300], [0.46, 0.14, 365], [0.54, 0.155, 394], [0.52, 0.125, 412], [0.625, 0.12, 438]];
/**
 * 十条色带的颜色，从得分算出来，得分相近颜色也相近。冷热和传统定主色落在颜料圈的哪里：
 * 热偏朱赭，冷偏青，革新偏紫和胭脂，传承偏石绿和土黄。色彩定鲜艳程度，繁简定用两种、三种还是四种颜色
 */
export function palette(user) {
  const s = (id) => user[id] / 100, heat = s("mood") * 0.5 + s("color") * 0.35 + s("detail") * 0.15 - 0.5, fresh = (s("tradition") - 0.5) * 0.8, vivid = 0.4 + 0.7 * s("color");
  const main = 5.4 - (Math.atan2(fresh, heat) / Math.PI) * 4, detail = user.detail;
  const pick = (at) => {
    const n = ((at % 8) + 8) % 8, i = Math.floor(n), f = n - i, k = f * f * (3 - 2 * f), a = PIGMENTS[i], b = PIGMENTS[(i + 1) % 8], hue = b[2] < a[2] ? b[2] + 360 : b[2];
    return ink(a[0] + (b[0] - a[0]) * k, (a[1] + (b[1] - a[1]) * k) * vivid, a[2] + (hue - a[2]) * k);
  };
  if (detail < 30) { const [a, b] = [pick(main), pick(main + 0.9)]; return [a, a, a, a, a, a, b, b, b, b]; }
  const gap = detail > 85 ? 1.35 : 1.1 + ((detail - 30) / 55) * 1.2, [a, b, c, d] = [pick(main - gap), pick(main), pick(main + gap), pick(main + 2 * gap)];
  return detail > 85 ? [a, a, a, b, b, b, c, c, d, d] : [a, a, a, b, b, b, c, c, c, c];
}

/**
 * 个人图：上面是十条色带，下面是结果。
 * data: { mine, best, similarity, artist, city, user, dimensions, hash }
 */
export function drawShare(data) {
  const { canvas, c, text, foot } = paper(), tall = 112, colors = palette(data.user);
  // 每条轴一条，墨聚在得分的位置，倾向越强越集中
  ASPECTS.flatMap((a) => data.dimensions.filter((d) => d.aspect === a)).forEach((d, i) => {
    const value = data.user[d.id], y = i * tall, at = (value / 100) * W, spread = (0.34 - 0.004 * Math.abs(value - 50)) * W;
    c.save(); c.beginPath(); c.rect(0, y, W, tall - 4); c.clip();
    dots(c, [0, y, W, tall], (x) => 0.05 + 0.95 * Math.exp(-0.8 * ((x - at) / spread) ** 2), { color: colors[i], angle: { structure: 15, atmosphere: 75, idea: 45 }[d.aspect] });
    c.restore();
  });
  const { artist, city } = data, { side, corner } = foot(data.hash, tx`扫码看完整结果`);
  text(data.mine ? tx`我的审美最接近` : tx`这份审美最接近`, M, 1186, { size: 28, color: SOFT });
  text(tx`相似度 ${data.similarity}%`, W - M, 1186, { size: 28, color: SOFT, align: "right" });
  text(data.best.name, M - 4, 1290, { size: 96, bold: true, max: W - 2 * M, min: 40 });
  text(data.best.fit, M, 1356, { size: 34, max: corner < 1370 ? side : W - 2 * M, min: 24 });
  if (artist || city) text(artist && city ? tx`最像${artist}，适合住在${city}。` : artist ? tx`最像${artist}。` : tx`适合住在${city}。`, M, 1410, { size: 28, color: SOFT, max: side, min: 20 });
  return canvas;
}

/** 一块印版：把排好的字画成遮罩，blur 是模糊程度。用阴影来模糊，因为 Safari 的画布没有 filter */
function plate({ size, lines, step }, x, y, blur, area) {
  const c = Object.assign(document.createElement("canvas"), { width: W, height: area }).getContext("2d", { willReadFrequently: true });
  c.font = `900 ${size}px ${FONT}`; c.shadowColor = "#000"; c.shadowBlur = blur * 2; c.shadowOffsetX = 4000;
  lines.forEach((line, i) => c.fillText(line, x - 4000, y + size * 0.86 + i * step));
  const { data } = c.getImageData(0, 0, W, area);
  return (px, py) => (px < 0 || py < 0 || px >= W || py >= area ? 0 : data[((py | 0) * W + (px | 0)) * 4 + 3] / 255);
}

/**
 * 对比图，2–4 人：各自最像的流派（艺术家用本人名字）用自己的颜色叠印在一起，和第一个人越不像，印得越虚。
 * data: { people: [{ name, vector, color, nearest, title }], similarity, word, note, dimensions, hash, source }
 */
export function drawCompare(data) {
  const { canvas, c, text, foot } = paper(), { people } = data, ids = data.dimensions.map((d) => d.id), n = people.length;
  // 从上到下排开，相邻两块至少压住四分之一；排不满就整体居中
  const area = 980, room = area - 110, [tall, shift] = { 2: [760, 190], 3: [440, 110], 4: [330, 70] }[n];
  const blocks = people.map((p) => { const b = fit(c, p.title, W - 2 * M - shift * (n - 1), tall); return { ...b, high: b.step * b.lines.length }; });
  const last = room - blocks[n - 1].high, tops = [0];
  blocks.slice(1).forEach((b, i) => tops.push(Math.min((last * (i + 1)) / (n - 1), tops[i] + blocks[i].high - 0.25 * Math.min(blocks[i].step, b.step))));
  const top = 56 + Math.max(0, (last - tops[n - 1]) / 2);
  c.globalCompositeOperation = "multiply";
  people.forEach((p, i) => {
    const far = i ? 100 - similarity(people[0].vector, p.vector, ids) : 0;
    dots(c, [0, 0, W, area], plate(blocks[i], M + shift * i, top + tops[i], 0.8 + Math.min(5.2, far * 0.1), area), { color: p.color, angle: [15, 75, 45, 0][i], grid: 6.4 });
  });
  c.globalCompositeOperation = "source-over";

  // 二维码偏大时，数字和名字往上让一点
  const { side, corner } = foot(data.hash, tx`扫码看完整对比`, data.source), up = corner < 1300 ? 22 : 0;
  c.font = `600 200px Baskerville, ${FONT}`; c.fillStyle = INK; c.textAlign = "left";
  const value = `${data.similarity}%`, used = c.measureText(value).width; c.fillText(value, M - 6, 1140 - up);
  text(data.word, M + used + 32, 1140 - up, { size: 46, bold: true, max: W - 2 * M - used - 32, min: 24 });
  const col = (W - 2 * M) / n;
  people.forEach((p, i) => {
    const x = M + i * col; c.save(); c.translate(x + 12, 1215 - up); c.scale(1.2, 1.2); c.fillStyle = p.color; c.fill(new Path2D(SHAPES[i])); c.restore();
    text(p.name, x + 38, 1226 - up, { size: 34, bold: true, max: col - 58, min: 20 }); text(p.nearest, x, 1270 - up, { size: 25, color: SOFT, max: col - 20, min: 19 });
  });
  text(data.note, M, 1346, { size: 30, max: corner < 1360 ? side : W - 2 * M, min: 22 });
  return canvas;
}
