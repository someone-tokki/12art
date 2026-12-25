import { ASPECTS, COMPASS, compass, lean, match, matchCities, pick, score, similarity } from "../lib/quiz.mjs";
import { describe } from "../lib/describe.mjs";
import { findEntries, saveExtra, toNode, withExtra } from "../lib/cloud.mjs";
import { elsewhere, nearest, plain, spellings } from "../lib/search.mjs";
import { picture } from "../lib/picture.mjs";
import { MOST, NAME, SHAPES, decodePeople, divides, encodePeople, keyOf, pairs, part, readLink, shared, spreads, stack, tidy, verdict } from "../lib/compare.mjs";
import { drawCompare, drawShare } from "./share.js";
import { makeVisits } from "./visit.js";
import { makeHome } from "./home.js";
import { english, localize, localizeNode, localizeQuiz, other, tr, tx } from "../lib/lang.mjs";

const app = document.getElementById("app");
const load = (name) => fetch(`data/${name}.json`).then((r) => { if (!r.ok) throw new Error(name); return r.json(); });
const el = (tag, props = {}, ...children) => {
  const { data, ...rest } = props, node = Object.assign(document.createElement(tag), rest);
  if (data) Object.assign(node.dataset, data);
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
};
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
  drop(key) { try { localStorage.removeItem(key); } catch {} },
};
const PROGRESS = "art-quiz-progress", LAST = "art-quiz-last", NAMED = "art-quiz-name", FRIENDS = "art-quiz-people", RIVAL = "art-quiz-rival";

let dimensions, questions, nodes, edges, venues = [], holdings = { held: {}, han: "" }, asia = { day: "", places: [], items: [] };
try {
  let graph;
  // 后三份只用来推荐美术馆和认展览，读不到也不影响报告
  [dimensions, questions, graph, venues, holdings, asia] = await Promise.all([...["dimensions", "questions", "graph"].map(load), load("venues").catch(() => venues), load("holdings").catch(() => holdings), load("shows").catch(() => asia)]);
  ({ nodes, edges } = await localize(withExtra(graph))); await localizeQuiz(dimensions, questions);
} catch {
  app.replaceChildren(el("p", { className: "wait" }, tx`数据没有加载成功，请刷新页面再试。`));
  throw new Error("数据加载失败");
}
const ids = dimensions.map((d) => d.id);
const byId = new Map(nodes.map((n) => [n.id, n]));
const byQuestion = new Map(questions.map((q) => [q.id, q]));
const of = (type) => nodes.filter((n) => n.type === type);
const movements = of("movement").filter((m) => m.vector), artists = of("artist").filter((a) => a.vector), known = artists.filter((a) => a.known), ideas = of("idea").filter((i) => i.vector);
const idsOf = (aspect) => dimensions.filter((d) => d.aspect === aspect).map((d) => d.id);
const ASPECT = { structure: tx`造型`, atmosphere: tx`氛围`, idea: tx`观念` };
const CHOICES = [["strongly_agree", tx`非常同意`], ["agree", tx`同意`], ["neutral", tx`中立，或看情况`], ["disagree", tx`不同意`], ["strongly_disagree", tx`非常不同意`]];
// 看图题从左到右排。右图是 toward 那一端，所以越喜欢右边越算“同意”
const SIDES = [["strongly_disagree", tx`明显更喜欢左边`], ["disagree", tx`稍微喜欢左边`], ["neutral", tx`差不多`], ["agree", tx`稍微喜欢右边`], ["strongly_agree", tx`明显更喜欢右边`]];
const LENGTHS = [[4, tx`约 5 分钟`], [6, tx`约 8 分钟，推荐`], [10, tx`约 13 分钟，最准确`]];
const graphURL = (n) => `graph/#${encodeURIComponent(n.id)}`;
// 报告里的条目：点开底部详情，不离开报告
const entry = (n) => el("button", { className: "entry", ariaHasPopup: "dialog", onclick: () => openSheet(n) }, n.name);
const show = (node, title = tx`艺术审美测评`) => { app.replaceChildren(node); document.title = title; scrollTo({ top: 0, behavior: "instant" }); };

/* ---------- 结果网址：数值放在 # 后面，浏览器不会把它发给服务器 ---------- */
const encode = (user) => "#r=" + ids.map((id) => Math.round(user[id])).join("-");
function decode(hash) {
  const values = hash.match(/^#r=([\d-]+)$/)?.[1].split("-").map(Number);
  return values?.length === ids.length && values.every((v) => v >= 0 && v <= 100) ? Object.fromEntries(ids.map((id, i) => [id, values[i]])) : null;
}

/* ---------- 开始 ---------- */
let home = null;
function start() {
  const saved = store.get(PROGRESS), last = store.get(LAST);
  const resumable = saved?.order?.every((id) => byQuestion.has(id)) && Object.keys(saved.answers).length > 0;
  home ??= makeHome({ el, load, nodes, edges, dimensions, axisBar });
  show(el("div", {}, el("div", { className: "start" },
    el("h1", {}, tx`你的审美最像谁？`),
    el("p", {}, tx`对一些说法表示同意或不同意，再比较几组画，就能看到你接近哪些流派和艺术家、认同什么主张，以及适合住在哪座城市。不需要懂艺术史。`),
    el("div", { className: "lengths" }, LENGTHS.map(([per, note]) => el("button", { onclick: () => begin(per) }, el("b", {}, tx`${per * dimensions.length} 题`), el("span", {}, note)))),
    el("p", { className: "small" }, tx`做完后会联网查一次近期展览，只发送日期，不会发送你的回答和结果。`),
    el("div", { className: "again" },
      resumable && el("button", { className: "link", onclick: () => ask(saved) }, tx`继续上次的测评（已答 ${Object.keys(saved.answers).length}/${saved.order.length}）`),
      typeof last === "string" && decode(last) && el("button", { className: "link", onclick: () => { location.hash = last; } }, tx`查看上次的结果`),
      el("a", { className: "link", href: "#vs" }, tx`和其他人对比`))), home()));
}
function begin(per) {
  const state = { order: pick(dimensions, questions, per).map((q) => q.id), answers: {}, at: 0 };
  ask(state);
}

/* ---------- 答题 ---------- */
let keys = null;
const zoomed = el("dialog", { className: "zoomed", onclick: () => zoomed.close() });
document.body.append(zoomed);
function enlarge(p, side) {
  zoomed.replaceChildren(picture(el("img", { alt: tx`${side}的画，放大` }), p, 1280), el("button", { ariaLabel: tx`关闭大图` }, "×"));
  zoomed.showModal();
}
/** 两张画并排。答完之前不写作者，免得影响选择；有一张取不到就调用 fail */
function pair(question, fail) {
  const side = (p, i) => {
    const name = i ? tx`右边` : tx`左边`, img = picture(el("img", { alt: tx`${name}的画`, width: p.size[0], height: p.size[1] }), p, 500, fail);
    return el("figure", {}, el("button", { ariaLabel: tx`放大${name}的画`, onclick: () => enlarge(p, name) }, img), el("figcaption", {}, name));
  };
  return el("div", { className: "pair" }, question.pictures.map(side));
}
addEventListener("keydown", (e) => {
  if (!keys || zoomed.open || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (e.key >= "1" && e.key <= "5") keys.answer(+e.key - 1);
  else if (e.key === "ArrowLeft") keys.back();
});
function ask(state) {
  const { order, answers } = state, total = order.length, question = byQuestion.get(order[state.at]), choices = question.pictures ? SIDES : CHOICES, part = dimensions.find((d) => d.id === question.dimension);
  let locked = false;
  const answer = (value) => {
    if (locked) return; locked = true;
    answers[question.id] = value;
    for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.value === value);
    store.set(PROGRESS, { ...state, at: Math.min(state.at + 1, total - 1) });
    setTimeout(() => {
      if (state.at + 1 < total) { state.at++; ask(state); } else finish(answers);
    }, 160);
  };
  const back = () => { if (state.at > 0 && !locked) { state.at--; ask(state); } };
  const buttons = choices.map(([value, text], i) => {
    const b = el("button", { onclick: () => answer(value), data: { value } }, text, el("kbd", { ariaHidden: "true" }, i + 1));
    b.setAttribute("aria-pressed", answers[question.id] === value); return b;
  });
  const bar = el("i"); bar.style.width = `${(state.at / total) * 100}%`;
  const title = el("h1", { tabIndex: -1 }, question.text);
  // 图取不到时，换一道同维度、同方向的文字题
  const swap = () => {
    if (locked || byQuestion.get(order[state.at]) !== question) return;
    const spare = questions.filter((q) => !q.pictures && q.dimension === question.dimension && q.toward === question.toward && !order.includes(q.id));
    order[state.at] = spare[Math.floor(Math.random() * spare.length)].id; delete answers[question.id]; ask(state);
  };
  const next = byQuestion.get(order[state.at + 1]);
  for (const p of next?.pictures ?? []) picture(new Image(), p, 500);
  show(el("div", { className: `ask${question.pictures ? " look" : ""}` },
    el("div", { className: "count" }, el("span", {}, tx`第 ${state.at + 1} 题，共 ${total} 题`, el("b", {}, `${ASPECT[part.aspect]} · ${part.name}`)), el("span", {}, `${Math.round((state.at / total) * 100)}%`)),
    el("div", { className: "progress" }, bar), title, question.pictures && [pair(question, swap), el("p", { className: "small" }, tx`凭感觉选就好，点图可以放大。`)], el("div", { className: "answers" }, buttons),
    el("nav", {},
      el("button", { className: "link", onclick: back, disabled: state.at === 0, hidden: state.at === 0 }, tx`上一题`),
      el("button", { className: "link", onclick: () => { keys = null; start(); } }, tx`保存并退出`))), tx`第 ${state.at + 1} 题 · 艺术审美测评`);
  title.focus({ preventScroll: true });
  keys = { answer: (i) => answer(choices[i][0]), back };
}
// 刚做完题：报告打开后自动查一次近期展览。看别人的结果、回看旧结果都不会自动查
let finished = false;
function finish(answers) {
  keys = null; store.drop(PROGRESS);
  const hash = encode(score(dimensions, questions, answers));
  store.set(LAST, hash); finished = true; location.hash = hash;
}

/* ---------- 结果 ---------- */
function axisBar(d, value) {
  const { side, percent, level } = lean(value);
  const fill = el("i"), knob = el("b");
  fill.style.left = `${Math.min(value, 50)}%`; fill.style.width = `${Math.abs(value - 50)}%`; knob.style.left = `${value}%`;
  const label = side === "balanced" ? tx`均衡` : `${percent}% ${d[side]}`;
  return el("div", { className: `axis ${d.aspect} ${side === "balanced" ? "balanced" : ""}` },
    el("div", { className: "head" }, el("h3", {}, d.name), el("span", { className: `value ${side === "balanced" ? "balanced" : ""}`, title: level }, label, side !== "balanced" && el("small", {}, ` · ${level}`))),
    el("div", { className: "track", role: "img", ariaLabel: tx`${d.left}到${d.right}：${label}` }, fill, knob),
    el("div", { className: "ends" }, el("span", { className: side === "left" ? "on" : "" }, d.left), el("span", { className: side === "right" ? "on" : "" }, d.right)),
    el("p", {}, d.says[["left", "balanced", "right"].indexOf(side)]));
}

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, text) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
const QUADRANT = { "00": tx`古典沉静`, "10": tx`华丽叙事`, "01": tx`纯粹观念`, "11": tx`自由表现` };
/** 一个人的标记：颜色加形状 */
const symbol = (i, color) => { const root = svg("svg", { viewBox: "-12 -12 24 24", class: "mark", "aria-hidden": "true" }); root.append(svg("path", { d: SHAPES[i], style: `fill: ${color}` })); return root; };
/** people: [{ vector, name, color, shape }]，报告里只有“你”一个人 */
function plane(people, closest = []) {
  const S = 520, px = (v) => (v / 100) * S, py = (v) => S - (v / 100) * S;
  const root = svg("svg", { viewBox: `-14 -34 ${S + 28} ${S + 68}`, role: "img", "aria-label": tx`四象限图，横轴${COMPASS.x.left}到${COMPASS.x.right}，纵轴${COMPASS.y.left}到${COMPASS.y.right}` });
  for (const [x, y, color, key] of [[0, 0, "idea", "01"], [1, 0, "atmosphere", "11"], [0, 1, "structure", "00"], [1, 1, "green", "10"]]) {
    root.append(svg("rect", { x: (x * S) / 2, y: (y * S) / 2, width: S / 2, height: S / 2, style: `fill: var(--${color})`, opacity: 0.09 }),
      svg("text", { x: x ? S - 12 : 12, y: y ? S - 14 : 24, "text-anchor": x ? "end" : "start", class: "corner" }, QUADRANT[key]));
  }
  root.append(svg("path", { d: `M0 ${S / 2}H${S}M${S / 2} 0V${S}`, style: "stroke: var(--ink)", "stroke-width": 1 }));
  for (const [x, y, a, t] of [[S / 2, -12, "middle", COMPASS.y.right], [S / 2, S + 24, "middle", COMPASS.y.left], [8, S / 2 - 8, "start", COMPASS.x.left], [S - 8, S / 2 - 8, "end", COMPASS.x.right]]) root.append(svg("text", { x, y, "text-anchor": a, class: "halo" }, t));
  for (const m of movements) { const p = compass(m.vector), c = svg("circle", { cx: px(p.x), cy: py(p.y), r: 3.4, class: "dot" }); c.append(svg("title", {}, m.name)); root.append(c); }
  const at = people.map((p) => compass(p.vector)), spots = part(at.map((p) => [px(p.x), py(p.y)]), 19), only = people.length === 1, boxes = spots.map(([x, y]) => only ? [x - 30, y - 30, x + 30, y + 14] : [x - 11, y - 11, x + 11, y + 11]);
  for (const m of closest) {
    const p = compass(m.vector), x = px(p.x), y = py(p.y), w = [...m.name].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 0x2e80 ? 7.5 : 14), 6);
    const spot = [[x, y - 9], [x, y + 19], [x + w / 2 + 6, y + 5], [x - w / 2 - 6, y + 5]].find(([a, b]) => a - w / 2 > 0 && a + w / 2 < S && !boxes.some((q) => a - w / 2 < q[2] && a + w / 2 > q[0] && b - 14 < q[3] && b + 4 > q[1]));
    root.append(svg("circle", { cx: x, cy: y, r: 4.5, style: "fill: var(--ink)" }));
    if (spot) { boxes.push([spot[0] - w / 2, spot[1] - 14, spot[0] + w / 2, spot[1] + 4]); root.append(svg("text", { x: spot[0], y: spot[1], "text-anchor": "middle", class: "halo" }, m.name)); }
  }
  people.forEach((p, i) => {
    const [x, y] = spots[i], shape = svg("path", { d: SHAPES[p.shape ?? 0], transform: `translate(${x} ${y})`, style: `fill: ${p.color}; stroke: var(--bg)`, "stroke-width": 2 });
    shape.append(svg("title", {}, p.name)); root.append(shape);
    if (only) return root.append(svg("text", { x, y: y - 18, "text-anchor": "middle", class: "halo you" }, p.name));
    const w = [...p.name].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? 9 : 16), 6);
    const spot = [[x, y - 16], [x, y + 28], [x + w / 2 + 14, y + 6], [x - w / 2 - 14, y + 6], [x, y - 36], [x, y + 48]].find(([a, b]) => a - w / 2 > 0 && a + w / 2 < S && b > 16 && b < S && !boxes.some((q) => a - w / 2 < q[2] && a + w / 2 > q[0] && b - 15 < q[3] && b + 4 > q[1]));
    if (!spot) return; // 图例里有名字，挤不下就不写
    boxes.push([spot[0] - w / 2, spot[1] - 15, spot[0] + w / 2, spot[1] + 4]); root.append(svg("text", { x: spot[0], y: spot[1], "text-anchor": "middle", class: "halo who" }, p.name));
  });
  return [root, at[0]];
}

const link = (from, to, type) => edges.find((e) => e.from === from && e.to === to && e.type === type);
const targets = (id, type) => edges.filter((e) => e.from === id && e.type === type).map((e) => byId.get(e.to));
const years = (a) => (a.born && a.died ? `${a.datesApprox ? tx`约 ` : ""}${a.born < 0 ? tx`公元前 ${-a.born}` : a.born}–${a.died < 0 ? tx`公元前 ${-a.died}` : a.died}` : a.born ? tx`生于 ${a.born} 年` : "");
const rank = (list, describe) => el("ol", { className: "rank" }, list.map((r) => { const n = byId.get(r.id); return el("li", {}, entry(n), el("span", {}, `${r.similarity}%`), el("p", {}, describe(n, r))); }));

function similarSection(user) {
  const body = el("div", { className: "two" }), tabs = el("div", { className: "tabs", role: "tablist" });
  const all = el("input", { type: "checkbox", onchange: () => render() });
  let tab = "overall";
  const render = () => {
    const use = tab === "overall" ? ids : idsOf(tab);
    for (const b of tabs.children) b.setAttribute("aria-selected", b.dataset.tab === tab);
    const m = match(user, movements, use, 5), a = match(user, all.checked ? artists : known, use, 5);
    body.replaceChildren(...(m.length ? [
      el("div", {}, el("h3", {}, tx`流派`), rank(m, (n) => tx`${n.period}，${n.features}`)),
      el("div", {}, el("h3", {}, tx`艺术家`), rank(a, (n) => [years(n), n.note ?? targets(n.id, "member")[0]?.name].filter(Boolean).join(tx`，`)))]
      : [el("p", { className: "small" }, tx`你在这方面很均衡，没有明显接近的对象。`)]));
  };
  tabs.append(...[["overall", tx`总体`], ...ASPECTS.map((a) => [a, ASPECT[a]])].map(([key, text]) => { const b = el("button", { onclick: () => { tab = key; render(); }, data: { tab: key } }, text); b.setAttribute("role", "tab"); return b; }));
  render();
  return el("section", {}, el("h2", {}, tx`和你最相似`), tabs, body, el("label", { className: "option" }, all, tx`在全部 ${artists.length} 位艺术家里找（默认只看最知名的 ${known.length} 位，结果更稳定）`));
}

const copyLink = (label) => { const b = el("button", { onclick: async () => { try { await navigator.clipboard.writeText(location.href); b.textContent = tx`已复制`; } catch { b.textContent = tx`复制失败，请从地址栏复制`; } setTimeout(() => (b.textContent = label), 2000); } }, label); return b; };
let current = null;
function results(user) {
  const search = finished; finished = false;
  keys = null; current = user;
  const top = match(user, movements, ids, 5);
  if (!top.length) return show(el("div", { className: "start" }, el("h1", {}, tx`你的审美非常均衡`), el("p", {}, tx`你的回答几乎都在中间，没有明显接近的流派。换一组题，或少选“中立”再试一次，会更容易看出偏好。`), el("div", { className: "actions" }, el("button", { className: "main", onclick: restart }, tx`重新测评`))));
  const best = byId.get(top[0].id), people = match(user, known, ids, 3), cities = matchCities(user, nodes, edges, ids, 5), claims = match(user, ideas, idsOf("idea"), 4);
  const far = (list, use) => [...list].sort((a, b) => similarity(user, a.vector, use) - similarity(user, b.vector, use))[0];
  const [chart, me] = plane([{ vector: user, name: tx`你`, color: "var(--seal)" }], top.slice(0, 4).map((t) => byId.get(t.id)));
  const quadrant = QUADRANT[`${me.x < 50 ? 0 : 1}${me.y < 50 ? 0 : 1}`];
  const works = people.flatMap((p) => targets(p.id, "created").slice(0, 2).map((w) => [p, w, targets(w.id, "housed")[0]])).slice(0, 6);
  const mine = store.get(LAST) === location.hash, facts = [[tx`最像的艺术家`, people[0]], [tx`最认同的主张`, claims[0]], [tx`推荐居住地`, cities[0]]].filter(([, x]) => x);
  // 先看了别人的结果再来测的，测完可以直接和那一份对比
  const rival = mine && readLink(store.get(RIVAL) ?? "", ids)[0], waiting = rival && keyOf(rival.vector, ids) !== keyOf(user, ids) ? [rival] : [];

  show(el("div", { className: "result" },
    el("section", { className: "hero" },
      el("p", { className: "sub" }, mine ? tx`你的审美最接近` : tx`这份结果最接近`), el("h1", {}, best.name),
      el("p", { className: "lead" }, best.fit), el("p", { className: "sub" }, tx`${best.region}，${best.period}，相似度 ${top[0].similarity}%`),
      el("dl", { className: "facts" },
        ...facts.map(([k, x]) => el("div", {}, el("dt", {}, k), el("dd", {}, entry(byId.get(x.id)))))),
      el("div", { className: "actions" }, el("a", { className: "main", href: graphURL(best), onclick: rememberReport }, tx`在图谱中查看`), el("button", { onclick: () => openShare({ mine, best, facts, user, closest: top }) }, tx`生成分享图片`), copyLink(tx`复制结果链接`), 
        mine || !own() ? mine && el("button", { onclick: () => openCompare([self(), ...waiting]) }, waiting.length ? tx`和刚才那份结果对比` : tx`和其他人对比`) : el("button", { onclick: () => openCompare([self(), { name: "", vector: user }]) }, tx`和我的结果对比`),
        el("button", { onclick: () => { if (!mine) store.set(RIVAL, location.hash); restart(); } }, mine ? tx`重新测评` : tx`我也来测`))),

    el("section", {}, el("h2", {}, tx`你的 ${dimensions.length} 条审美轴`),
      el("p", { className: "groups" }, ASPECTS.map((a) => { const i = el("i"); i.style.background = `var(--${a})`; return el("span", {}, i, ASPECT[a]); })),
      el("div", { className: "axes" }, dimensions.map((d) => axisBar(d, user[d.id])))),

    el("section", {}, el("h2", {}, tx`你的审美坐标`),
      el("div", { className: "plane" }, chart, el("div", { className: "where" },
        el("div", {}, el("span", { className: "small" }, tx`你所在的象限`), el("strong", {}, quadrant), el("span", { className: "small" }, tx`${lean(me.x).side === "balanced" ? tx`克制与热烈之间均衡` : `${lean(me.x).percent}% ${COMPASS.x[lean(me.x).side]}`}，${lean(me.y).side === "balanced" ? tx`传统与革新之间均衡` : `${lean(me.y).percent}% ${COMPASS.y[lean(me.y).side]}`}`)),
        ...ASPECTS.map((a) => { const m = match(user, movements, idsOf(a), 1)[0]; return el("div", {}, el("span", { className: "small" }, tx`${ASPECT[a]}上最像`), el("strong", {}, m ? entry(byId.get(m.id)) : tx`均衡`)); }),
        el("p", { className: "small" }, tx`横轴由色彩、情绪、繁简合成，纵轴由传统、价值、形象合成。每个小点是一个流派。`)))),

    similarSection(user),

    el("section", {}, el("h2", {}, tx`推荐居住地`), rank(cities, (n, r) => [tx`${n.country}。${n.note}。`, tx`因为这里与`, ...r.movements.flatMap((m, i) => [i ? tx`和` : "", entry(byId.get(m.id))]), tx`有关。`]),
      el("p", { className: "small" }, tx`只按审美匹配，没有考虑签证、物价、语言和气候。有冲突或安全风险较高的城市不会出现。`)),

    ...visits(user, search),

    claims.length > 0 && el("section", {}, el("h2", {}, tx`你会认同的艺术主张`), rank(claims, (n) => tx`${n.claim}（${n.source}${n.checked ? "" : tx`，出处待查证`}）`)),

    works.length > 0 && el("section", {}, el("h2", {}, tx`可以从这些作品看起`), el("ol", { className: "rank" }, works.map(([p, w, place]) => el("li", {}, entry(w), el("span", {}, w.year ?? ""), el("p", {}, entry(p), place ? tx`，${place.name}` : ""))))),

    el("section", {}, el("h2", {}, tx`离你最远`), el("div", { className: "two" }, ...[[tx`流派`, far(movements, ids)], [tx`艺术家`, far(known, ids)]].map(([k, n]) => el("div", {}, el("h3", {}, k), entry(n), el("p", { className: "small" }, n.features ?? n.note ?? ""))))),

    compareSection(),

    el("p", { className: "fine" }, tx`这是帮助你探索艺术的测评，不是科学量表。流派、艺术家和主张的审美数值是编辑判断，不是艺术家本人的表态。同一个人重测时，排名靠前的几项可能互换。你的回答只保存在这个浏览器里；复制的结果链接包含你的 10 项得分，对比链接还包含你填的名字，任何拿到链接的人都能看到。`)), tx`${best.name} · 我的审美`);
}
/* ---------- 底部详情 ---------- */
const TYPE = { movement: tx`流派`, artist: tx`艺术家`, idea: tx`艺术主张`, city: tx`城市`, work: tx`作品`, place: tx`美术馆与收藏地` };
const sheet = el("dialog", { className: "sheet" });
sheet.setAttribute("aria-labelledby", "sheet-title");
document.body.append(sheet);
let trail = [];
// 图谱页靠它显示“返回报告”
function rememberReport() { try { sessionStorage.setItem("art-quiz-report", location.hash); sessionStorage.setItem("art-quiz-scroll", scrollY); } catch {} }

function compared(n) {
  if (!n.vector || !current) return [];
  const gaps = dimensions.filter((d) => d.id in n.vector).map((d) => [Math.abs(current[d.id] - n.vector[d.id]), d]).sort((a, b) => a[0] - b[0]);
  const word = (d, v) => { const l = lean(v); return l.side === "balanced" ? tx`均衡` : `${l.percent}% ${d[l.side]}`; };
  const [gap, d] = gaps.at(-1);
  return [el("dl", {},
    el("dt", {}, tx`和你的相似度`), el("dd", {}, `${Math.round(similarity(current, n.vector, gaps.map((g) => g[1].id)))}%`),
    el("dt", {}, tx`最像的地方`), el("dd", {}, gaps.slice(0, 2).map(([, x]) => x.name).join(tx`、`)),
    gap >= 15 && [el("dt", {}, tx`最不同的地方`), el("dd", {}, tx`${d.name}：你 ${word(d, current[d.id])}，${n.type === "artist" ? tx`对方` : tx`它`} ${word(d, n.vector[d.id])}`)])];
}
function brief(n) {
  const sources = (id, type) => edges.filter((e) => e.to === id && e.type === type).map((e) => byId.get(e.from));
  const famous = (list) => list.sort((a, b) => !!b.known - !!a.known);
  const more = (title, list) => list.length > 0 && [el("h3", {}, title), el("div", { className: "chips" }, [...new Set(list)].slice(0, 5).map((x) => el("button", { onclick: () => fillSheet(x) }, x.name)))];
  if (n.type === "movement") return [n.period + tx`，` + n.region, describe(n), more(tx`代表艺术家`, famous(sources(n.id, "member"))), more(tx`代表城市`, targets(n.id, "based"))];
  if (n.type === "artist") return [[n.who, other(n), years(n), n.also && tx`也是${(n.jobs ?? n.also).join(tx`、`)}`].filter(Boolean).join(tx`，`), describe(n, (type) => targets(n.id, type), (type) => sources(n.id, type)), more(edges.some((e) => e.from === n.id && e.origin === "guess") ? tx`可能相近的流派` : tx`流派`, targets(n.id, "member")), more(tx`代表作品`, targets(n.id, "created"))];
  if (n.type === "idea") return [`${n.source}${n.checked ? "" : tx`，出处待查证`}`, n.claim, more(tx`提出或代表者`, sources(n.id, "proposed")), more(tx`相关流派`, sources(n.id, "supports"))];
  if (n.type === "city") return [n.country, n.note, more(tx`相关流派`, sources(n.id, "based")), more(tx`在这里生活或工作过`, famous(sources(n.id, "lived"))), more(tx`美术馆`, sources(n.id, "located"))];
  if (n.type === "work") return [[other(n) !== n.name && other(n), n.year && tx`${n.year} 年`].filter(Boolean).join(tx`，`), "", more(tx`作者`, sources(n.id, "created")), more(tx`收藏地`, targets(n.id, "housed"))];
  return [other(n) !== n.name ? other(n) : "", "", more(tx`所在城市`, targets(n.id, "located")), more(tx`图谱中的馆藏`, sources(n.id, "housed"))];
}
/** 视图：{ name, label, body, end }。面板里可以一层层点进去，再返回上一层 */
function render() {
  const view = trail.at(-1), title = el("h2", { id: "sheet-title", tabIndex: -1 }, view.name);
  sheet.replaceChildren(
    el("div", { className: "grab", ariaHidden: "true" }),
    el("div", { className: "sheet-top" },
      trail.length > 1 ? el("button", { className: "link", onclick: () => { trail.pop(); render(); } }, tx`返回${trail.at(-2).name}`) : el("span", { className: "small" }, view.label),
      el("button", { className: "close", ariaLabel: tx`关闭`, onclick: closeSheet }, "×")),
    el("div", { className: "sheet-body" }, title, view.body()),
    view.end && el("div", { className: "sheet-end" }, view.end()));
  title.focus({ preventScroll: true });
}
const go = (view) => { trail.push(view); render(); };
// 艺术家有自己的详情页（介绍和代表作品），其余条目去图谱
const detail = (n) => el("a", { href: n.type === "artist" ? `artist/#${encodeURIComponent(n.id)}` : graphURL(n), onclick: rememberReport }, n.type === "artist" ? tx`查看详情和作品` : tx`查看详情`);
const comparable = (n) => ["artist", "movement"].includes(n.type);
const entryView = (n) => ({
  name: n.name, label: TYPE[n.type],
  body: () => { const [sub, text, ...more] = brief(n); return [sub && el("p", { className: "small" }, sub), text && el("p", {}, text.replace(/[。.]?$/, tx`。`)), compared(n), n.estimated && el("p", { className: "small" }, n.basis ? tx`审美数值是粗略估算，线索：${n.basis.map(tr).join(tx`，`)}。` : tx`审美数值按所属流派估算，仅供参考。`), more]; },
  end: () => [comparable(n) && current && el("button", { onclick: () => go(compareView(n)) }, tx`逐轴对比`), detail(n)],
});
const fillSheet = (n) => go(entryView(n));

/* 逐轴对比：线上方是你，线下方是对方，中间的色块是差距 */
function versus(d, mine, theirs, name) {
  const gap = el("i"), me = el("b", { className: "me" }), other = el("b", { className: "other" }), top = el("span", { className: "tag" }, tx`你`), bottom = el("span", { className: "tag" }, name);
  gap.style.left = `${Math.min(mine, theirs)}%`; gap.style.width = `${Math.abs(mine - theirs)}%`;
  me.style.left = `${mine}%`; other.style.left = `${theirs}%`;
  for (const [tag, v] of [[top, mine], [bottom, theirs]]) { tag.style.left = `${v}%`; tag.style.translate = `-${v}% 0`; }
  const same = Math.abs(mine - theirs) < 6, say = (v) => { const l = lean(v); return l.side === "balanced" ? tx`均衡` : `${l.percent}% ${d[l.side]}`; };
  if (same) { top.textContent = tx`双方`; bottom.hidden = true; }
  return el("div", { className: `versus ${d.aspect}` },
    el("div", { className: "head" }, el("h3", {}, d.name), el("span", { className: "small" }, same ? tx`几乎一样` : tx`相差 ${Math.round(Math.abs(mine - theirs))}`)),
    el("div", { className: "lane", role: "img", ariaLabel: tx`${d.name}：你 ${say(mine)}，${name} ${say(theirs)}` }, top, el("div", { className: "track" }, gap, !same && other, me), bottom),
    el("div", { className: "ends" }, el("span", {}, d.left), el("span", {}, d.right)));
}
const compareView = (n) => {
  const { name, vector } = n;
  const sorted = dimensions.map((d) => [Math.abs(current[d.id] - vector[d.id]), d.name]).sort((a, b) => a[0] - b[0]);
  return {
    name: tx`你和${name}`, label: tx`逐轴对比`,
    body: () => [
      el("dl", {}, el("dt", {}, tx`相似度`), el("dd", {}, `${Math.round(similarity(current, vector, ids))}%`),
        ...ASPECTS.flatMap((a) => [el("dt", {}, tx`${ASPECT[a]}上`), el("dd", {}, `${Math.round(similarity(current, vector, idsOf(a)))}%`)]),
        el("dt", {}, tx`最像的地方`), el("dd", {}, sorted.slice(0, 3).map((x) => x[1]).join(tx`、`)),
        el("dt", {}, tx`差别最大`), el("dd", {}, sorted.slice(-2).reverse().map((x) => x[1]).join(tx`、`))),
      el("div", { className: "lanes" }, dimensions.map((d) => versus(d, current[d.id], vector[d.id], name)))],
    end: () => [el("button", { onclick: () => shareCompare(withColors([viewer(), { name, vector, id: n.id }])) }, tx`生成对比图片`), detail(n)],
  };
}
function openView(view, id, push = true) {
  trail = [];
  sheet.classList.remove("closing"); sheet.style.translate = "";
  if (!sheet.open) sheet.showModal();
  go(view);
  // 占一格历史记录，手机的返回键就会先关掉面板，而不是离开报告
  if (push) history.pushState({ sheet: id }, "");
}
const openSheet = (n, push = true) => openView(entryView(n), n.id, push);
const visits = makeVisits({ el, load, entry, detail, openView, go, fillSheet, byId, ids, artists, movements, venues, holdings, asia });

/* ---------- 分享图片 ---------- */
function sharePicture(canvas, title, alt) {
  const page = location.hash, inside = sheet.open;
  canvas.toBlob((blob) => {
    // 等图的时候关掉了面板或去了别处，就不再弹出来
    if (!blob || location.hash !== page || (inside && !sheet.open)) return;
    const name = `${title.replace(/[\\/:*?"<>|]/g, "-")}.png`, file = new File([blob], name, { type: "image/png" }), url = URL.createObjectURL(blob);
    const canShare = matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] });
    const view = {
      name: tx`分享图片`, label: tx`只在你的设备上生成`,
      body: () => [el("p", { className: "small" }, canShare ? tx`点下面的按钮，或长按图片保存。` : tx`点下面的按钮保存。`),
        el("img", { className: "share", src: url, width: 1080, height: 1440, alt })],
      end: () => [canShare && el("button", { onclick: () => navigator.share({ files: [file] }).catch(() => {}) }, tx`分享`), el("a", { href: url, download: name }, tx`保存图片`)],
    };
    // 面板已经开着时叠在上面，可以返回上一层
    if (sheet.open) go(view); else openView(view, "share");
    sheet.addEventListener("close", () => setTimeout(() => URL.revokeObjectURL(url), 1000), { once: true });
  }, "image/png");
}
const openShare = ({ mine, best, facts, user, closest }) => sharePicture(drawShare({ mine, best, user, dimensions, movements, closest, quadrants: QUADRANT, facts: facts.map(([k, x]) => [k, x.name]) }), tx`我的审美-${best.name}`, tx`审美结果：最接近${best.name}`);
/** 图片是发给别人看的，所以没填名字的自己写成“我” */
function shareCompare(people) {
  const named = people.map((p) => ({ ...p, name: called(p, people, tx`我`) })), ranked = pairs(people, ids), two = people.length === 2, top = ranked[0], gaps = spreads(people, dimensions);
  const near = shared(people, movements.filter((m) => !people.some((p) => p.id === m.id)), ids, ranked.length > 3 ? 1 : 3).map((m) => [m.name, m.similarity]);
  const rows = two ? [[tx`分方面的相似度`, ASPECTS.map((a) => [tx`${ASPECT[a]}上`, Math.round(similarity(people[0].vector, people[1].vector, idsOf(a)))])], [tx`都接近的流派`, near]]
    : [[tx`两两相似度`, ranked.map((x) => [tx`${named[x.a].name}、${named[x.b].name}`, x.similarity])], [tx`都接近的流派`, near]];
  const names = (list) => list.map((x) => x.d.name).join(tx`、`);
  const canvas = drawCompare({
    people: named.map((p) => ({ name: p.name, vector: p.vector, color: p.hex, nearest: nearestOf(p, true) })),
    label: two ? tx`审美相似度` : tx`${people.length} 个人的审美对比，最像的是`, headline: two ? `${top.similarity}%` : tx`${named[top.a].name}和${named[top.b].name}`, word: two ? verdict(top.exact) : "",
    note: tx`最像的地方：${names(gaps.slice(0, 3))}。差别最大：${names(gaps.slice(-2).reverse())}。`,
    dimensions, movements, quadrants: QUADRANT, rows, source: people.some((p) => p.id) && tx`艺术家和流派的数值是编辑判断，不是本人表态`,
  });
  const title = joined(named.map((p) => p.name));
  sharePicture(canvas, tx`审美对比-${title}`, two ? tx`${title}的审美相似度 ${top.similarity}%` : tx`${title}的审美对比`);
}

/* ---------- 报告里的对比入口 ---------- */
const targetsToCompare = [...movements, ...artists].map((n) => [n, spellings(n)]);
// 别名和其他译名晚一点再补上
load("aliases").then((aliases) => { for (const row of targetsToCompare) if (aliases[row[0].id]) row[1] = spellings(row[0], aliases[row[0].id]); }).catch(() => {});
/** 按名字找艺术家或流派，选中后调用 pickOne(条目) */
function nameSearch(pickOne) {
  const box = el("input", { type: "search", placeholder: tx`例如：莫奈、极简主义`, autocomplete: "off", role: "combobox" }), list = el("ul", { className: "options", role: "listbox", id: "compare-options", hidden: true });
  box.setAttribute("aria-controls", "compare-options"); box.setAttribute("aria-expanded", "false");
  let hits = [], at = 0;
  const close = () => { list.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); };
  const mark = () => { [...list.children].slice(0, hits.length).forEach((li, i) => li.setAttribute("aria-selected", i === at)); if (hits.length) { box.setAttribute("aria-activedescendant", `compare-${at}`); list.children[at].scrollIntoView({ block: "nearest" }); } };
  const choose = (n) => { box.value = ""; close(); box.blur(); pickOne(n); };
  const cloud = (name) => {
    const give = (text) => row.replaceWith(el("li", { className: "none" }, text), ...elsewhere(name).map(([site, url]) => el("li", { onpointerdown: (x) => { x.preventDefault(); open(url, "_blank", "noopener"); } }, tx`用${site}搜“${name}”`)));
    const row = el("li", { className: "cloud", onpointerdown: async (e) => {
      e.preventDefault(); row.onpointerdown = null; row.textContent = tx`正在扩大搜索…`;
      try {
        // 这里只用来对比，所以只找艺术家和流派；图谱页的扩大搜索什么都能找
        const found = await findEntries(name, ["artist", "movement"]);
        if (!found.length) return void give(tx`查了 ${found.asked} 个来源都没有找到，可以去这些网站接着找：`);
        const rows = found.slice(0, 6).map((p) => { const li = el("li", { onpointerdown: async (x) => {
          x.preventDefault(); li.onpointerdown = null; const made = await toNode(p, nodes, edges);
          if (made.existing) return choose(byId.get(made.node.id));
          saveExtra(made.node, made.edges, made.more); localizeNode(made.node); const old = nodes.findIndex((o) => o.id === made.node.id); if (old >= 0) nodes.splice(old, 1);
          nodes.push(made.node); edges.push(...made.edges); byId.set(made.node.id, made.node);
          if (!made.node.vector) return void (li.textContent = tx`已加入图谱，但${made.node.name}的公开资料太少，暂时不能对比`);
          (made.node.type === "movement" ? movements : artists).push(made.node); targetsToCompare.push([made.node, spellings(made.node)]); choose(made.node);
        } }, el("span", {}, (english && p.en) || p.name, el("small", {}, [p.typeName, p.about].filter(Boolean).join(" · "))), el("small", {}, tx`加入`)); return li; });
        row.replaceWith(...rows);
      } catch (error) { give(error.busy ? tx`查得太频繁，请等一分钟再试，或者去这些网站找：` : tx`暂时连不上，请稍后再试，或者去这些网站找：`); }
    } }, tx`扩大搜索“${name}”`);
    return row;
  };
  const find = () => {
    const q = plain(box.value); if (!q) return close();
    const found = targetsToCompare.map(([n, names]) => [nearest(q, names) - (n.known ? 0.5 : 0), n]).filter(([d]) => d < 8);
    hits = found.sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, n]) => n); at = 0;
    list.replaceChildren(...(hits.length ? hits.map((n, i) => { const li = el("li", { id: `compare-${i}`, role: "option", onpointerdown: (e) => { e.preventDefault(); choose(n); } }, n.name, el("small", {}, TYPE[n.type])); return li; }) : [el("li", { className: "none" }, tx`图谱里没有找到`)]), cloud(box.value.trim()));
    list.hidden = false; box.setAttribute("aria-expanded", "true"); mark();
  };
  box.addEventListener("input", find); box.addEventListener("focus", find); box.addEventListener("blur", close);
  box.addEventListener("keydown", (e) => {
    if (list.hidden || e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) { at = (at + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; mark(); } }
    else if (e.key === "Enter" && hits[at]) { e.preventDefault(); choose(hits[at]); } else if (e.key === "Escape") close();
  });
  return el("label", {}, tx`名字`, el("div", { className: "combo" }, box, list));
}

/* ---------- 和其他人对比 ---------- */
// 对比的人：{ name, vector, id?, me? }。id 是图谱里的艺术家或流派，me 是这个浏览器里测出来的自己
const own = () => { const last = store.get(LAST); return typeof last === "string" ? decode(last) : null; };
const self = () => ({ name: tidy(store.get(NAMED)), vector: own(), me: true });
// 当前这份报告的主人：可能是自己，也可能是别人发来的结果
const viewer = () => (own() && keyOf(own(), ids) === keyOf(current, ids) ? self() : { name: "", vector: current });
const same = (p, q) => (p.id || q.id ? p.id === q.id : keyOf(p.vector, ids) === keyOf(q.vector, ids));
const friends = () => { const list = store.get(FRIENDS); return Array.isArray(list) ? list.flatMap((f) => readLink(typeof f?.link === "string" ? f.link : "", ids).slice(0, 1).map((p) => ({ ...p, name: tidy(f.name) }))) : []; };
const saveFriends = (list) => store.set(FRIENDS, list.slice(0, 30).map((p) => ({ name: p.name, link: encode(p.vector) })));
const remember = (p) => { if (!p.id && !p.me) saveFriends([p, ...friends().filter((f) => !same(f, p))]); };
/** 称呼：填了名字就用名字，自己没填就用 word，别人没填就叫“对方” */
function called(p, people, word = tx`你`) {
  if (p.name) return p.name;
  if (p.me) return word;
  const blank = people.filter((q) => !q.name && !q.me);
  return blank.length > 1 ? tx`对方 ${blank.findIndex((q) => same(p, q)) + 1}` : tx`对方`;
}
// 印章红只给自己；其他人按顺序用石青、石绿、黛紫，图里没有自己时多一个赭石
const HEX = { seal: "#a8322a", structure: "#2874ab", green: "#4f9d70", idea: "#5b3d88", atmosphere: "#a85420" };
function withColors(people) {
  const rest = people.some((p) => p.me) ? ["structure", "green", "idea"] : ["structure", "atmosphere", "green", "idea"];
  return people.map((p, shape) => { const key = p.me ? "seal" : rest.shift(); return { ...p, shape, color: `var(--${key})`, hex: HEX[key] }; });
}
const nearestOf = (p, short) => { if (p.id) return TYPE[byId.get(p.id)?.type] ?? tx`图谱条目`; const m = match(p.vector, movements, ids, 1)[0]; return m ? `${short ? tx`最像` : tx`最接近`}${m.name}` : tx`各方面都很均衡`; };
const openCompare = (people) => { people.forEach(remember); if (people.length > 1) store.drop(RIVAL); rememberReport(); location.hash = encodePeople(people, ids); };
function readCompare(hash) {
  const read = decodePeople(hash, ids); if (!read) return null;
  const last = own();
  const people = read.people.map((p) => {
    // 库里有的条目用库里的名字和数值，不信链接里写的
    const n = p.id && byId.get(p.id); if (n?.vector && comparable(n)) return { name: n.name, vector: n.vector, id: n.id };
    const me = !!last && keyOf(p.vector, ids) === keyOf(last, ids);
    return { name: p.name, vector: p.vector, ...(me ? { me } : {}) };
  }).filter((p, i, list) => list.findIndex((q) => same(p, q)) === i);
  return { people, broken: read.broken };
}
/** 粘贴链接的表单。add(people) 返回出错的说明，没问题返回空 */
function linkForm(add, button) {
  const who = el("input", { type: "text", placeholder: tx`可不填`, maxLength: NAME, autocomplete: "off" }), url = el("input", { type: "text", inputMode: "url", placeholder: tx`粘贴对方复制的结果链接`, autocomplete: "off" }), warn = el("p", { className: "warn", role: "alert" });
  return el("form", { onsubmit: (e) => {
    e.preventDefault();
    const list = readLink(url.value, ids); if (list.length === 1 && who.value.trim()) list[0].name = tidy(who.value);
    warn.textContent = list.length ? add(list) ?? "" : tx`没有认出这个链接，请让对方在报告里点“复制结果链接”后发给你。`;
  } }, el("label", {}, tx`对方的名字`, who), el("label", {}, tx`对方的结果链接`, url), warn, el("button", { className: "main" }, button));
}
/** 以前对比过的人，点一下就选上 */
function friendChips(list, choose, forget) {
  return list.length > 0 && el("ul", { className: "saved" }, list.map((p) => { const name = p.me ? tx`${p.name || tx`我`}（上次的结果）` : p.name || tx`未命名，${nearestOf(p)}`; return el("li", {}, el("button", { onclick: () => choose(p) }, name), !p.me && el("button", { className: "drop", ariaLabel: tx`从名单里删除${name}`, title: tx`从名单里删除`, onclick: (e) => { saveFriends(friends().filter((f) => !same(f, p))); e.currentTarget.closest("li").remove(); forget?.(); } }, "×")); }));
}
function compareSection() {
  const base = viewer();
  const add = (list) => { const others = list.filter((p) => !same(p, base)); if (!others.length) return tx`这就是当前这份结果，换一个人的链接试试。`; openCompare([base, ...others].slice(0, MOST)); };
  const known = friends().filter((p) => !same(p, base));
  return el("section", {}, el("h2", {}, tx`对比`), el("div", { className: "two" },
    el("div", { className: "field" }, el("h3", {}, tx`和艺术家或流派比`), nameSearch((n) => openView(compareView(n), n.id))),
    el("div", { className: "field" }, el("h3", {}, tx`和其他人比`), known.length > 0 && [el("p", { className: "small" }, tx`以前对比过的人`), friendChips(known, (p) => add([p]))], linkForm(add, tx`对比`))));
}

/** 一条轴上放所有人 */
function lane(d, people) {
  const values = people.map((p) => p.vector[d.id]), low = Math.min(...values), high = Math.max(...values), gap = Math.round(high - low), rows = stack(values), range = el("i");
  range.style.left = `${low}%`; range.style.width = `${high - low}%`;
  const say = (v) => { const l = lean(v); return l.side === "balanced" ? tx`均衡` : `${l.percent}% ${d[l.side]}`; };
  const marks = people.map((p, i) => { const m = symbol(p.shape, p.color); m.style.left = `${values[i]}%`; m.style.top = `${rows[i] * 15}px`; m.append(svg("title", {}, tx`${p.label}：${say(values[i])}`)); return m; });
  return el("div", { className: "lane-many" },
    el("div", { className: "head" }, el("h3", {}, d.name), el("span", { className: "small" }, gap < 6 ? tx`几乎一样` : tx`${people.length > 2 ? tx`最多` : ""}相差 ${gap}`)),
    el("div", { className: "track", ariaHidden: "true" }, range, marks),
    el("div", { className: "ends" }, el("span", {}, d.left), el("span", {}, d.right)),
    el("ul", { className: "says" }, people.map((p, i) => el("li", {}, symbol(p.shape, p.color), `${p.label} ${say(values[i])}`))));
}
const joined = (names) => (names.length < 2 ? names.join("") : tx`${names.slice(0, -1).join(tx`、`)}和${names.at(-1)}`);

function comparePage({ people: chosen, broken }, note = "") {
  keys = null; current = chosen.find((p) => p.me)?.vector ?? null;
  const people = withColors(chosen).map((p) => ({ ...p, label: called(p, chosen) })), ready = people.length > 1;
  // 换人只改当前这一格历史，返回键直接回到来的地方
  const change = (list, message) => {
    history.replaceState(null, "", list.length ? encodePeople(list, ids) : "#vs"); const y = scrollY;
    comparePage({ people: list }, message); scrollTo({ top: y, behavior: "instant" });
    document.getElementById("people")?.focus({ preventScroll: true });
  };
  const add = (list) => {
    const fresh = list.map((p) => (!p.id && own() && same(p, self()) ? self() : p)).filter((p) => !chosen.some((q) => same(p, q)));
    if (!fresh.length) return tx`已经在对比里了。`;
    if (chosen.length + fresh.length > MOST) return tx`最多同时对比 ${MOST} 个人，请先移出一个。`;
    fresh.forEach(remember); change([...chosen, ...fresh], tx`已加入${joined(fresh.map((p) => called(p, [...chosen, ...fresh])))}。`);
  };
  const rename = (i, button) => {
    const p = chosen[i], input = el("input", { type: "text", value: p.name, maxLength: NAME, ariaLabel: tx`名字`, autocomplete: "off" }); let done = false;
    const save = (keep) => {
      if (done) return; done = true; const name = tidy(input.value);
      if (!keep || name === p.name) return change(chosen);
      const next = chosen.map((q, k) => (k === i ? { ...q, name } : q));
      if (p.me) store.set(NAMED, name); else if (friends().some((f) => same(f, p))) remember(next[i]);
      change(next);
    };
    input.addEventListener("blur", () => save(true)); input.addEventListener("keydown", (e) => { if (e.isComposing) return; if (e.key === "Enter") save(true); else if (e.key === "Escape") save(false); });
    button.closest("li").querySelector(".name").replaceChildren(input); button.remove(); input.focus(); input.select();
  };
  const roster = el("ul", { className: "roster" }, people.map((p, i) => el("li", {}, symbol(p.shape, p.color),
    el("div", {}, el("span", { className: "name" }, el("strong", {}, p.label), p.me && p.name && el("small", {}, tx`你`)), el("span", { className: "small" }, nearestOf(p))),
    el("span", { className: "tools" }, !p.id && el("button", { className: "link", ariaLabel: tx`给${p.label}改名`, onclick: (e) => rename(i, e.currentTarget) }, tx`改名`), el("button", { className: "link", ariaLabel: tx`移出${p.label}`, onclick: () => change(chosen.filter((_, k) => k !== i), tx`已移出${p.label}。`) }, tx`移出`)))));
  const spare = [...(own() ? [self()] : []), ...friends().filter((p) => !own() || !same(p, self()))].filter((p) => !chosen.some((q) => same(p, q)));
  const adding = el("div", { className: "two adding" },
    el("div", { className: "field" }, el("h3", {}, tx`加一个人`), spare.length > 0 && [el("p", { className: "small" }, tx`从名单里选`), friendChips(spare, (p) => { const bad = add([p]); if (bad) change(chosen, bad); })], linkForm(add, tx`加入对比`)),
    el("div", { className: "field" }, el("h3", {}, tx`加一位艺术家或一个流派`), nameSearch((n) => { const bad = add([{ name: n.name, vector: n.vector, id: n.id }]); if (bad) change(chosen, bad); }),
      !own() && el("p", { className: "small" }, tx`你还没有自己的结果。`, el("a", { href: "./" }, tx`先去测一次`), tx`，再回来对比。`)));
  const picker = (level) => el("section", {}, el(level, { id: "people", tabIndex: -1 }, tx`对比的人`),
    el("p", { className: "small status", role: "status" }, note),
    people.length ? roster : el("p", { className: "small" }, tx`还没有选人。至少选两个。`),
    people.length >= MOST ? el("p", { className: "small" }, tx`已经有 ${MOST} 个人，移出一个才能再加。`) : ready ? el("details", {}, el("summary", {}, tx`再加一个人`), adding) : adding);
  const warn = broken && el("p", { className: "warn", role: "alert" }, tx`这个链接不完整，有人的数据没有读出来。请让对方重新复制一次。`);

  if (!ready) return show(el("div", { className: "result" },
    el("section", { className: "hero" }, el("h1", {}, tx`和其他人对比`), el("p", { className: "lead" }, tx`选 2 到 ${MOST} 个人，看看哪里像、哪里不像。可以是你自己、朋友，也可以是艺术家或流派。`), warn),
    picker("h2")), tx`对比 · 艺术审美测评`);

  const two = people.length === 2, ranked = pairs(people, ids), top = ranked[0], names = joined(people.map((p) => p.label)), gaps = spreads(people, dimensions);
  const [chart] = plane(people.map((p) => ({ ...p, name: p.label })));
  const outside = (list) => list.filter((n) => !people.some((p) => p.id === n.id));
  const near = shared(people, outside(movements), ids), who = shared(people, outside(known), ids);
  const homes = people.map((p) => new Map(matchCities(p.vector, nodes, edges, ids, Infinity).map((c) => [c.id, c])));
  const cities = [...homes[0].values()].map((c) => ({ id: c.id, similarity: Math.min(...homes.map((h) => h.get(c.id).similarity)) })).sort((a, b) => b.similarity - a.similarity).slice(0, 3);
  const split = two && [[0, 1], [1, 0]].map(([a, b]) => [people[a], people[b], divides(people[a], people[b], outside(movements), ids)]).filter(([, , x]) => x.gap >= 10);
  const axis = (list) => list.map((x) => x.d.name).join(tx`、`);
  const facts = two ? ASPECTS.map((a) => [tx`${ASPECT[a]}上`, `${Math.round(similarity(people[0].vector, people[1].vector, idsOf(a)))}%`]) : ranked.map((x) => [tx`${people[x.a].label}和${people[x.b].label}`, `${x.similarity}%`]);
  let report = null; try { report = sessionStorage.getItem("art-quiz-report"); } catch {}

  show(el("div", { className: "result" },
    el("section", { className: "hero" }, warn,
      el("p", { className: "sub" }, two ? tx`${names}的审美相似度` : tx`${people.length} 个人里最像的是`),
      el("h1", {}, two ? `${top.similarity}%` : tx`${people[top.a].label}和${people[top.b].label}`),
      el("p", { className: "lead" }, tx`${two ? "" : tx`这两个人`}${verdict(top.exact)}。${two ? "" : tx`所有人放在一起看，`}最像的地方是${axis(gaps.slice(0, 3))}，差别最大的是${axis(gaps.slice(-2).reverse())}。`),
      el("dl", { className: "facts numbers" }, facts.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))),
      el("div", { className: "actions" }, el("button", { className: "main", onclick: () => shareCompare(people) }, tx`生成对比图片`), copyLink(tx`复制对比链接`),
        decode(report ?? "") ? el("a", { href: report }, tx`返回报告`) : own() ? el("a", { href: store.get(LAST) }, tx`看我的报告`) : el("a", { href: "./" }, tx`我也来测`))),

    picker("h2"),

    el("section", {}, el("h2", {}, tx`逐条对比`), el("p", { className: "groups legend" }, people.map((p) => el("span", {}, symbol(p.shape, p.color), p.label))),
      el("div", { className: "axes" }, ASPECTS.flatMap((a) => dimensions.filter((d) => d.aspect === a)).map((d) => lane(d, people)))),

    el("section", {}, el("h2", {}, tx`审美坐标`), el("div", { className: "plane" }, chart, el("div", { className: "where" },
      people.map((p) => { const at = compass(p.vector); return el("div", { className: "spot" }, symbol(p.shape, p.color), el("div", {}, el("span", { className: "small" }, p.label), el("strong", {}, QUADRANT[`${at.x < 50 ? 0 : 1}${at.y < 50 ? 0 : 1}`]))); }),
      el("p", { className: "small" }, tx`横轴由色彩、情绪、繁简合成，纵轴由传统、价值、形象合成。每个小点是一个流派。`)))),

    el("section", {}, el("h2", {}, tx`都接近的`), el("div", { className: "two" },
      el("div", {}, el("h3", {}, tx`流派`), rank(near, (n) => tx`${n.period}，${n.features}`)), el("div", {}, el("h3", {}, tx`艺术家`), rank(who, (n) => [years(n), n.note].filter(Boolean).join(tx`，`)))),
      el("p", { className: "small" }, tx`百分比取其中最低的一个人，所以排在前面的，每个人都不会太陌生。`)),

    split.length > 0 && el("section", {}, el("h2", {}, tx`最容易争起来的流派`), el("div", { className: "two" }, split.map(([a, b, x]) => el("div", {}, el("h3", {}, tx`${a.label}更接近`), entry(byId.get(x.id)), el("p", { className: "small" }, tx`${a.label} ${x.mine}%，${b.label} ${x.theirs}%。${byId.get(x.id).features}`))))),

    el("section", {}, el("h2", {}, tx`适合一起住的城市`), rank(cities, (n) => tx`${n.country}。${n.note}。`), el("p", { className: "small" }, tx`只按审美匹配，没有考虑签证、物价、语言和气候。`)),

    el("p", { className: "fine" }, tx`这是帮助你探索艺术的测评，不是科学量表。流派和艺术家的审美数值是编辑判断，不是本人表态。对比链接包含每个人的名字和 10 项得分，任何拿到链接的人都能看到；发出去之前，请先问过对方。对比过的人只保存在这个浏览器里。`)), tx`${names} · 审美对比`);
}

function hideSheet() {
  if (!sheet.open || sheet.classList.contains("closing")) return;
  const done = () => { sheet.classList.remove("closing"); sheet.style.translate = ""; sheet.close(); };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  sheet.classList.add("closing"); setTimeout(done, 180);
}
function closeSheet() { history.state?.sheet ? history.back() : hideSheet(); }
sheet.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
addEventListener("popstate", () => { if (!history.state?.sheet) hideSheet(); });
// 按住顶部往下拖也能关闭
let drag = null;
sheet.addEventListener("pointerdown", (e) => { if (e.target.closest(".grab, .sheet-top") && !e.target.closest("button")) { drag = e.clientY; sheet.setPointerCapture(e.pointerId); } });
sheet.addEventListener("pointermove", (e) => { if (drag !== null) sheet.style.translate = `0 ${Math.max(0, e.clientY - drag)}px`; });
for (const type of ["pointerup", "pointercancel"]) sheet.addEventListener(type, (e) => { if (drag === null) return; const far = e.clientY - drag > 90 && type === "pointerup"; drag = null; far ? closeSheet() : (sheet.style.translate = ""); });

function restart() { history.pushState(null, "", location.pathname); start(); }

function route() {
  keys = null; if (sheet.open) sheet.close();
  const user = decode(location.hash), group = user ? null : readCompare(location.hash);
  if (user) results(user); else if (group) comparePage(!group.people.length && !group.broken && own() ? { people: [self()] } : group); else start();
  // 从图谱回来时，回到离开报告时的位置
  try {
    const top = sessionStorage.getItem("art-quiz-scroll");
    if ((user || group) && top && sessionStorage.getItem("art-quiz-report") === location.hash) scrollTo({ top: Number(top), behavior: "instant" });
    // 从报告去对比页时先留着，回来还要用
    if (!group || sessionStorage.getItem("art-quiz-report") === location.hash) sessionStorage.removeItem("art-quiz-scroll");
  } catch {}
  const opened = byId.get(history.state?.sheet); if ((user || group) && opened) openSheet(opened, false);
}
addEventListener("pageshow", (e) => { if (e.persisted) try { sessionStorage.removeItem("art-quiz-scroll"); } catch {} });
addEventListener("hashchange", route);
route();
