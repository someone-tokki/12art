// “扩大搜索”的联网来源。每个网站一项，同时去查，某一个连不上不影响其他。
// 加一个新网站：在 SOURCES 里加一项 { name, find }。find 收到 { term, han }：
//   term 是要找的名字（尽量是外文名），han 是中文名，没有就是空。
// 返回一串结果，只有三种：
//   { kind: "person", names: [中文名], en, born, died, nation, ref: { 来源编号 } }
//   { kind: "work", title, maker, makerHan, born, died, year, url, site }
//   { kind: "material", what: "书" | "展览" | "影像", title, by, year, url, site }
// 只接公开提供接口的网站，没有接口的不要在这里抓网页。网页能直接读、不要密钥的写在这里；要密钥的写在 keyed.mjs，由本机的 server.mjs 去问。
import { english, tr, tx } from "./lang.mjs";
const TIMEOUT = 8000;
export async function json(url, timeout = TIMEOUT) {
  // 在 Node 里要报上程序名，否则维基会拒绝；浏览器用自己的。Origin 也要带：有的网站会缓存不带它的回答，之后网页就读不了同一个网址
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), ...(typeof window === "undefined" ? { headers: { "User-Agent": "art-quiz/1.0", Origin: "http://127.0.0.1:4174" } } : {}) });
  // 维基按次数限流：等一分钟左右就好
  if (r.status === 429) throw Object.assign(new Error("查得太频繁"), { busy: true });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return r.json();
}
const ask = (base, params) => json(`${base}?${new URLSearchParams(params)}`);
const HAN = /[\u3400-\u9fff]/, HANS = /[\u3400-\u9fff·]{2,}/;
const flip = (s) => s.split(", ").reverse().join(" ");
const year = (s) => parseInt(String(s ?? "").match(/\b1\d{3}\b|\b20\d\d\b/)?.[0], 10) || null;
/** “Japanese, 1760–1849”“born 1955” → 生卒年 */
const life = (s) => { const all = String(s ?? "").match(/\b1\d{3}\b|\b20\d\d\b/g)?.map(Number) ?? []; return { born: all[0] ?? null, died: all.length > 1 && /[–-]\s*\d{4}/.test(s) ? all[1] : null }; };
const work = (site, w) => ({ kind: "work", site, ...w });

/** 线上保管密钥的后台（worker/）的完整网址，比如 https://….workers.dev/api/lookup。空着就当线上没有这几个来源，不发请求 */
const ONLINE = "https://art12-lookup.someone-tokki.workers.dev/api/lookup";
/** 要密钥的来源：在本机请 server.mjs 去问，在线上请 ONLINE 去问。没有启用的，就当没有这个来源 */
const keyed = (name, from) => ({ name, find: async ({ term }) => {
  const off = () => Object.assign(new Error("没有启用"), { off: true });
  if (typeof window === "undefined") throw off();
  const at = ["127.0.0.1", "localhost"].includes(location.hostname) ? "/api/lookup" : ONLINE;
  if (!at) throw off();
  const r = await fetch(at, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, term }), signal: AbortSignal.timeout(TIMEOUT + 1000) });
  if ([204, 404, 405, 501].includes(r.status)) throw off();
  if (r.status === 429) throw Object.assign(new Error("次数用完了"), { limited: true });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r.json();
} });

export const SOURCES = [
  { name: "芝加哥艺术博物馆", find: async ({ term }) => {
    const api = "https://api.artic.edu/api/v1", [people, works] = await Promise.all([
      ask(`${api}/agents/search`, { q: term, limit: 6, fields: "id,title,birth_date,death_date,is_artist" }),
      ask(`${api}/artworks/search`, { q: term, limit: 12, fields: "id,title,artist_title,date_start" })]);
    return [...people.data.filter((a) => a.is_artist).map((a) => ({ kind: "person", names: [], en: a.title, born: a.birth_date || null, died: a.death_date || null, ref: { aic: a.id } })),
      ...works.data.filter((w) => w.artist_title).map((w) => work("芝加哥艺术博物馆", { title: w.title, maker: w.artist_title, year: w.date_start || null, url: `https://www.artic.edu/artworks/${w.id}` }))];
  } },
  { name: "克利夫兰美术馆", find: async ({ term }) => {
    const api = "https://openaccess-api.clevelandart.org/api", fields = "id,title,creation_date_earliest,url,creators", [people, works] = await Promise.all([ask(`${api}/creators/`, { name: term, limit: 6 }), ask(`${api}/artworks/`, { q: term, limit: 12, fields })]);
    return [...people.data.map((a) => ({ kind: "person", names: [], en: a.name, born: +a.birth_year || null, died: +a.death_year || null, nation: a.nationality, ref: { cma: a.id } })),
      ...works.data.filter((w) => w.creators?.[0]).map((w) => { const c = w.creators[0]; return work("克利夫兰美术馆", { title: w.title, maker: c.name ?? c.description?.replace(/\s*\(.*/, ""), born: +c.birth_year || null, died: +c.death_year || null, year: w.creation_date_earliest, url: w.url }); })];
  } },
  { name: "大都会艺术博物馆", find: async ({ term }) => {
    const api = "https://collectionapi.metmuseum.org/public/collection", { objectIDs } = await ask(`${api}/v1.1/search`, { q: term, artistOrCulture: true });
    const got = await Promise.allSettled((objectIDs ?? []).slice(0, 6).map((id) => json(`${api}/v1/objects/${id}`)));
    return got.filter((r) => r.status === "fulfilled" && r.value.artistDisplayName).map(({ value: w }) => work("大都会艺术博物馆", { title: w.title, maker: w.artistDisplayName, born: +w.artistBeginDate || null, died: +w.artistEndDate < 2100 ? +w.artistEndDate || null : null, year: w.objectBeginDate || null, url: w.objectURL }));
  } },
  { name: "V&A 博物馆", find: async ({ term }) => {
    if (term.length < 3) return []; // 少于三个字它会报错
    const api = "https://api.vam.ac.uk/v2/objects/search", [made, titled] = await Promise.all([ask(api, { q_actor: term, page_size: 10 }), ask(api, { q_object_title: term, page_size: 6 })]);
    return [...made.records, ...titled.records].filter((w) => w._primaryTitle && w._primaryMaker?.name).map((w) => work("V&A 博物馆", { title: w._primaryTitle, maker: flip(w._primaryMaker.name), year: year(w._primaryDate), url: `https://collections.vam.ac.uk/item/${w.systemNumber}/` }));
  } },
  { name: "明尼阿波利斯美术馆", find: async ({ term }) => (await json(`https://search.artsmia.org/${encodeURIComponent(term)}?size=12`)).hits.hits.map((h) => h._source).filter((w) => w.title && w.artist)
    .map((w) => work("明尼阿波利斯美术馆", { title: w.title, maker: w.artist.split(";")[0].replace(/^[^:]*:\s*/, ""), ...life(w.life_date), year: year(w.dated), url: `https://collections.artsmia.org/art/${w.id}` })) },
  { name: "普林斯顿大学美术馆", find: async ({ term, han }) => (await ask("https://data.artmuseum.princeton.edu/search", { q: han || term, type: "artobjects", size: 12 })).hits.hits.map((h) => h._source).filter((w) => w.displaytitle && w.displaymaker)
    .map((w) => { const who = w.displaymaker.split(/,\s*(?=born|\d|active|ca)/)[0]; return work("普林斯顿大学美术馆", { title: w.displaytitle.replace(/<[^>]+>/g, ""), maker: who.replace(/[\u3400-\u9fff]+/g, "").trim(), makerHan: who.match(HANS)?.[0], ...life(w.displaymaker), year: year(w.displaydate), url: `https://artmuseum.princeton.edu/collections/objects/${w.objectid}` }); }) },
  { name: "澳大利亚动态影像中心", find: async ({ term }) => (await ask("https://api.acmi.net.au/search/", { query: term })).results.filter((w) => w.creator_credit && w.title)
    .map((w) => work("澳大利亚动态影像中心", { title: w.title, maker: w.creator_credit.split(/,| and /)[0].trim(), year: year(w.first_production_date ?? w.headline_credit), url: `https://www.acmi.net.au/works/${w.id}/` })) },
  { name: "荷兰国立博物馆", find: async ({ term }) => {
    const { orderedItems = [] } = await ask("https://data.rijksmuseum.nl/search/collection", { creator: term });
    const got = await Promise.allSettled(orderedItems.slice(0, 6).map((o) => json(o.id.replace("//id.", "//data."))));
    return got.filter((r) => r.status === "fulfilled").map(({ value: o }) => {
      const names = (o.identified_by ?? []).filter((n) => n.type === "Name"), english = names.find((n) => n.language?.some((l) => l.id?.endsWith("300388277"))) ?? names[0], made = [o.produced_by, ...(o.produced_by?.part ?? [])].filter(Boolean);
      const maker = made.flatMap((p) => p.carried_out_by ?? []).flatMap((p) => p.notation ?? []).find((n) => n["@language"] === "en")?.["@value"], no = (o.identified_by ?? []).find((n) => /^(SK|RP|BK|AK|NG)-/.test(n.content ?? ""))?.content;
      return english && maker ? work("荷兰国立博物馆", { title: english.content, maker, year: year(made.map((p) => p.timespan?.begin_of_the_begin).find(Boolean)), url: no ? `https://www.rijksmuseum.nl/en/collection/${no}` : o.id }) : null;
    }).filter(Boolean);
  } },
  { name: "巴西博物馆联合目录", find: async ({ term }) => (await ask("https://brasiliana.museus.gov.br/wp-json/tainacan/v2/items", { search: term, perpage: 10 })).items.map((i) => { const m = i.metadata ?? {}, by = m.autoria?.value_as_string?.split("|")[0].trim(); return by && i.title ? work("巴西博物馆联合目录", { title: i.title, maker: by, year: year(m["data-de-producao"]?.value_as_string), url: i.url }) : null; }).filter(Boolean) },
  { name: "盖蒂艺术家名录", find: async ({ term }) => (await json(`https://services.getty.edu/vocab/reconcile/?queries=${encodeURIComponent(JSON.stringify({ q0: { query: term, type: "/ulan", limit: 5 } }))}`)).q0.result
    .map((a) => ({ kind: "person", names: [], en: flip(a.name), born: null, died: null, ref: { ulan: a.id.split("/").pop() } })) },
  { name: "日本搜索（Japan Search）", find: async ({ term, han }) => (await ask("https://jpsearch.go.jp/api/item/search/jps-cross", { keyword: han || term, size: 20 })).list.map((x) => x.common).filter((c) => c?.title && /^https?:/.test(c.linkUrl ?? "")).map((c) => {
    // 责任者里混有馆名和出版社；作者常常先写日文名，再写罗马字名和生卒年
    const people = (c.contributor ?? []).filter((s) => s && !/博物館|美術館|出版|会社|Museum|L\.L\.C|Inc\b/i.test(s)), bare = (s) => s?.replace(/^\[[^\]]*\]/, "").replace(/\s*[（(\[].*/, "").trim() ?? "";
    const japanese = (people.map(bare).find((s) => /[\u3040-\u30ff\u3400-\u9fff]/.test(s)) ?? "").replace(/\s+/g, ""), roman = flip(bare(people.find((s) => /^[^\u3040-\u30ff\u3400-\u9fff]*[A-Za-z]{2}[^\u3040-\u30ff\u3400-\u9fff]*$/.test(s)))).replace(/\b[A-Z]{2,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
    const show = c.subCategory?.some((s) => /展/.test(s)), book = c.category?.includes("book"), item = { title: c.title.replace(/ \/ [^/]*\(\d{4}[^/]*\)$/, ""), year: year(c.temporal?.[0]), url: c.linkUrl, site: "Japan Search" };
    return !show && !book && (japanese || roman) && c.category?.some((k) => k === "art" || k === "media") ? work("Japan Search", { ...item, maker: roman, makerHan: japanese, ...life(people.find((s) => /\(\d{4}/.test(s))) }) : { kind: "material", what: show ? "展览" : book ? "书" : "资料", by: japanese || roman, ...item };
  }) },
  { name: "Open Library", find: async ({ term }) => (await ask("https://openlibrary.org/search.json", { q: `"${term}"`, limit: 12, fields: "key,title,author_name,first_publish_year,subject" })).docs
    .filter((d) => d.subject?.some((s) => /art|design|architect|photograph|exhibition|painting|comic/i.test(s))).map((d) => ({ kind: "material", what: "书", title: d.title, by: d.author_name?.slice(0, 2).map(flip).join("、") ?? "", year: d.first_publish_year ?? null, url: `https://openlibrary.org${d.key}`, site: "Open Library" })) },
  // deemphasize 是档案馆给社交媒体搬运视频打的标记
  { name: "互联网档案馆", find: async ({ term }) => (await json(`https://archive.org/advancedsearch.php?${new URLSearchParams({ q: `title:("${term.replace(/"/g, "")}") AND mediatype:(movies OR texts) AND NOT collection:(deemphasize OR karaokevideos)`, rows: 6, output: "json" })}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=mediatype&fl[]=creator`)).response.docs
    .map((d) => ({ kind: "material", what: d.mediatype === "movies" ? "影像" : "书", title: d.title, by: [d.creator].flat()[0] ?? "", year: +d.year || null, url: `https://archive.org/details/${d.identifier}`, site: "互联网档案馆" })) },
  keyed("Europeana", "europeana"),
  keyed("史密森尼学会", "smithsonian"),
  keyed("巴黎博物馆联盟", "paris"),
];

/** 同时问所有来源。返回 { items, ok: 成功的来源名, failed: 没连上的来源名 }；没有启用的两边都不算 */
export async function askSources(query, sources = SOURCES) {
  const got = await Promise.allSettled(sources.map(async (s) => s.find(query)));
  const items = got.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  // 名字之间的顿号、馆名里的逗号，英文页面里换成英文标点。标题保留原文
  if (english) for (const i of items) { if (i.by) i.by = i.by.replaceAll("、", ", "); if (i.site) i.site = i.site.replace("，", ", "); }
  return { items, ok: sources.filter((_, i) => got[i].status === "fulfilled").map((s) => s.name), failed: sources.filter((_, i) => got[i].status === "rejected" && !got[i].reason?.off).map((s) => (got[sources.indexOf(s)].reason?.limited ? tx`${tr(s.name)}（查询次数用完了，晚点再试）` : s.name)) };
}
