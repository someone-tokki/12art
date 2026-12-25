import { lean, match } from "../lib/quiz.mjs";
import { describe } from "../lib/describe.mjs";
import { mplusMaker, mplusWork, museums, withExtra } from "../lib/cloud.mjs";
import { commonsPage, picture } from "../lib/picture.mjs";
import { byline, clue, english, localize, localizeQuiz, other, tr, tx } from "../lib/lang.mjs";

const app = document.getElementById("app"), viewer = document.getElementById("viewer");
const load = (name) => fetch(`../data/${name}.json`).then((r) => { if (!r.ok) throw new Error(name); return r.json(); });
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.flat(Infinity).filter((c) => c != null && c !== false && c !== "")); return n; };
const out = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);

let nodes, edges, dimensions;
try { let graph; [graph, dimensions] = await Promise.all(["graph", "dimensions"].map(load)); ({ nodes, edges } = await localize(withExtra(graph))); await localizeQuiz(dimensions); }
catch { app.replaceChildren(el("p", { className: "wait" }, tx`数据没有加载成功，请刷新页面再试。`)); throw new Error("数据加载失败"); }
const byId = new Map(nodes.map((n) => [n.id, n])), ids = dimensions.map((d) => d.id);
const artists = nodes.filter((n) => n.type === "artist" && n.vector), movements = nodes.filter((n) => n.type === "movement");
const link = (n) => el("a", { href: n.type === "artist" ? `#${encodeURIComponent(n.id)}` : `../graph/#${encodeURIComponent(n.id)}` }, n.name);

const say = (y) => (y < 0 ? tx`公元前 ${-y}` : y);
const years = (n) => (!n.born && !n.died ? "" : (n.datesApprox ? tx`约 ` : "") + (n.born && n.died ? `${say(n.born)}–${say(n.died)}` : n.born ? tx`生于 ${say(n.born)} 年` : tx`卒于 ${say(n.died)} 年`));

// 收藏地的英文名。查不到英文名的就不写
const rooms = english ? await load("en/places").catch(() => ({})) : {};
const room = (place) => { const name = rooms[place] ?? tr(place); return english && /[\u4e00-\u9fff]/.test(name ?? "") ? "" : name; };
/** 图谱里的作品（代表作），加上美术馆和 Wikidata 里的更多作品 */
function worksOf(n, held, extra) {
  const list = edges.filter((e) => e.from === n.id && e.type === "created").map((e) => byId.get(e.to)).map((w) => {
    const place = edges.filter((e) => e.from === w.id && e.type === "housed").map((e) => byId.get(e.to).name).join(tx`、`);
    return { name: w.name, zh: w.nameZh, en: other(w), year: w.year, place, kind: w.kind, core: true, image: w.image, hash: w.hash, credit: w.credit, size: w.size, url: w.url ?? (w.mplus && held ? mplusWork(w.nameEn, w.mplus, held) : w.wikidata && `https://www.wikidata.org/wiki/${w.wikidata}`), site: w.site ?? (w.mplus ? "M+" : "Wikidata"), key: w.mplus };
  });
  const have = new Set(list.map((w) => w.key).filter(Boolean)), named = new Set(list.flatMap((w) => [w.name, w.zh]));
  // 英文页面里主名用外文，中文名写在后面
  const both = (name, en) => (english && en ? { name: en, en: n.far ? "" : name } : { name, en });
  for (const [name, en, year, kind, number] of held?.works ?? []) if (!have.has(number) && !(named.has(name) && !/^无题/.test(name))) list.push({ ...both(name, en), year, kind: tr(kind), place: "M+", url: mplusWork(en, number, held), site: "M+" });
  for (const w of extra) if (!named.has(w.name)) list.push({ ...w, ...both(w.name, w.nameEn), kind: tr(w.kind), place: room(w.place), credit: byline(w.credit), site: w.site ?? (w.place === "MoMA" || w.place === "Tate" ? w.place : "Wikidata") });
  return list.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
}
function enlarge(w, n) {
  viewer.replaceChildren(
    el("button", { className: "close", ariaLabel: tx`关闭大图`, onclick: () => viewer.close() }, "×"),
    picture(el("img", { alt: tx`${n.name}《${w.name}》` }), w, 1280),
    el("div", {}, el("b", {}, w.name), el("p", {}, [w.year && tx`${say(w.year)} 年`, w.place].filter(Boolean).join(tx`，`)), el("p", {}, w.credit ? tx`图片：${w.credit}，` : tx`公版图片，来自`, out(commonsPage(w.image), tx`维基共享资源`))));
  viewer.showModal();
}
viewer.addEventListener("click", (e) => { if (e.target === viewer || e.target.tagName === "IMG") viewer.close(); });

function pictures(list, n, limit = 9) {
  if (!list.length) return null;
  const box = el("div", { className: `pictures${list.length < 4 ? " few" : ""}` });
  const add = (w) => {
    const figure = el("figure", {}), img = el("img", { loading: "lazy", decoding: "async", alt: tx`${n.name}《${w.name}》` });
    if (w.size) [img.width, img.height] = w.size;
    picture(img, w, 500, () => img.closest("button").remove());
    figure.append(el("button", { ariaLabel: tx`放大《${w.name}》`, onclick: () => enlarge(w, n) }, img), el("figcaption", {}, el("b", {}, w.name), [w.year && tx`${say(w.year)} 年`, w.place].filter(Boolean).join(tx`，`), w.credit && el("span", {}, el("br"), tx`图片：${w.credit}`)));
    box.append(figure);
  };
  list.slice(0, limit).forEach(add);
  if (list.length <= limit) return box;
  const more = el("button", { className: "link more", onclick: () => { list.slice(limit).forEach(add); more.remove(); } }, tx`再看 ${list.length - limit} 张图`);
  return [box, more];
}
function rows(list) {
  if (!list.length) return null;
  const item = (w) => el("li", {}, el("span", { className: "year" }, w.year ? String(say(w.year)) : "—"),
    el("span", {}, el("b", {}, w.name), el("small", {}, [w.en !== w.name && w.en, w.kind, w.place].filter(Boolean).join(" · "))),
    w.url && el("span", {}, out(w.url, w.site === "Wikidata" ? tx`资料` : tx`去${/^[A-Z]/.test(w.site) ? ` ${w.site} ` : tr(w.site)}看`)));
  const ul = el("ul", { className: "works" }, list.slice(0, 8).map(item));
  if (list.length <= 8) return ul;
  const more = el("button", { className: "link more", onclick: () => { ul.append(...list.slice(8).map(item)); more.remove(); } }, tx`显示全部 ${list.length} 件`);
  return [ul, more];
}

function values(n) {
  let mine = null;
  try { const v = JSON.parse(localStorage.getItem("art-quiz-last"))?.match(/^#r=([\d-]+)$/)?.[1].split("-").map(Number); if (v?.length === ids.length) mine = Object.fromEntries(ids.map((id, i) => [id, v[i]])); } catch {}
  const bar = (d) => {
    const v = n.vector[d.id], { side, percent, level } = lean(v), fill = el("i"), knob = el("b"), you = mine && el("b", { className: "you", title: tx`你` }), label = side === "balanced" ? tx`均衡` : `${percent}% ${d[side]}`;
    fill.style.left = `${Math.min(v, 50)}%`; fill.style.width = `${Math.abs(v - 50)}%`; knob.style.left = `${v}%`; if (you) you.style.left = `${mine[d.id]}%`;
    return el("div", { className: `axis ${d.aspect} ${side === "balanced" ? "balanced" : ""}` },
      el("div", { className: "head" }, el("h3", {}, d.name), el("span", { className: `value ${side === "balanced" ? "balanced" : ""}`, title: level }, label)),
      el("div", { className: "track", role: "img", ariaLabel: tx`${d.left}到${d.right}：${label}${mine ? tx`，你在 ${mine[d.id]}` : ""}` }, fill, knob, you),
      el("div", { className: "ends" }, el("span", { className: side === "left" ? "on" : "" }, d.left), el("span", { className: side === "right" ? "on" : "" }, d.right)));
  };
  return el("section", {}, el("h2", {}, tx`审美数值`),
    el("p", { className: "hint" }, n.estimated ? tx`这是粗略估算，仅供参考${n.basis ? tx`。线索：${n.basis.map(clue).join(tx`，`)}` : tx`，取自所属流派的平均值`}。` : tx`这是编辑判断，不是艺术家本人的表态。`, mine && [" ", el("i", { className: "key" }), tx`是你上次测评的位置。`]),
    el("div", { className: "axes" }, dimensions.map(bar)));
}
function similar(n) {
  const list = (title, items) => el("div", {}, el("h3", {}, title), el("ol", { className: "rank" }, match(n.vector, items.filter((x) => x !== n), ids, 5).map((f) => el("li", {}, link(byId.get(f.id)), el("span", {}, `${f.similarity}%`)))));
  return el("section", {}, el("h2", {}, tx`审美最相似`), el("div", { className: "two" }, list(tx`艺术家`, artists), list(tx`流派`, movements)));
}
function relations(n) {
  const from = (type) => edges.filter((e) => e.from === n.id && e.type === type), to = (type) => edges.filter((e) => e.to === n.id && e.type === type).map((e) => byId.get(e.from)), at = (list) => list.map((e) => byId.get(e.to));
  const member = from("member"), guessed = member.length > 0 && member.every((e) => e.origin === "guess");
  const groups = [[guessed ? tx`可能相近的流派` : tx`流派`, at(member)], [tx`老师`, at(from("student"))], [tx`受谁影响`, at(from("influenced"))], [tx`学生`, to("student")], [tx`影响了谁`, to("influenced")], [tx`伴侣`, [...at(from("spouse")), ...to("spouse")]], [tx`提出的主张`, at(from("proposed"))], [tx`出生于`, at(from("born"))], [tx`生活或工作过`, at(from("lived"))]].map(([t, l]) => [t, [...new Set(l)]]).filter(([, l]) => l.length);
  return groups.length ? el("section", {}, el("h2", {}, tx`关系`), el("dl", { className: "relations" }, groups.map(([title, list]) => [el("dt", {}, title), el("dd", {}, list.slice(0, 24).map(link))]))) : null;
}

let turn = 0;
async function show() {
  const now = ++turn; let id = ""; try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
  const n = byId.get(id);
  if (n?.type !== "artist") {
    document.title = tx`没有找到这位艺术家 · 12art`;
    return void app.replaceChildren(el("div", { className: "person" }, el("h1", {}, tx`没有找到这位艺术家`), el("p", {}, tx`可以到图谱里搜索名字。`), el("div", { className: "actions" }, el("a", { className: "main", href: "../graph/" }, tx`打开艺术图谱`))));
  }
  let held = null, extra = [];
  await Promise.all([
    n.mplus && museums().then((m) => { held = m.mplus.find((e) => e.id === n.mplus) ?? null; }).catch(() => {}),
    n.more && fetch(`../data/works/${n.id.slice(2)}.json`).then((r) => (r.ok ? r.json() : [])).then((w) => { extra = w; }).catch(() => {}),
  ]);
  if (now !== turn) return;
  const sources = (type) => edges.filter((e) => e.to === n.id && e.type === type).map((e) => byId.get(e.from)), targets = (type) => edges.filter((e) => e.from === n.id && e.type === type).map((e) => byId.get(e.to));
  const works = worksOf(n, held, extra), core = works.filter((w) => w.core), others = works.filter((w) => !w.core), seen = works.filter((w) => w.image);
  const outside = [
    n.zhwiki && out(`https://zh.wikipedia.org/wiki/${encodeURIComponent(n.zhwiki.replaceAll(" ", "_"))}`, tx`维基百科`), n.wiki && out(`https://en.wikipedia.org/wiki/${encodeURIComponent(n.wiki.replaceAll(" ", "_"))}`, tx`维基百科（英文）`),
    held && out(mplusMaker(held), "M+"), n.moma && out(`https://www.moma.org/artists/${n.moma}`, "MoMA"), n.tate && out(`https://www.tate.org.uk/art/artists/${n.tate}`, "Tate"),
    n.wikidata && out(`https://www.wikidata.org/wiki/${n.wikidata}`, "Wikidata")].filter(Boolean);
  const modern = !n.died || n.died > 1955;
  const block = (title, list, hint) => list.length > 0 && el("section", {}, el("h2", {}, title), hint && el("p", { className: "hint" }, hint), pictures(list.filter((w) => w.image), n), rows(list.filter((w) => !w.image)));
  const hint = !seen.length && works.length && modern ? tx`图片请到链接的网站看。` : "";
  // 本站收得再多也有限：给出别处的搜索入口，点了才会离开
  const q = encodeURIComponent(n.nameEn || n.name), zh = encodeURIComponent(english ? n.nameEn || n.name : n.name);
  const elsewhere = [[tx`谷歌艺术与文化`, `https://artsandculture.google.com/search?q=${q}`], ["WikiArt", `https://www.wikiart.org/en/Search/${q}`], ["Artsy", `https://www.artsy.net/search?term=${q}`], [tx`欧洲文化数据库 Europeana`, `https://www.europeana.eu/en/search?query=${q}`], [tx`维基共享资源`, `https://commons.wikimedia.org/w/index.php?search=${q}`], [tx`必应图片`, `https://www.bing.com/images/search?q=${zh}+${encodeURIComponent(tx`作品`)}`]];
  document.title = tx`${n.name} · 艺术家 · 12art`;
  const title = el("h1", { tabIndex: -1 }, n.name);
  app.replaceChildren(el("article", { className: "person" },
    title, el("p", {}, [other(n) !== n.name && other(n), n.who, years(n), n.also && tx`也是${(n.jobs ?? n.also).join(tx`、`)}`].filter(Boolean).join(" · ")),
    el("p", { className: "lead" }, describe(n, targets, sources)),
    outside.length > 0 && el("div", { className: "outside" }, el("span", { className: "small" }, tx`外部资料`), outside),
    el("div", { className: "actions" }, el("a", { className: "main", href: `../graph/#${encodeURIComponent(n.id)}` }, tx`在图谱中查看`)),
    core.length ? block(tx`代表作品`, core, hint) : !others.length && el("section", {}, el("h2", {}, tx`代表作品`), el("p", { className: "hint" }, tx`这里还没有收录具体作品，可以从下面的网站找。`)),
    block(core.length ? tx`更多作品` : tx`作品`, others, core.length ? "" : hint),
    el("section", { className: "elsewhere" }, el("h2", {}, tx`去别处看`), el("div", { className: "outside" }, elsewhere.map(([t, u]) => out(u, t)))),
    n.vector ? [values(n), similar(n)] : el("section", {}, el("h2", {}, tx`审美数值`), el("p", { className: "hint" }, tx`公开资料里的线索太少，暂时没有数值。`)),
    relations(n),
    el("p", { className: "fine" }, tx`资料来源：`, [held && tx`M+，香港（mplus.org.hk，经繁简转换和整理）`, (n.moma || extra.some((w) => w.place === "MoMA")) && "MoMA", (n.tate || extra.some((w) => w.place === "Tate")) && "Tate", ...["国立台湾美术馆", "惠特尼美术馆", "美国国家美术馆"].map((site) => works.some((w) => w.site === site) && tr(site)), n.wikidata && "Wikidata", seen.length && tx`维基共享资源（图片）`].filter(Boolean).join(tx`；`) || tx`本站编辑`, tx`。`)));
  scrollTo({ top: 0, behavior: "instant" });
  if (now > 1) title.focus({ preventScroll: true });
}
addEventListener("hashchange", () => { if (viewer.open) viewer.close(); show(); });
// 从测评报告过来时，可以直接回到那份报告
try { const report = sessionStorage.getItem("art-quiz-report"); if (/^#(r|vs)=/.test(report)) Object.assign(document.querySelector(".back"), { hidden: false, href: `../${report}`, textContent: report.startsWith("#vs") ? tx`返回对比` : tx`返回报告` }); } catch {}
show();
