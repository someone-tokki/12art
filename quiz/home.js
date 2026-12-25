// 主页里开始按钮下面的几段：缩小的图谱、示例的十条轴、关于这个项目。
import { english, tx } from "../lib/lang.mjs";
const svg = (tag, attrs = {}, ...children) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...children.flat()); return n; };

const COLOR = { europe: "var(--structure)", americas: "var(--atmosphere)", "east-asia": "var(--green)", other: "var(--idea)", global: "var(--soft)" };
/** 图上写出名字的几个流派，只起指路的作用 */
const SIGNS = new Set(["m:impressionism", "m:baroque", "m:surrealism", "m:abstract-expressionism", "m:ukiyo-e", "m:ink-painting", "m:comics-animation", "m:video-art", "m:chinese-contemporary", "m:bengal-school"]);
const SAMPLES = ["a:vincent-van-gogh", "a:ni-zan", "a:katsushika-hokusai", "a:piet-mondrian", "a:frida-kahlo"];
const REPO = "https://github.com/someone-tokki/12art";

export function makeHome({ el, load, nodes, edges, dimensions, axisBar }) {
  const byId = new Map(nodes.map((n) => [n.id, n])), count = (type) => nodes.filter((n) => n.type === type).length;
  let layout = null;

  /** 真实的图谱坐标，只画流派和艺术家 */
  function map({ lanes, ticks, positions }) {
    const shown = lanes.filter((l) => l.id in COLOR), top = shown[0].top, bottom = shown.at(-1).bottom, W = 12600;
    const area = new Map(); for (const e of edges) if (e.type === "member" && (!area.has(e.from) || e.origin === "editor")) area.set(e.from, byId.get(e.to)?.area);
    const dots = [], rings = [], signs = [];
    for (const n of nodes) {
      const at = positions[n.id]; if (!at) continue;
      const [x, y, r] = at;
      if (n.type === "movement") {
        rings.push(svg("circle", { cx: x, cy: y, r, stroke: COLOR[n.area], fill: COLOR[n.area] }));
        if (SIGNS.has(n.id)) signs.push(svg("text", x > 11000 ? { x: x + r, y: y + 62, "text-anchor": "end" } : { x, y: y + 62, "text-anchor": "middle" }, n.name));
      } else if (n.type === "artist" && area.has(n.id)) dots.push(svg("circle", { cx: x, cy: y, r: 21, fill: COLOR[area.get(n.id)] }));
    }
    return svg("svg", { viewBox: `0 ${top} ${W} ${bottom - top + 420}`, role: "img", "aria-label": tx`缩小的艺术图谱：左右为时间，上下为地区，圆圈是流派，小点是艺术家` },
      svg("g", { class: "grid" }, shown.map((l) => svg("line", { x1: 0, x2: W, y1: l.top, y2: l.top })), svg("line", { x1: 0, x2: W, y1: bottom, y2: bottom })),
      svg("g", { class: "rings" }, rings), svg("g", { class: "dots" }, dots),
      svg("g", { class: "lanes" }, shown.map((l) => svg("text", { x: 0, y: l.top + 250 }, l.id === "other" ? tx`亚洲其他、非洲、大洋洲` : l.name))),
      svg("g", { class: "signs" }, signs),
      svg("g", { class: "years" }, ticks.filter(([y]) => [1000, 1500, 1800, 1900, 1950, 2000].includes(y)).map(([y, x]) => svg("text", { x, y: bottom + 300, "text-anchor": "middle" }, y))));
  }
  function atlas() {
    const frame = el("a", { className: "map", href: "graph/" });
    (layout ??= load("layout")).then((l) => frame.append(map(l)), () => { layout = null; frame.remove(); });
    return el("section", {}, el("h2", {}, tx`一张连在一起的艺术图谱`),
      el("p", {}, tx`${count("movement")} 个流派、${count("artist").toLocaleString()} 位艺术家和 ${count("work").toLocaleString()} 件作品，按时间和地区排好，用师承、影响和反对的关系连在一起。`),
      frame, el("a", { className: "link", href: "graph/" }, tx`打开艺术图谱`));
  }

  /** 换一位艺术家，十条轴跟着变 */
  function sample() {
    const people = SAMPLES.map((id) => byId.get(id)).filter((n) => n?.vector), about = el("p", { ariaLive: "polite" }), axes = el("div", { className: "axes" });
    const pick = (n) => {
      for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.id === n.id);
      about.replaceChildren(tx`${n.name}：${n.note}。`, el("a", { href: `artist/#${encodeURIComponent(n.id)}` }, tx`看介绍和作品`));
      axes.replaceChildren(...dimensions.map((d) => axisBar(d, n.vector[d.id])));
    };
    const buttons = people.map((n) => el("button", { onclick: () => pick(n), data: { id: n.id } }, n.name));
    pick(people[0]);
    return el("section", {}, el("h2", {}, tx`你会得到这样十条轴`),
      el("p", {}, tx`报告会画出你在每条轴上的位置，再找出和你最接近的人。先看看这几位艺术家的：`),
      el("div", { className: "people", role: "group", ariaLabel: tx`选一位艺术家` }, buttons), about, axes,
      el("p", { className: "small" }, tx`艺术家的数值是编辑判断，不是本人的表态。`));
  }

  const out = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  const about = () => el("section", { className: "about" }, el("h2", {}, tx`关于这个项目`),
    el("div", { className: "two" },
      el("div", {}, el("h3", {}, tx`非商业的个人项目`), el("p", {}, tx`没有对错，也不评判谁的品味更好。结果只供参考，重测时会有变化。代码和数据都在 `, out(REPO, "GitHub"), tx`。`)),
      el("div", {}, el("h3", {}, tx`你的回答留在你这里`), el("p", {}, tx`答案和结果只存在这台设备的浏览器里，分享图片也在本机生成。结果链接里的数值不会发给服务器。`)),
      el("div", {}, el("h3", {}, tx`资料从哪里来`), el("p", {}, tx`作品信息来自 M+、MoMA、Tate、国立台湾美术馆、惠特尼美术馆、美国国家美术馆的公开资料，以及 Wikidata。`)),
      el("div", {}, el("h3", {}, tx`图片怎么用`), el("p", {}, tx`只显示公版或 CC 授权的图片，由维基共享资源提供。仍受保护的作品不放图，只给出美术馆的链接。`))));

  return () => el("div", { className: "home" }, atlas(), sample(), about());
}
