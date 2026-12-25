// 报告里的“推荐的美术馆”和“近期展览”。美术馆在本机算；大陆、香港和日本的展览来自本地的 data/shows.json；
// 其余地区联网查（来源在 lib/shows.mjs）。做完题自动查一次，两边一起更新；平时要用户点按钮。
import { matchMuseums } from "../lib/museums.mjs";
import { findShows, mergeShows, otherShows, rankShows, reader } from "../lib/shows.mjs";

const SHOWN = "art-quiz-shows";
const AREAS = [["", "全部"], ["cn", "大陆和香港"], ["asia", "亚洲"], ["europe", "欧洲"], ["americas", "美洲"]];
const inside = (x, area) => !area || (area === "cn" ? x.city.startsWith("中国") : x.area === area);
// 这些网站不允许程序读取，或者读不到，只给链接
const LOOK = [["UCCA", "https://ucca.org.cn/exhibitions"], ["故宫博物院", "https://www.dpm.org.cn/shows.html"], ["大馆当代美术馆", "https://www.taikwun.hk/zh/programme/exhibitions"], ["东京国立近代美术馆", "https://www.momat.go.jp/en/exhibitions"], ["Tokyo Art Beat", "https://www.tokyoartbeat.com/events"]];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dated = (s) => { const [y, m, d] = s.split("-").map(Number); return `${y === new Date().getFullYear() ? "" : `${y} 年 `}${m} 月 ${d} 日`; };
const period = (x) => (x.start > today() ? `${dated(x.start)}开幕，到 ${dated(x.end)}` : `正在展出，到 ${dated(x.end)}`);
const where = (x) => [x.city, x.place].filter(Boolean).join("，");
const search = (x) => `https://www.bing.com/search?q=${encodeURIComponent(`${x.title} ${x.place}`)}`;
// 查到的展览当天有效。存在本次会话里，去图谱再回来不用重查
let shows = null, reading = null;
try { shows = JSON.parse(sessionStorage.getItem(SHOWN)); } catch {}
const fresh = () => (shows?.day === today() ? shows : null);

/** kit 是报告页的公用工具：造元素、打开底部面板、读数据等。返回一个函数，给它用户的得分，得到两个版块 */
export function makeVisits({ el, load, entry, detail, openView, go, fillSheet, byId, ids, artists, movements, venues, holdings, asia }) {
  /** 本地的加上联网查到的，去掉已经结束的 */
  const everything = () => mergeShows(asia.items, fresh()?.items ?? []).filter((x) => x.end >= today());
  const outside = (url, text) => el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text);
  function areaTabs(list, area, choose) {
    const tabs = el("div", { className: "tabs", role: "tablist" });
    tabs.append(...AREAS.filter(([key]) => list.some((x) => inside(x, key))).map(([key, text]) => { const b = el("button", { onclick: () => choose(key) }, text); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", key === area); return b; }));
    return tabs;
  }
  function museumView({ venue, similarity: like, artists: near }, user) {
    const node = byId.get(venue.id), here = everything().filter((x) => x.venue === venue.name), on = [...rankShows(user, here, byId, ids), ...otherShows(here)];
    return {
      name: venue.name, label: "美术馆",
      body: () => [el("p", { className: "small" }, [venue.nameEn !== venue.name && venue.nameEn, venue.city].filter(Boolean).join("，")),
        venue.note && el("p", {}, `${venue.note}。`),
        el("dl", {}, el("dt", {}, "和你的相似度"), el("dd", {}, `${like}%`)),
        el("h3", {}, "馆里和你接近的艺术家"), el("div", { className: "chips" }, near.map((a) => el("button", { onclick: () => fillSheet(byId.get(a.id)) }, a.name))),
        on.length > 0 && [el("h3", {}, "近期展览"), el("div", { className: "chips" }, on.slice(0, 5).map((x) => el("button", { onclick: () => go(showView(x)) }, x.title)))],
        el("p", { className: "small" }, "作品不一定都在展出，出发前请到官网确认开放时间。")],
      end: () => [node && detail(node), outside(venue.url, "打开官网")],
    };
  }
  function showView(x) {
    const [first] = x.stops, home = venues.find((v) => v.name === first.venue)?.url;
    return {
      name: x.title, label: "展览",
      body: () => [x.stops.map((s) => el("p", {}, `${where(s)}。${period(s)}。`)),
        x.near.length > 0 && [el("h3", {}, "和这个展览有关"), el("div", { className: "chips" }, x.near.slice(0, 6).map((h) => el("button", { onclick: () => fillSheet(h.n) }, `${h.n.name} ${h.similarity}%`)))],
        el("p", { className: "small after" }, !x.near.length ? "" : x.near[0].via === "text" ? "这些名字只在展览介绍里提到，不一定有作品展出。" : "百分比是和你的相似度。", "展期可能调整，出发前请到官网确认。")],
      end: () => [outside(search(first), "搜索这个展览"), first.url ? outside(first.url, "查看展览页面") : home && outside(home, "打开美术馆官网")],
    };
  }
  function sections(user, search = false) {
    const museums = matchMuseums(user, venues, holdings.held, artists, ids), museumBody = el("div"), showBody = el("div");
    let museumArea = "", showArea = "", limit = 6, others = 0;
    const drawMuseums = () => {
      const now = everything().filter((x) => x.start <= today());
      museumBody.replaceChildren(areaTabs(museums.map((m) => m.venue), museumArea, (a) => { museumArea = a; drawMuseums(); }),
        el("ol", { className: "rank" }, museums.filter((m) => inside(m.venue, museumArea)).slice(0, 5).map((m) => {
          const here = now.filter((x) => x.venue === m.venue.name), on = rankShows(user, here, byId, ids)[0] ?? otherShows(here)[0];
          return el("li", {}, el("button", { className: "entry", ariaHasPopup: "dialog", onclick: () => openView(museumView(m, user), "museum") }, m.venue.name), el("span", {}, `${m.similarity}%`),
            el("p", {}, `${m.venue.city}。馆里有和你接近的`, m.artists.slice(0, 3).flatMap((a, i) => [i ? "、" : "", entry(byId.get(a.id))]), "。", m.venue.note && `${m.venue.note}。`,
              on && ["正在展出：", el("button", { className: "entry", ariaHasPopup: "dialog", onclick: () => openView(showView(on), "show") }, on.title), "。"]));
        })));
    };
    /** 列表里的一条 */
    const row = (x) => { const [h] = x.near, [first] = x.stops; return el("li", {},
      el("button", { className: "entry", ariaHasPopup: "dialog", onclick: () => openView(showView(x), "show") }, x.title), el("span", {}, h ? `${h.similarity}%` : ""),
      el("p", {}, `${where(first)}。${period(first)}。${x.stops.length > 1 ? `共 ${x.stops.length} 站。` : ""}`, h && [h.via === "text" ? "介绍里提到" : "主题是", entry(h.n), "。"])); };
    let busy = false;
    /** 查一次。两边各查各的，哪边先好就先显示哪边 */
    const refresh = async () => {
      if (busy) return;
      busy = true; drawShows();
      const update = () => { drawShows(); drawMuseums(); };
      const [abroad] = await Promise.allSettled([
        (reading ??= load("aliases").catch(() => ({})).then((aliases) => findShows({ venues, read: reader({ artists, movements, aliases, han: holdings.han }) })).finally(() => { reading = null; })).then((got) => {
          if (!got.ok.length) throw new Error("都没连上");
          // 今天查过，而这次连上的更少，就留着原来的
          if ((fresh()?.ok.length ?? 0) <= got.ok.length) { shows = got; try { sessionStorage.setItem(SHOWN, JSON.stringify(got)); } catch {} }
          update();
        }),
        // 大陆、香港和日本由本机的 server.mjs 去查。没有用它打开网站时这一步会失败，继续用原来的文件
        fetch("api/shows", { method: "POST" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((got) => { if (Array.isArray(got.items)) { asia = got; update(); } }),
      ]);
      busy = false; drawShows(abroad.status === "rejected" ? "欧洲、美洲和台湾的展览暂时连不上，请稍后再试。" : "");
    };
    /** 列表下面的状态：正在查、查到了多少，或者按钮 */
    const online = (problem) => {
      const found = fresh(), button = (text) => el("div", { className: "actions" }, el("button", { onclick: refresh }, text));
      if (busy) return [el("p", { className: "small", role: "status" }, "正在联网查最新的展览…")];
      if (found) return [el("p", { className: "small" }, `另从${found.ok.join("、")}查了 ${found.total} 个展览${found.failed.length ? `；${found.failed.join("、")}这次没连上` : ""}。${found.ok.includes("巴黎市开放数据") ? "巴黎市的资料按 ODbL 许可使用。" : ""}`), problem && el("p", { className: "warn", role: "status" }, problem), el("button", { className: "link", onclick: refresh }, "重新查一次")].filter(Boolean);
      return [button("联网查更多展览"), problem && el("p", { className: "warn", role: "status" }, problem), el("p", { className: "small" }, "再查欧洲、美洲和台湾正在展出、三个月内开幕的展览。只发送日期，不会发送你的结果。")].filter(Boolean);
    };
    const drawShows = (problem = "") => {
      const list = everything(), here = list.filter((x) => inside(x, showArea)), all = rankShows(user, here, byId, ids).filter((x) => x.exact >= 55), rest = otherShows(here), more = all.length - limit;
      showBody.replaceChildren(areaTabs(list, showArea, (a) => { showArea = a; limit = 6; others = 0; drawShows(); }),
        all.length ? el("ol", { className: "rank" }, all.slice(0, limit).map(row)) : el("p", { className: "small" }, "这个地区暂时没有查到和你口味接近的展览。"),
        more > 0 ? el("button", { className: "link", onclick: () => { limit += 12; drawShows(); } }, `再看 ${Math.min(12, more)} 个`) : "",
        ...(others ? [el("h3", {}, "没认出和哪位艺术家有关的展览"), el("ol", { className: "rank" }, rest.slice(0, others).map(row))] : []),
        rest.length > others ? el("button", { className: "link", onclick: () => { others += 12; drawShows(); } }, others ? "再看一些" : `还有 ${rest.length} 个展览，没认出和哪位艺术家有关`) : "",
        ...online(problem));
      source.textContent = asia.day ? `中国大陆、香港和日本 ${asia.places.length} 家美术馆的展期来自各馆官网，${dated(asia.day)}更新。` : "";
    };
    const source = el("span");
    drawMuseums(); drawShows();
    if (search) refresh();
    return [museums.length > 0 && el("section", {}, el("h2", {}, "推荐的美术馆"), museumBody, el("p", { className: "small" }, "按馆里收藏的艺术家匹配。作品不一定都在展出，出发前请到官网确认开放时间。")),
      el("section", { className: "shows" }, el("h2", {}, "近期展览"), showBody,
        el("p", { className: "small" }, source, "百分比是你和展览主题的相似度，展览名称保留原文。这几处没有收进来，可以直接去看：", LOOK.flatMap(([name, url], i) => [i ? "、" : "", outside(url, name)]), "。"))];
  }
  return sections;
}
