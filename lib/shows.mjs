// “近期展览”：用户点了才联网。每个网站一项，同时去查，某一个连不上不影响其他。
// 请求里只有日期，不带用户的得分或名字。只接允许网页直接读取（CORS）、不要密钥、公开提供接口的网站。
// 加一个新网站：在 SHOWS 里加一项 { name, find }。find 收到 { today, soon }（“2026-12-25”这样的日期），返回一串：
//   { title, text: 用来认艺术家的介绍（不会显示）, start, end, place: 馆名, city, area, url }
// city、area、url 不知道就不写；馆名在 data/venues.json 里的会自动补上。
import { askSources, json } from "./sources.mjs";
import { venueFinder, words } from "./museums.mjs";
import { similarity } from "./quiz.mjs";
import { chinese as nameZh } from "./lang.mjs";

const TIMEOUT = 20000, DAY = 86400000;
// 没有接口的亚洲美术馆不在这里，由 scripts/shows.mjs 定期读它们的网页，存进 data/shows.json
const get = (base, params) => json(`${base}?${new URLSearchParams(params)}`, TIMEOUT);
const bare = (s) => (s ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "’").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const day = (s) => (s ? String(s).slice(0, 10).replaceAll("/", "-") : null);
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** 只接受 http(s) 网址，别的一律不要 */
const web = (s) => (/^https?:\/\//i.test(s ?? "") ? s : undefined);

export const SHOWS = [
  // 它除了自己的展览，还登记了借展作品所到的各国美术馆，所以范围最广
  { name: "克利夫兰艺术博物馆", find: async ({ today }) => {
    const since = iso(new Date(Date.parse(today) - 730 * DAY));
    const ask = (limit) => get("https://openaccess-api.clevelandart.org/api/exhibitions/", { opened_after: since, limit });
    // 它会缓存回答；同一网址如果先被不是浏览器的程序请求过，缓存里就没有“允许网页读取”的标记。换个条数再试一次即可
    return (await ask(500).catch(() => ask(400 + Math.floor(Math.random() * 100)))).data.flatMap((x) => x.venues.map((v) => ({ title: x.title, start: day(v.start_date), end: day(v.end_date), place: v.name })));
  } },
  { name: "芝加哥艺术博物馆", find: async ({ today }) => (await get("https://api.artic.edu/api/v1/exhibitions/search", { limit: 100, fields: "title,short_description,aic_start_at,aic_end_at,web_url,status", "query[range][aic_end_at][gte]": today })).data
    .filter((x) => x.status !== "Closed").map((x) => ({ title: x.title, text: bare(x.short_description), start: day(x.aic_start_at), end: day(x.aic_end_at), place: "Art Institute of Chicago", url: web(x.web_url) })) },
  { name: "惠特尼美术馆", find: async () => (await json("https://whitney.org/api/exhibitions", TIMEOUT)).data.map(({ attributes: x }) => ({ title: x.title, text: bare(x.primary_text), start: day(x.start_time), end: day(x.end_time), place: "Whitney Museum of American Art", url: web(new URL(x.url, "https://whitney.org").href) })) },
  { name: "巴黎市开放数据", find: async ({ today, soon }) => (await get("https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/exports/json", { select: "title,url,lead_text,date_start,date_end,address_name", where: `date_end>="${today}" and date_start<="${soon}" and qfap_tags like "Expo"` }))
    // 同一个标签下还有讲座、工作坊和导览
    .filter((x) => !/(^|[:»«"] ?)(ateliers?|visites?|projection|conf[ée]rence|rencontre|stage|spectacle|concert|programme)\b/i.test(x.title) && !/le programme/i.test(x.title)).map((x) => ({ title: bare(x.title), text: bare(x.lead_text), start: day(x.date_start), end: day(x.date_end), place: x.address_name ?? "", city: "法国巴黎", area: "europe", url: web(x.url) })) },
  { name: "台湾文化部", find: async () => (await get("https://cloud.culture.tw/frontsite/trans/SearchShowAction.do", { method: "doFindTypeJ", category: 6 }))
    // 正好从元旦登记到年底的，几乎都是每年续登一次的常设陈列
    .filter((x) => !/常設|常態|導覽|工作坊|講座/.test(x.title) && !(/\/01\/01$/.test(x.startDate) && /\/12\/31$/.test(x.endDate))).map((x) => {
    const at = x.showInfo?.[0] ?? {}, unit = bare(x.showUnit).replace(/\([^)]*\)/g, ""), town = at.location?.match(/[\u3400-\u9fff]{2}(?=[市縣])/)?.[0].replace("臺", "台");
    // 地点有时只写“第3展覽廳”，这时用主办单位的名字
    const hosts = [at.locationName, unit.split(";")[0]].filter(Boolean), hall = hosts.find((s) => /館|院|中心|園區|基金會|畫廊|藝廊/.test(s)) ?? hosts[0];
    return { title: bare(x.title), text: `${unit} ${bare(x.descriptionFilterHtml)}`, start: day(x.startDate), end: day(x.endDate), place: hall ?? "", city: town ? `台湾${town}` : "台湾", area: "asia", url: web(x.sourceWebPromote) };
  }) },
];

/* ---------- 看一个展览和谁有关 ---------- */
// 展览标题里的流派。从上往下认，认出的词会先划掉，所以“后印象派”要写在“印象派”前面。文字都先经过 words()：没有重音，标点变空格
export const MOVEMENTS = [
  ["neo-impressionism", /neo impressionnis\w*|neo impressionis\w*|pointillis\w*|新印象派|点彩/], ["post-impressionism", /post impressionn?is\w*|后印象派/], ["abstract-expressionism", /abstract expressionis\w*|抽象表现主义/], ["neo-expressionism", /neo expressionis\w*|新表现主义/], ["neo-dada", /neo dada|新达达/],
  ["impressionism", /impressionn?is\w*|impresionis\w*|印象派/], ["expressionism", /expressionis\w*|表现主义/], ["surrealism", /surrealis\w*|超现实/], ["cubism", /cubis[mt]\w*|立体主义|立体派/], ["fauvism", /fauvis\w*|fauves|野兽派/], ["futurism", /futuris[mt]\w*|未来主义/], ["dada", /dada\w*|达达/],
  ["minimalism", /minimalis\w*|minimal art|极简/], ["pop-art", /pop art|波普/], ["conceptual-art", /conceptual art|art conceptuel|观念艺术/], ["bauhaus", /bauhaus|包豪斯/], ["constructivism", /constructivis\w*|构成主义/], ["arte-povera", /arte povera|贫穷艺术/], ["fluxus", /fluxus|激浪/], ["land-art", /land art|大地艺术/],
  ["art-nouveau", /art nouveau|jugendstil|新艺术运动/], ["art-deco", /art deco|装饰艺术风格/], ["arts-and-crafts", /arts and crafts|工艺美术运动/], ["art-brut", /art brut|outsider art|原生艺术/], ["pre-raphaelite", /pre raphaelite\w*|前拉斐尔|拉斐尔前派/], ["symbolism", /symbolis[mt]\w*|象征主义/], ["romanticism", /romanticis[mt]\w*|romantisme|浪漫主义/], ["neoclassicism", /neoclassic\w*|新古典/],
  ["rococo", /rococo|洛可可/], ["northern-renaissance", /northern renaissance|北方文艺复兴/], ["harlem-renaissance", /harlem renaissance/], ["renaissance", /renaissance|文艺复兴/], ["spanish-golden-age", /spanish golden age|siglo de oro/], ["dutch-golden-age", /dutch golden age/], ["baroque", /baroque|巴洛克/], ["byzantine", /byzantin\w*|拜占庭/], ["gothic", /gothic|gothique|哥特/],
  ["ukiyo-e", /ukiyo e?|estampes? japonaises?|shunga|浮世绘/], ["nanga", /nanga|bunjin/], ["literati-painting", /literati|文人画/], ["chinese-calligraphy", /chinese calligraphy|calligraphie chinoise|书法|书艺|墨迹/], ["shanghai-school", /海派/], ["lingnan-school", /岭南画派/], ["chinese-contemporary", /中国当代艺术|chinese contemporary/], ["nihonga", /nihonga|日本画/], ["zenga", /zenga|hakuin|禅画/], ["ink-painting", /ink painting|水墨|中国画|国画|山水/], ["dunhuang", /dunhuang|敦煌/], ["thangka", /thangka|唐卡/], ["mingei", /mingei|民艺/],
  ["mughal-miniature", /mughal|moghol\w*/], ["pahari", /pahari/], ["ancient-egyptian", /ancient egypt\w*|egypte antique|pharaon\w*|pharaohs?|古埃及|埃及之王/], ["classical-greek", /ancient greek|grece antique|古希腊/], ["roman-art", /ancient rom\w+|roman visual|rome antique|古罗马/],
  ["african-traditional", /african art|art africain|arts d afrique/], ["aboriginal-art", /aboriginal\w*|aborigene\w*/], ["inuit-art", /inuit/], ["northwest-coast", /northwest coast|nord ouest de l amerique/], ["islamic-calligraphy", /islamic (art|calligraphy)|islamic world|arts? de l islam|alhambra/],
  ["performance-art", /performance art|行为艺术/], ["video-art", /video art|art video|录像艺术/], ["installation-art", /installation art|装置艺术/], ["digital-art", /digital art|internet art|art numerique|数位艺术|数字艺术|数智艺术/], ["documentary-photography", /documentary photograph\w*|photojournalis\w*|纪实摄影/], ["contemporary-photography", /photograph\w*|photo|摄影|写真/], ["fashion-design", /fashion|haute couture|mode|时装/], ["comics-animation", /comics?|manga|anime|bande dessinee|漫画|动画/], ["modern-architecture", /architect\w*|建筑(师|展|艺术)/], ["modern-design", /design|设计/], ["taiwan-modern", /台湾(近代|美术)|日治时期美术/],
];
// 这几类只说明了门类，看不出具体风格，排名时要打折
const BROAD = new Set(["contemporary-photography", "fashion-design", "comics-animation", "modern-architecture", "modern-design", "chinese-calligraphy"].map((id) => `m:${id}`));
// 这些姓氏也是常用词、地名或太常见，只写姓时不认
const COMMON = new Set("andre david elder younger constable church cole wood close stella johns marc miller newman adams strand weston blake morris benton bellows cage roberts russell nolan samba bowie lynch davis burton carrey stallone nimoy mortensen hugo bing judd song wright zhou ping qiang yang liao chung chang choi husain osman abedin varma bose laurent sakamoto yamamoto tanaka uemura inoue mitchell castiglione goethe kafka tolkien carroll homer canal capa murillo west rousseau lennon mccartney abbasi seuss antonioni shevchenko serra angelico keeffe dyck potter".split(" "));
// 这几位通常只写一个名字，但它也是常见的名：后面紧跟着别的姓时，说的是另一个人（Raphaël Zarka）
const GIVEN = /(?<![\p{L}])(rapha[eë]l|michelangelo|arman|leonardo|baya)(?= (?!Sanzio|Buonarroti|da )\p{Lu}\p{Ll}+)/giu;
// 两个字的名字里，这些也是常用词
const WORDS = new Set("展望 向京 李成 文同 高翔 百水 如拙 巨然 关小 李山 李杰 赵赵 任航 王兵 博斯 米勒 列宾 米隆 奥兰 弘仁".split(" "));

/** 准备好名字表。han 是“繁简繁简…”的对照串，用来认台湾资料里的繁体名字 */
export function reader({ artists, movements, aliases = {}, han = "" }) {
  const simple = new Map([...`${han}臺台縣县園园東东`].reduce((rows, c, i, all) => (i % 2 ? rows : [...rows, [c, all[i + 1]]]), []));
  const simplify = (s) => (s ?? "").replace(/[\u3400-\u9fff]/g, (c) => simple.get(c) ?? c);
  const latin = new Map(), chinese = new Map(), own = new Set(artists.map((n) => nameZh(n).replace(/[·\s]/g, ""))), surnames = new Map();
  const put = (map, key, n) => { const old = map.get(key); if (!old || (n.known && !old.known)) map.set(key, n); };
  for (const n of artists) {
    for (const s of [n.nameEn, ...(aliases[n.id] ?? [])]) { const w = words(s).trim(); if (/^[a-z ]+$/.test(w) && (w.includes(" ") ? w.length >= 7 : s === n.nameEn && w.length >= 5)) put(latin, w, n); }
    for (const s of [nameZh(n), ...(aliases[n.id] ?? [])]) { const w = s.replace(/[·\s]/g, ""); if (/^[\u3400-\u9fff]+$/.test(w) && (w.length >= 3 || (s === nameZh(n) && n.known && !WORDS.has(w)))) put(chinese, w, n); }
    const last = words(n.nameEn).trim().split(" ");
    if (n.known && last.length > 1 && last.at(-1).length >= 4 && !COMMON.has(last.at(-1))) surnames.set(last.at(-1), surnames.has(last.at(-1)) ? null : n);
  }
  const longest = Math.max(1, ...[...latin.keys()].map((k) => k.split(" ").length));
  /** 找出文字里提到的人。长名字优先，认出后不再从里面拆短名字 */
  const people = (text, title) => {
    const found = new Set(), list = words(text.replace(GIVEN, "·").replace(/turner prize/gi, "")).trim().split(" ");
    for (let i = 0; i < list.length; i++) for (let size = Math.min(longest, list.length - i); size > 0; size--) {
      const w = list.slice(i, i + size).join(" "), n = latin.get(w) ?? (title && size === 1 ? surnames.get(w) : null);
      if (n) { found.add(n.id); i += size - 1; break; }
    }
    const zh = simplify(text).replace(/[·‧．]/g, "");
    if (/[\u3400-\u9fff]/.test(zh)) for (const [w, n] of chinese) if ((title || (w.length > 2 && own.has(w))) && zh.includes(w)) found.add(n.id); // 介绍里只认本名，别号容易撞上别的词
    return [...found];
  };
  const styles = (text) => {
    let left = words(simplify(text)); const found = [];
    for (const [id, test] of MOVEMENTS) { const whole = new RegExp(test.source, "g"), next = left.replace(whole, (hit, ...rest) => { const at = rest.at(-2), edge = /[a-z0-9]/; return /[\u3400-\u9fff]/.test(hit) || (!edge.test(left[at - 1] ?? " ") && !edge.test(left[at + hit.length] ?? " ")) ? "\u0000" : hit; }); if (next !== left) { found.push(`m:${id}`); left = next; } }
    return found.filter((id) => movements.some((m) => m.id === id));
  };
  /** 返回 [[编号, "title" | "text"], …]：标题里写到的，或只在介绍里提到的 */
  return ({ title, text }) => {
    const main = [...people(title, true), ...styles(title)];
    return [...main.map((id) => [id, "title"]), ...people(text ?? "", false).filter((id) => !main.includes(id)).slice(0, 6).map((id) => [id, "text"])];
  };
}

/** 不同来源写法不同，但其实是同一个展览：同一家馆、标题里写的是同一个人，而且开幕或闭幕日相差不到一周 */
const close = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * DAY;
const same = (a, b) => !!a.venue && a.venue === b.venue && (close(a.start, b.start) || close(a.end, b.end)) && a.hits.some(([id, via]) => via === "title" && b.hits.some(([other, v]) => v === "title" && other === id));
/** 把联网查到的并进本地已有的，重复的只留本地那条（网址更准） */
export const mergeShows = (local, online) => [...local, ...online.filter((x) => !local.some((o) => same(o, x) || (o.venue && o.venue === x.venue && words(o.title) === words(x.title))))];

/** 联网查正在展出和 90 天内开幕的展览。返回 { day, total, items, ok, failed }，items 只留认得出和谁有关的（all 为真时全留），也不含介绍原文，可以存起来 */
export async function findShows({ venues, read, now = new Date(), all = false }, sources = SHOWS) {
  const today = iso(now), soon = iso(new Date(now.getTime() + 90 * DAY)), at = venueFinder(venues);
  const { items, ok, failed } = await askSources({ today, soon }, sources);
  const kept = [];
  for (const x of items) {
    // 没有闭幕日期、日期写反、或一展好几年的（多半是常设陈列）都不算
    if (!x.title || !x.start || !x.end || x.end < x.start || x.end < today || x.start > soon || Date.parse(x.end) - Date.parse(x.start) > 900 * DAY) continue;
    const venue = at(x.place), key = `${words(x.title)}${venue?.name ?? words(x.place)}`, hits = read(x), old = kept.find((o) => o.key === key || same(o, { ...x, venue: venue?.name, hits }));
    // 同一个展览分几段登记，或几个来源都有，就合成一条
    if (old) { old.start = old.start < x.start ? old.start : x.start; old.end = old.end > x.end ? old.end : x.end; old.url ??= x.url; continue; }
    kept.push({ key, title: x.title, start: x.start, end: x.end, venue: venue?.name ?? null, place: venue?.name ?? x.place, city: venue?.city ?? x.city ?? "", area: venue?.area ?? x.area ?? "", url: x.url, hits });
  }
  return { day: today, total: kept.length, items: kept.filter((x) => all || x.hits.length).map(({ key, ...x }) => x), ok, failed };
}

/** 按用户的得分排。同一个展览巡回几站，合成一条，各站放在 stops 里 */
export function rankShows(user, items, byId, ids) {
  const rows = new Map();
  for (const x of items) {
    const near = x.hits.map(([id, via]) => ({ n: byId.get(id), via })).filter((h) => h.n?.vector).map((h) => {
      const exact = similarity(user, h.n.vector, ids);
      return { ...h, similarity: Math.round(exact), exact: exact - (h.via === "text" ? 12 : BROAD.has(h.n.id) ? 10 : 0) };
    }).sort((a, b) => (b.via === "title") - (a.via === "title") || b.exact - a.exact); // 标题写明了主角，就不按介绍里顺带提到的人算
    if (!near.length) continue;
    // 名单里的美术馆稍微靠前，社区活动靠后
    const key = words(x.title), exact = near[0].exact + (x.venue ? 4 : 0), old = rows.get(key);
    if (old) { old.stops.push(x); old.exact = Math.max(old.exact, exact); } else rows.set(key, { title: x.title, near, exact, stops: [x] });
  }
  for (const r of rows.values()) r.stops.sort((a, b) => (a.start < b.start ? -1 : 1));
  return [...rows.values()].sort((a, b) => b.exact - a.exact);
}
/** 认不出和谁有关的展览，按开幕日从近到远排。格式和 rankShows 一样，只是 near 是空的 */
export const otherShows = (items) => items.filter((x) => !x.hits.length).sort((a, b) => (a.start < b.start ? 1 : -1)).map((x) => ({ title: x.title, near: [], exact: 0, stops: [x] }));
