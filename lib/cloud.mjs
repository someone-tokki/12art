// 库里没有的内容，到公开资料里交叉查找，合并成一条，再整理成图谱里的节点。浏览器和 Node 都能用。
// 能找艺术家、流派、作品、艺术主张、城市和美术馆。
// 本站自带：data/museums.json（M+、MoMA、Tate）。联网：Wikidata、中文维基百科，以及 sources.mjs 里的一组美术馆和图书馆。
// 只有用户主动点“扩大搜索”时才会发出请求，请求里只有搜索的名字（以及在美术馆资料里对上的同一个人的外文名）。
import { estimate } from "./estimate.mjs";
import { askSources, json } from "./sources.mjs";
import { closeness, plain, spellings, splitMaker } from "./search.mjs";
import { chinese as nameZh, english as inEnglish, tr, tx } from "./lang.mjs";

const API = "https://www.wikidata.org/w/api.php";
const LOCAL = "art-graph-extra";
const get = (params) => json(`${API}?${new URLSearchParams({ ...params, format: "json", origin: "*" })}`);

const kept = new Map();
/** 本站 data/ 里的文件，用到时才加载一次 */
const own = (name) => {
  if (!kept.has(name)) kept.set(name, (async () => {
    const url = new URL(`../data/${name}.json`, import.meta.url);
    if (url.protocol === "file:") return JSON.parse((await import("node:fs")).readFileSync(url));
    const r = await fetch(url); if (!r.ok) throw new Error(`${name} 加载失败`); return r.json();
  })().catch((e) => { kept.delete(name); throw e; }));
  return kept.get(name);
};
export const museums = () => own("museums");
// M+ 的网址由英文名拼成，非英文字母会被去掉
const slug = (s) => (s ?? "").toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-");
export const mplusMaker = (e) => `https://www.mplus.org.hk/sc/collection/makers/${slug(e.nameEn)}/`;
export const mplusWork = (title, number, maker) => (slug(title) ? `https://www.mplus.org.hk/sc/collection/objects/${slug(title)}-${number.replace(/[^0-9a-z]/gi, "").toLowerCase()}/` : mplusMaker(maker));

// 职业编号 → 用来估算的文字 / 图谱里的“兼任”名称
const OCCUPATION = { Q1028181: "画家", Q1281618: "雕塑", Q483501: "", Q3391743: "", Q33231: "摄影", Q11569986: "版画", Q644687: "插画", Q1925963: "版画", Q3303330: "书法", Q18074503: "装置", Q10774753: "行为艺术", Q18216771: "录像", Q627325: "设计", Q1114448: "漫画", Q191633: "漫画", Q3501317: "时装", Q5322166: "设计", Q42973: "建筑", Q2526255: "电影", Q15296811: "绘画", Q10862983: "版画", Q20857490: "绘画", Q21550489: "观念", Q1414443: "电影" };
const JOBS = { 作家: "Q36180 Q49757 Q6625963 Q214917", 音乐家: "Q639669 Q36834 Q177220 Q488205", 导演: "Q2526255 Q1414443", 建筑师: "Q42973", 设计师: "Q5322166 Q627325 Q3501317", 演员: "Q33999 Q10800557", 编舞家: "Q2490358", 哲学家: "Q4964182", 科学家: "Q901" };
// 国籍 → 图谱里的地区
const AREAS = {
  "east-asia": "Q148 Q8733 Q13426199 Q865 Q17 Q884 Q8646 Q188712 Chinese Japanese Taiwanese Korean Hong Macau Mongolian",
  europe: "Q142 Q183 Q145 Q38 Q29 Q55 Q31 Q39 Q40 Q159 Q15180 Q36 Q34 Q20 Q35 Q33 Q45 Q41 Q27 Q213 Q28 Q212 Q218 French German British Scottish English Italian Spanish Dutch Belgian Swiss Austrian Russian Polish Swedish Norwegian Danish Finnish Portuguese Greek Irish Czech Hungarian Ukrainian Romanian Bulgarian Croatian Serbian Slovak Slovenian Latvian Lithuanian Estonian Icelandic Kingdom France Italia Deutschland Ireland España Nederland België Schweiz Österreich Polska Rossiya",
  americas: "Q30 Q16 Q96 Q155 Q414 Q241 Q298 Q739 Q419 Q717 Q77 American Canadian Mexican Brazilian Argentine Argentinian Cuban Chilean Colombian Peruvian Venezuelan Uruguayan Paraguayan Guatemalan Ecuadorian Bolivian Haitian Puerto States Canada",
  other: "Q668 Q252 Q869 Q881 Q928 Q334 Indian Indonesian Thai Vietnamese Filipino Singaporean Malaysian Australian Zealander Zealand Iranian Turkish Egyptian Nigerian Israeli Lebanese Pakistani Bangladeshi Ghanaian Cambodian Burmese Lankan Moroccan Algerian Tunisian Senegalese Kenyan Congolese Ethiopian Sudanese Iraqi Syrian Palestinian Kazakhstani Australia",
};
const AREA = new Map(Object.entries(AREAS).flatMap(([area, words]) => words.split(" ").map((w) => [w, area])));
const areaOf = (...words) => words.flatMap((w) => (w ?? "").split(/[\s,()\-]+/)).map((w) => AREA.get(w)).find(Boolean);

const claim = (entity, property) => (entity?.claims?.[property] ?? []).filter((c) => c.rank !== "deprecated" && c.mainsnak.datavalue).sort((a, b) => (b.rank === "preferred") - (a.rank === "preferred")).map((c) => c.mainsnak.datavalue.value);
const refs = (entity, property) => claim(entity, property).map((v) => v.id);
const label = (entity, ...langs) => langs.map((l) => entity?.labels?.[l]?.value).find(Boolean);
const year = (entity, property) => { const v = claim(entity, property)[0]; if (!v || v.precision < 9) return null; const y = parseInt(v.time, 10); return Number.isFinite(y) ? y : null; };
// 外文名不管姓在前还是名在前
const words = (s) => ((s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g) ?? []).sort().join(" ");
const han = (s) => /[\u4e00-\u9fff]/.test(s ?? "");
// 书名、作者里有没有提到这个名字。外文要整词相连，姓名可以颠倒；找人时还要大写开头，免得把拼音“shen xin”（身心）当成沈莘
function mentions(text, name, person) {
  if (han(name)) return plain(text).includes(plain(name));
  const split = (s) => (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [], low = (list) => list.join(" ").toLowerCase();
  const all = split(text), want = split(name), n = want.length, orders = new Set(want.map((_, i) => low([...want.slice(i), ...want.slice(0, i)])));
  return n > 0 && all.some((_, i) => { const part = all.slice(i, i + n); return part.length === n && orders.has(low(part)) && (!person || part.every((w, k) => w[0] !== w[0].toLowerCase() || want.includes(w))); });
}

// 三家美术馆的条目统一成一种样子
const shape = {
  mplus: (e) => ({ names: [e.name, e.tw, ...[e.name, e.tw].flatMap((n) => (n ?? "").split(/[（）()]/).slice(0, -1))].filter(Boolean), en: e.nameEn, born: e.born, died: e.died, mplus: e }),
  moma: ([id, en, nation, born, died]) => ({ names: [], en, born, died, moma: { id, nation } }),
  tate: ([id, en, place, born, died, page]) => ({ names: [], en, born, died, tate: { id, place, page } }),
  // 下面两家在 data/museums-more.json，作品跟着人一起带出来
  ntmofa: ([name, tw, , works]) => ({ names: [name, tw].filter(Boolean), born: null, died: null, seen: "国立台湾美术馆", nation: "Taiwanese", kinds: [...new Set(works.map((w) => w[2]))],
    held: works.map(([title, year, , id]) => ({ title, maker: "", makerHan: name, year, url: `https://collections.culture.tw/Object.aspx?SYSUID=12&RNO=${btoa(id).replace(/=+$/, "")}`, site: "国立台湾美术馆" })) }),
  whitney: ([id, en, born, died, , works]) => ({ names: [], en, born, died, whitney: id, seen: "惠特尼美术馆", nation: "American", kinds: [...new Set(works.map((w) => w[2]).filter(Boolean))],
    held: works.map(([title, year, , work]) => ({ title, maker: en, year, url: `https://whitney.org/collection/works/${work}`, site: "惠特尼美术馆" })) }),
};
// 名字相同，年份不冲突，才当作同一个人；外文名相同还要两边都有出生年，免得把同名的人合在一起
const agree = (a, b) => !a.born || !b.born || Math.abs(a.born - b.born) <= 1;
const samePerson = (a, b) => agree(a, b) && (a.names.some((n) => han(n) && b.names.includes(n)) || !!(a.born && b.born && words(a.en) && words(a.en) === words(b.en)));
const join = (a, b) => ({ ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v != null)), names: [...new Set([...a.names, ...b.names])], ...(a.held && b.held ? { held: [...a.held, ...b.held] } : {}) });

const inMuseums = (data, test) => ["mplus", "moma", "tate", "ntmofa", "whitney"].flatMap((k) => (data[k] ?? []).map(shape[k]).filter(test));
const merge = (list) => list.reduce((out, p) => { const i = out.findIndex((x) => samePerson(x, p)); if (i < 0) out.push(p); else out[i] = join(out[i], p); return out; }, []);

/* ---------- 联网的来源 ---------- */
const LANGS = "zh-cn|zh-hans|zh|zh-hant|zh-tw|zh-hk|en|mul";
const zhName = (e) => label(e, "zh-cn", "zh-hans", "zh", "zh-hant", "zh-tw", "zh-hk")?.replace(/\s*[（(].*[）)]$/, "");
async function entitiesOf(ids, props = "claims|labels|descriptions|aliases|sitelinks") {
  if (!ids.length) return [];
  const { entities } = await get({ action: "wbgetentities", ids: ids.slice(0, 45).join("|"), props, languages: LANGS, languagefallback: 1, sitefilter: "enwiki" });
  return Object.values(entities);
}
const wikidataSearch = async (name) => ((await get({ action: "wbsearchentities", search: name, language: han(name) ? "zh" : "en", uselang: "zh-cn", limit: 10 })).search ?? []).map((x) => x.id);
// 维基百科能按别名、译名和正文找到条目，再对应到 Wikidata。英文页面里搜外文名时问英文维基，其余问中文维基
const wikipediaFor = (name) => (inEnglish && !han(name) ? ["en", "英文维基百科"] : ["zh", "中文维基百科"]);
async function wikipediaSearch(name, named) {
  const r = await json(`https://${wikipediaFor(name)[0]}.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", generator: "search", gsrsearch: name, gsrlimit: 5, prop: "pageprops", ppprop: "wikibase_item", format: "json", origin: "*" })}`);
  const pages = Object.values(r.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  // 第一条如果字数相同、多数字也相同，就是繁简写法不同的同一个名字（蒸汽波、蒸氣波）
  const [top] = pages, title = top?.title.replace(/\s*[（(].*/, "") ?? "", alike = [...title].filter((c, i) => c === name[i]).length;
  if (top?.pageprops && (han(name) ? title.length === name.length && alike >= title.length * 0.6 : plain(title) === plain(name))) named.add(top.pageprops.wikibase_item);
  return pages.map((p) => p.pageprops?.wikibase_item).filter(Boolean);
}
// ULAN 的查找结果没有生卒年，也混有机构：只有别处都没有时，才取详细资料确认是人
async function gettyPerson(p) {
  const d = await json(`https://vocab.getty.edu/ulan/${p.ulan}.json`);
  if (d.type !== "Person") return null;
  const at = (x) => parseInt(x?.timespan?.begin_of_the_begin, 10) || null;
  return { ...p, born: at(d.born), died: at(d.died) > 2030 ? null : at(d.died) };
}
const asPerson = (e) => {
  const clean = (t) => t?.replace(/\s*[（(].*[）)]$/, ""), names = [label(e, "zh-cn", "zh-hans", "zh"), label(e, "zh-hant", "zh-tw", "zh-hk"), ...Object.values(e.aliases ?? {}).flat().map((a) => a.value)].map(clean).filter(Boolean);
  return { names: [...new Set(names)], en: label(e, "en", "mul"), born: year(e, "P569"), died: year(e, "P570"), entity: e };
};
// 按“属于哪一类”的英文名判断类型。顺序有关：先具体后宽泛
const KINDS = [
  ["movement", /art movement|artistic movement|art style|style of|architectural style|architectural movement|art group|artist collective|art genre|artist group|school of|design movement|cultural movement|avant-garde|painting style|internet aesthetic|subculture|art technique|artistic technique|music genre/i],
  ["place", /museum|art gallery|gallery|art centre|art center|cultural institution|kunsthalle/i],
  ["work", /painting|sculpture|artwork|work of art|installation|photograph|print|drawing|film|mural|statue|building|house|series|scroll|calligraph|monument|fresco|altarpiece|anime|manga/i],
  ["city", /\bcity\b|metropolis|\btown\b|municipality|capital|commune/i],
  ["idea", /concept|theory|aesthetic|manifesto|philosoph|principle|doctrine|terminology/i],
];
// 类别编号 → 英文名，查过的不再查。常见的先写在这里（2026-12-25 在 Wikidata 核对），多数搜索能少问一次维基
const classes = new Map(`Q3305213=painting; Q860861=sculpture; Q968159=art movement; Q4502142=visual artwork; Q838948=work of art; Q11060274=print; Q93184=drawing; Q125191=photograph; Q11424=film; Q33506=museum; Q207694=art museum; Q1007870=art gallery; Q515=city; Q1549591=big city; Q1792644=art style; Q32880=architectural style; Q179700=statue; Q20437094=installation artwork; Q4167410=disambiguation page; Q101352=family name; Q202444=given name; Q1093829=city in the United States; Q16970=church building; Q41176=building; Q483453=fountain; Q219423=mural; Q17514=graffiti; Q151885=concept; Q3326717=literary movement; Q15709879=artwork series; Q196600=media franchise; Q1400264=artist collective; Q4176708=soundtrack album; Q207628=composed musical work; Q482994=album; Q134556=single; Q7366=song; Q571=book; Q7725634=literary work; Q13442814=scholarly article; Q4830453=business; Q12308941=male given name; Q11879590=female given name; Q3409032=unisex given name`.split("; ").map((s) => s.split("=")));
const NOT_ART = /article|bomb|attack|battle|war|government|election|football|disambiguation|family name|given name|company|music video|album|single|station|disease|species/i;
const TYPE_NAME = { artist: tx`艺术家`, movement: tx`流派`, work: tx`作品`, idea: tx`艺术主张`, city: tx`城市`, place: tx`美术馆与收藏地` };
// 有的人职业只写了“诗人”，说明里才写着是艺术家；唱片艺人、化妆师、武术家不算
const isArtist = (e) => refs(e, "P106").some((o) => o in OCCUPATION) || /\b(artist|painter|sculptor|photographer|printmaker|illustrator)\b|艺术家|藝術家|画家|畫家|雕塑家|摄影师|攝影師/i.test(Object.values(e.descriptions ?? {}).map((d) => d.value).join(" ").replace(/\b(recording|make-?up|martial|voice|effects|music|musical|hip[- ]hop|tattoo|pickup|escape) artists?\b/gi, ""));
const makerOf = (e) => ["P170", "P84", "P57", "P287"].flatMap((p) => refs(e, p))[0];

const idOf = (p) => p.entity?.id ?? (p.mplus ? `mplus-${p.mplus.id}` : p.moma ? `moma-${p.moma.id}` : p.tate ? `tate-${p.tate.id}` : p.aic ? `aic-${p.aic}` : p.cma ? `cma-${p.cma.id}` : p.ulan ? `ulan-${p.ulan}` : `web-${slug(p.en) || plain(p.names[0])}`);

/**
 * 按名字在几个来源里交叉查找，同一个人合并成一条。types 可以只要其中几类。
 * nodes 是图谱里已有的节点，用来认出“徐冰 引力剧场”里的作者。
 * 返回候选：{ id, type, typeName, name, about, … }。另带 asked（问了几个来源）、missed（没连上的来源名）、materials（书、展览、影像，只给链接）。
 */
export async function findEntries(name, types = Object.keys(TYPE_NAME), nodes = []) {
  const aliases = nodes.length ? await own("aliases").catch(() => ({})) : {};
  const split = types.includes("work") ? splitMaker(name, nodes.filter((n) => n.type === "artist").map((n) => [n, plain(nameZh(n)), plain(n.nameEn), [], spellings(n, aliases[n.id])])) : null;
  if (split) name = split.title;
  const q = plain(name), w = words(name), data = { ...await museums(), ...await own("museums-more").catch(() => ({})) }, want = new Set(types);
  const fits = (s) => { const p = plain(s); return !!p && (han(q) ? p.includes(q) : p === q || (q.length > 3 && p.includes(q))); };
  const hit = (p) => p.names.some(fits) || fits(p.en) || (!!w && !han(q) && words(p.en) === w);
  let people = merge(inMuseums(data, hit)), busy = false; const missed = [];
  const named = new Set(); // Wikidata 按名字查到的：它会对照繁简和别名，不用再比一次
  // 有外文名就马上去问各馆；只有中文名时，等维基查到外文名再问
  const others = han(name) ? people.slice(0, 2).map((p) => p.en).filter((en) => en && !han(en)) : [], first = split && han(name) ? split.maker.nameEn : han(name) ? others[0] : name;
  const early = first ? askSources({ term: first, han: han(name) ? name : "" }) : null;
  const wiki = await Promise.allSettled([
    wikidataSearch(name).then((list) => { for (const id of list) named.add(id); return list; }), wikipediaSearch(name, named), ...others.slice(0, 1).map(wikidataSearch)]);
  wiki.forEach((r, i) => { if (r.status === "rejected") { missed.push(i === 1 ? wikipediaFor(name)[1] : "Wikidata"); busy ||= !!r.reason?.busy; } });
  const ids = wiki.flatMap((r) => (r.status === "fulfilled" ? r.value : []));

  // 本站收着的作品名：M+ 的藏品，和 data/works/ 里的更多作品
  const near = [];
  if (want.has("work") && q.length > 1) {
    const how = (...titles) => Math.min(...titles.map((t) => closeness(q, plain(t)))), mine = (id) => !split || id === split.maker.id, byId = new Map(nodes.map((n) => [n.id, n]));
    for (const e of data.mplus) if (mine(e.node)) for (const [zh, en, y, , number] of e.works) { const d = how(zh, en); if (d < 9) near.push([d, { title: zh, en, maker: e.nameEn, makerName: e.name, makerId: e.node, person: e.node ? null : shape.mplus(e), year: y, mplus: number, url: mplusWork(en, number, e), site: "M+" }]); }
    if (!split) for (const row of data.ntmofa ?? []) for (const [k, w] of row[3].entries()) { const d = how(w[0]); if (d < 9) { const person = shape.ntmofa(row); near.push([d, { ...person.held[k], makerName: row[0], person }]); } }
    for (const [a, i, title, en] of await own("works-index").catch(() => [])) if (mine(`a:${a}`)) { const d = how(title, en); if (d < 9) near.push([d, { title, en, makerId: `a:${a}`, makerName: byId.get(`a:${a}`)?.name, file: a, at: i }]); }
    near.sort((a, b) => a[0] - b[0]);
  }

  const things = [];
  try {
    const entities = await entitiesOf([...new Set(ids)]);
    // 人不用查类别。类别名没查到时，已经查到的人照样留着
    const unknown = [...new Set(entities.map((e) => refs(e, "P31")).filter((k) => !k.includes("Q5")).flat())].filter((c) => !classes.has(c));
    if (Object.keys(TYPE_NAME).some((t) => t !== "artist" && want.has(t))) try { for (const c of await entitiesOf(unknown, "labels")) classes.set(c.id, label(c, "en", "mul") ?? ""); } catch (error) { missed.push("Wikidata"); busy ||= !!error.busy; }
    for (const e of entities) {
      if (refs(e, "P31").includes("Q5")) {
        if (!isArtist(e)) continue;
        const p = asPerson(e), i = people.findIndex((x) => samePerson(x, p));
        if (i >= 0) { people[i] = join(people[i], p); continue; }
        // 用外文名或正文附带查到、又对不上的，不是要找的人
        if (!hit(p) && !named.has(e.id)) continue;
        const more = merge(inMuseums(data, (x) => samePerson(x, p)));
        people.push(more.length ? join(p, more[0]) : p);
        continue;
      }
      const text = refs(e, "P31").map((c) => classes.get(c)).filter((t) => t && !NOT_ART.test(t)), type = KINDS.find(([, test]) => text.some((t) => test.test(t)))?.[0], names = asPerson(e);
      if (!type || !want.has(type) || !(named.has(e.id) || names.names.some(fits) || fits(names.en)) || (type === "work" && !makerOf(e))) continue;
      things.push({ type, entity: e, id: e.id, name: zhName(e) ?? names.en ?? e.id, names: names.names, en: names.en });
    }
  } catch (error) { missed.push("Wikidata"); busy ||= !!error.busy; }

  // 各馆的结果：人并到同一条；作品记到作者名下；书和展览另列
  const latin = first ?? people[0]?.en ?? things[0]?.en, answer = await (early ?? askSources({ term: latin ?? name, han: han(name) ? name : "" }));
  missed.push(...answer.failed);
  const isMaker = (p, x) => (!!words(p.en) && words(p.en) === words(x.maker)) || (!!x.makerHan && p.names.includes(x.makerHan));
  for (const x of answer.items.filter((i) => i.kind === "person")) {
    const { ref, nation, ...rest } = x, p = { ...rest, ...ref, ...(ref.cma ? { cma: { id: ref.cma, nation } } : {}) }, i = people.findIndex((y) => samePerson(y, p) || (p.ulan && words(y.en) === words(p.en)));
    if (i >= 0) people[i] = join(people[i], p); else if (!split && (words(p.en) === words(latin) || (!p.ulan && hit(p)))) people.push(p);
  }
  const pieces = answer.items.filter((i) => i.kind === "work");
  for (const x of pieces) {
    let p = people.find((y) => isMaker(y, x) && agree(y, x));
    // 只有某家馆收了作品、别处都没有的人，也算找到
    if (!p && !split && ((!!words(latin) && words(x.maker) === words(latin)) || (x.makerHan && x.makerHan === name))) people.push(p = { names: x.makerHan ? [x.makerHan] : [], en: x.maker || undefined, born: x.born ?? null, died: x.died ?? null, seen: x.site });
    if (p) (p.held ??= []).push(x);
  }
  // 只在 ULAN 里有的
  for (const p of people.filter((x) => x.ulan && !x.entity && !x.mplus && !x.moma && !x.tate && !x.aic && !x.cma && !x.held).slice(0, 2)) { const full = await gettyPerson(p).catch(() => null); if (full) people[people.indexOf(p)] = full; else people.splice(people.indexOf(p), 1); }
  const about = [latin, name].filter((t) => plain(t).length > 1), materials = answer.items.filter((i, at, all) => i.kind === "material" && all.findIndex((o) => o.kind === "material" && plain(o.title) === plain(i.title)) === at && about.some((t) => mentions(i.title, t, people.length > 0) || mentions(i.by, t, people.length > 0)));
  if (!answer.ok.length && !people.length && !things.length && !near.length) throw Object.assign(new Error("连不上"), { busy });

  const exact = (p) => +(p.id === [...named][0] || [p.name, p.en, p.title, ...(p.names ?? [])].some((n) => n && plain(n) === q) || (!!w && words(p.en) === w));
  const richness = (p) => !!p.entity + !!p.mplus * 2 + ["moma", "tate", "aic", "cma", "ulan"].filter((k) => p[k]).length;
  const span = (p) => [p.born, p.died].filter(Boolean).join("–"), says = (e) => { const d = e?.descriptions; if (inEnglish) return d?.en?.value; return d?.["zh-cn"]?.value ?? d?.zh?.value ?? d?.en?.value; };
  people = want.has("artist") ? people.sort((a, b) => exact(b) - exact(a) || richness(b) - richness(a)).map((p) => ({
    ...p, type: "artist", id: idOf(p),
    name: p.names.find(han) ?? p.en ?? p.names[0], about: [(inEnglish || han(says(p.entity)) || !p.mplus ? says(p.entity) : null) ?? ([p.mplus?.from, p.mplus?.works[0]?.[3]].filter(Boolean).map(tr).join(tx`，`) || p.moma?.nation || p.cma?.nation || p.tate?.place || (p.seen && tx`${tr(p.seen)}收有作品`)), span(p), p.held?.length > 1 && tx`各馆作品 ${p.held.length} 件`].filter(Boolean).join(tx`，`),
  })) : [];
  const works = (want.has("work") ? pieces : []).filter((x) => fits(x.title) || (split && isMaker({ en: split.maker.nameEn, names: [nameZh(split.maker)] }, x) && closeness(q, plain(x.title)) < 9)).slice(0, 6).map((x) => ({ ...x, type: "work", id: x.url, name: x.title, about: [x.maker || x.makerHan, x.year, tr(x.site)].filter(Boolean).join(tx`，`) }));
  for (const [, x] of near.slice(0, 6)) {
    if (x.at < 0) { const n = nodes.find((m) => m.id === x.makerId); if (!n) continue; Object.assign(x, { url: `https://zh.wikipedia.org/wiki/${encodeURIComponent((n.zhwiki ?? nameZh(n)).replaceAll(" ", "_"))}#${encodeURIComponent(x.title)}`, site: "中文维基百科" }); }
    else if (x.file) { const w = (await own(`works/${x.file}`))[x.at]; Object.assign(x, { year: w.year, url: w.url, site: w.site ?? (["MoMA", "Tate"].includes(w.place) ? w.place : "Wikidata"), image: w.image, hash: w.hash, size: w.size, credit: w.credit }); }
    if (!works.some((w) => w.url === x.url)) works.unshift({ ...x, type: "work", id: x.url, name: x.title, about: [x.makerName ?? x.maker, x.year, tr(x.site)].filter(Boolean).join(tx`，`) });
  }
  const all = [...people, ...things.map((t) => ({ ...t, about: says(t.entity) ?? "" })), ...works].map((c) => ({ ...c, typeName: TYPE_NAME[c.type] }));
  // 几家轮流排，免得书多的那家占满
  const count = {}, turns = materials.map((m) => [count[m.site] = (count[m.site] ?? 0) + 1, m]).sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  return Object.assign(all.sort((a, b) => exact(b) - exact(a)).slice(0, 12), { missed: [...new Set(missed)], asked: answer.ok.length + answer.failed.length + 5, materials: turns.slice(0, 6), busy });
}
/** 只找艺术家 */
export const findPeople = (name) => findEntries(name, ["artist"]);

/**
 * 把候选整理成节点和关系。审美数值：写明了流派的取流派平均值，没有就按线索估算（estimate），都标 estimated。
 * 线索实在太少时没有数值，只能浏览。
 */
// 英文介绍跟着条目一起存下来，之后切换语言也有得用
const SITE_EN = { 国立台湾美术馆: "the National Taiwan Museum of Fine Arts", 惠特尼美术馆: "the Whitney Museum", 芝加哥艺术博物馆: "the Art Institute of Chicago", 克利夫兰美术馆: "the Cleveland Museum of Art", 大都会艺术博物馆: "the Met", "V&A 博物馆": "the V&A", 明尼阿波利斯美术馆: "the Minneapolis Institute of Art", 普林斯顿大学美术馆: "the Princeton University Art Museum", 澳大利亚动态影像中心: "ACMI", 荷兰国立博物馆: "the Rijksmuseum", 巴西博物馆联合目录: "Brazilian museums", 史密森尼学会: "the Smithsonian" };
const enSaid = (e) => { const s = e?.descriptions?.en?.value.replace(/\s*\([^()]*\d{3,4}[^()]*\)/g, "").trim(); return s ? s[0].toUpperCase() + s.slice(1) : undefined; };
function personNode(person, nodes, graphEdges) {
  const { entity: e, mplus, moma, tate } = person, byWikidata = new Map(nodes.filter((n) => n.wikidata).flatMap((n) => [n.wikidata, ...(n.wikidataAlso ?? [])].map((q) => [q, n])));
  const known = (e && byWikidata.get(e.id)) ?? nodes.find((n) => n.type === "artist" && ((mplus && (n.id === mplus.node || n.mplus === mplus.id)) || n.id === `a:${person.id}` || samePerson({ names: [nameZh(n)], en: n.nameEn, born: n.born }, person) && person.born && n.born));
  // 以前补进来却没有数值的，按新线索重新整理一遍
  if (known && (known.vector || !known.estimated)) return { node: known, edges: [], existing: true };
  const movements = [...new Set(refs(e, "P135").map((q) => byWikidata.get(q)).filter((n) => n?.type === "movement"))];
  const id = `a:${person.id}`, jobs = refs(e, "P106"), said = e?.descriptions?.["zh-cn"]?.value;
  const kinds = [...new Set((mplus?.works ?? []).map((w) => w[3]).filter(Boolean))].slice(0, 3);
  const also = new Set(Object.entries(JOBS).filter(([, q]) => q.split(" ").some((x) => jobs.includes(x))).map(([k]) => k));
  const node = {
    id, type: "artist", name: person.name, nameEn: person.en ?? person.name, born: person.born ?? null, died: person.died ?? null,
    note: han(said) ? said.replace(/\s*[（(][^（）()]*\d{3,4}[^（）()]*[）)]/g, "") : mplus ? `${mplus.from ? `${mplus.from}艺术家，` : ""}M+ 收藏了${kinds.length ? `其${kinds.join("、")}` : "其作品"}` : person.seen && !e ? `${person.seen}收藏了${person.kinds?.length ? `其${person.kinds.slice(0, 3).join("、")}` : "其作品"}` : undefined,
    also: [...also], wikidata: e?.id, wiki: e?.sitelinks?.enwiki?.title, mplus: mplus?.id, moma: moma?.id ?? (+claim(e, "P2174")[0] || undefined), tate: tate?.page, ulan: person.ulan, estimated: true,
  };
  if (!node.also.length) delete node.also;
  const noteEn = enSaid(e) ?? (mplus || (person.seen && !e) ? `In the collection of ${mplus ? "M+" : SITE_EN[person.seen] ?? person.seen}` : undefined);
  if (noteEn) node.en = { note: noteEn };
  for (const k of Object.keys(node)) if (node[k] === undefined) delete node[k];

  const edges = movements.map((m) => ({ from: id, to: m.id, type: "member", origin: "wikidata" }));
  const link = (property, type, want, flip) => { for (const q of new Set(refs(e, property))) { const n = byWikidata.get(q); if (n?.type === want) edges.push({ ...(flip ? { from: n.id, to: id } : { from: id, to: n.id }), type, origin: "wikidata" }); } };
  if (e) { link("P1066", "student", "artist"); link("P802", "student", "artist", true); link("P737", "influenced", "artist"); link("P937", "lived", "city"); link("P551", "lived", "city"); link("P19", "born", "city"); }

  if (movements.length) node.vector = Object.fromEntries(Object.keys(movements[0].vector).map((k) => [k, Math.round(movements.reduce((s, m) => s + m.vector[k], 0) / movements.length)]));
  else {
    const cities = edges.filter((x) => x.type === "lived" || x.type === "born").map((x) => nodes.find((n) => n.id === x.to)?.area);
    const text = [...jobs.map((j) => OCCUPATION[j]), e?.descriptions?.en?.value, said, ...(mplus?.kinds ?? []), ...(mplus?.roles ?? []), ...(person.kinds ?? [])].filter(Boolean).join(" ");
    guess(node, edges, { text, area: areaOf(mplus?.nation, moma?.nation, person.cma?.nation, person.nation, ...refs(e, "P27"), tate?.place) ?? cities.find((a) => a && a !== "global"), near: edges.filter((x) => x.from === id && ["student", "influenced"].includes(x.type)).map((x) => x.to) }, nodes, graphEdges);
  }
  const seen = new Set();
  return { node, edges: edges.filter((x) => { const k = `${x.from}${x.to}${x.type}`; return !seen.has(k) && seen.add(k); }) };
}
/**
 * 把任何一类候选整理成节点和关系：{ node, edges, more, existing }。
 * more 是要一起加进来的节点，比如作品的作者还不在图谱里时，作者也会补进来。
 */
export async function toNode(found, nodes, graphEdges) {
  if (!found.type || found.type === "artist") {
    const made = personNode(found, nodes, graphEdges); if (made.existing) return { more: [], ...made };
    // 各馆收的作品一起带进来，同名的只留一件
    const seen = new Set(), more = [];
    for (const w of found.held ?? []) { const k = plain(w.title); if (seen.has(k) || more.length >= 12) continue; seen.add(k); more.push({ id: `w:${w.url.replace(/^https?:\/\//, "").replace(/\W+/g, "-")}`, type: "work", name: w.title, nameEn: w.title, ...(w.year ? { year: w.year } : {}), url: w.url, site: w.site, added: true }); }
    return { ...made, more, edges: [...made.edges, ...more.map((w) => ({ from: made.node.id, to: w.id, type: "created", origin: "web" }))] };
  }
  const { entity: e, type } = found, byWikidata = (q) => nodes.find((n) => q && (n.wikidata === q || n.wikidataAlso?.includes(q)));
  const known = byWikidata(e?.id) ?? nodes.find((n) => n.type === type && (nameZh(n) === found.name || (found.en && plain(n.nameEn) === plain(found.en))) && type !== "work");
  if (known) return { node: known, edges: [], more: [], existing: true };
  const said = e?.descriptions?.["zh-cn"]?.value ?? e?.descriptions?.zh?.value, english = e?.descriptions?.en?.value, countries = refs(e, "P17").concat(refs(e, "P495"));
  const node = { id: "", type, name: found.name, nameEn: found.en ?? found.title ?? found.name, wikidata: e?.id, wiki: e?.sitelinks?.enwiki?.title, added: true }, edges = [], more = [];
  const tie = (to, kind, back) => { if (to) edges.push({ ...(back ? { from: to.id, to: node.id } : { from: node.id, to: to.id }), type: kind, origin: "wikidata" }); };
  const about = said ?? english, near = () => areaOf(...countries, english);
  if (type === "work") {
    node.id = `w:${e?.id ?? found.url.replace(/^https?:\/\//, "").replace(/\W+/g, "-")}`;
    node.year = found.year ?? year(e, "P571") ?? year(e, "P577") ?? year(e, "P1619") ?? undefined;
    if (found.url) { node.url = found.url; node.site = found.site; }
    for (const k of ["mplus", "image", "hash", "size", "credit"]) if (found[k]) node[k] = found[k];
    let maker = (found.makerId && nodes.find((n) => n.id === found.makerId)) ?? byWikidata(makerOf(e)) ?? nodes.find((n) => n.type === "artist" && ((found.maker && words(n.nameEn) === words(found.maker)) || (found.makerHan && nameZh(n) === found.makerHan)));
    if (!maker) {
      const person = e ? (await entitiesOf([makerOf(e)])).map(asPerson)[0] : found.person ? { ...found.person, id: idOf(found.person) } : (await findPeople(found.maker || found.makerHan))[0];
      if (!person) return { error: tx`没有查到这件作品的作者` };
      const made = personNode({ ...person, id: person.id ?? person.entity.id, name: person.name ?? person.names.find(han) ?? person.en }, nodes, graphEdges);
      maker = made.node; if (!made.existing) { more.push(maker); edges.push(...made.edges); }
    }
    tie(maker, "created", true);
    for (const q of refs(e, "P195")) if (byWikidata(q)?.type === "place") tie(byWikidata(q), "housed");
  } else if (type === "city") {
    node.id = `c:${e.id}`; node.area = near() ?? "other"; node.note = (about ?? "").replace(/。$/, "");
  } else if (type === "place") {
    node.id = `p:${e.id}`; node.note = about;
    for (const q of refs(e, "P131")) if (byWikidata(q)?.type === "city") tie(byWikidata(q), "located");
  } else {
    const start = year(e, "P571") ?? year(e, "P580") ?? year(e, "P575");
    node.id = `${type === "movement" ? "m" : "i"}:${e.id}`;
    if (type === "movement") {
      Object.assign(node, { start: start ?? 1950, period: start ? `${start} 年起` : "年代不详", area: near() ?? "global", region: "", features: about ?? "" });
      const r = estimate({ id: node.id, born: start ? start - 35 : null }, { text: english ?? about, area: node.area === "global" ? undefined : node.area }, nodes, graphEdges);
      if (r) Object.assign(node, { vector: r.vector, estimated: true, basis: r.basis });
      for (const q of new Set([...refs(e, "P737"), ...refs(e, "P144")])) if (byWikidata(q)?.type === "movement") tie(byWikidata(q), "derived");
    } else {
      node.claim = about ?? ""; node.source = "Wikidata";
      for (const q of [...refs(e, "P61"), ...refs(e, "P50"), ...refs(e, "P170")]) if (byWikidata(q)?.type === "artist") tie(byWikidata(q), "proposed", true);
      for (const q of refs(e, "P135")) if (byWikidata(q)?.type === "movement") tie(byWikidata(q), "supports", true);
    }
  }
  const line = enSaid(e);
  if (type === "movement") node.en = { period: node.period === "年代不详" ? "dates unknown" : `from ${node.start}`, features: line ?? "", about: undefined };
  else if (type === "idea") node.en = { claim: line ?? "" };
  else if (type !== "work") node.en = { note: line ?? "" };
  for (const k of Object.keys(node)) if (node[k] === undefined) delete node[k];
  return { node, edges, more };
}

// 估算数值，并连到最相近的流派。origin 为 guess 的关系只是推测，页面上要说明
function guess(node, edges, clues, nodes, graphEdges) {
  const r = estimate(node, clues, nodes, graphEdges); if (!r) return;
  node.vector = r.vector; node.basis = r.basis;
  if (!edges.some((e) => e.type === "member" && e.from === node.id)) edges.push(...r.movements.map((to) => ({ from: node.id, to, type: "member", origin: "guess" })));
}

/* ---------- 浏览器：补进来的人存在本机 ---------- */
export function readExtra() { try { const v = JSON.parse(localStorage.getItem(LOCAL)); return v?.nodes ? v : { nodes: [], edges: [] }; } catch { return { nodes: [], edges: [] }; } }
export function saveExtra(node, edges, more = []) {
  const extra = readExtra(), fresh = [...more, node], ids = new Set(fresh.map((n) => n.id));
  extra.nodes = [...extra.nodes.filter((n) => !ids.has(n.id)), ...fresh];
  extra.edges = [...extra.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to)), ...edges];
  try { localStorage.setItem(LOCAL, JSON.stringify(extra)); } catch {}
}
/** 把本机补充的内容并进图谱。正式库里后来已经收录的会自动让位；以前补进来没有数值的，顺便估算 */
export function withExtra(graph) {
  const extra = readExtra(), taken = (k) => new Set(graph.nodes.map((n) => n[k]).filter(Boolean)), ids = taken("id"), wikidata = taken("wikidata"), mplus = taken("mplus");
  const nodes = extra.nodes.filter((n) => !ids.has(n.id) && !wikidata.has(n.wikidata) && !mplus.has(n.mplus)), all = new Set([...ids, ...nodes.map((n) => n.id)]), added = new Set(nodes.map((n) => n.id));
  const edges = extra.edges.filter((e) => all.has(e.from) && all.has(e.to) && (added.has(e.from) || added.has(e.to)));
  for (const n of nodes) if (n.type === "artist" && !n.vector) {
    const own = edges.filter((e) => e.from === n.id), area = own.filter((e) => ["lived", "born"].includes(e.type)).map((e) => graph.nodes.find((c) => c.id === e.to)?.area).find((a) => a && a !== "global");
    guess(n, edges, { text: [n.note, ...(n.also ?? [])].join(" "), area, near: own.filter((e) => ["student", "influenced"].includes(e.type)).map((e) => e.to) }, graph.nodes, graph.edges);
  }
  return { nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] };
}
