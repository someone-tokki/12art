// 更新 data/shows.json：中国大陆、香港和日本各馆的近期展览。运行：node scripts/shows.mjs     （用 server.mjs 打开网站时，做完题会自动运行）
// 这些馆没有给别的网页用的接口，所以由脚本读它们公开的展览页，只记展览名、日期、馆名和链接，不取介绍和图片。
// 加一家馆之前，先看它的 robots.txt 和使用条款。不允许程序读的不要加（大馆 Tai Kwun、UCCA、故宫博物院、雅昌都不行），被拒绝就算了，不要伪装或绕过。
// 每家馆只读一两页。读不到的，保留上次的结果。
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { findShows, reader } from "../lib/shows.mjs";

const at = (name) => new URL(`../data/${name}.json`, import.meta.url), load = (name) => JSON.parse(fs.readFileSync(at(name)));
const ask = async (url, options = {}) => {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(20000), headers: { "User-Agent": "art-quiz/1.0", ...options.headers } });
  if (!r.ok) throw new Error(`${r.status}`);
  return r;
};

/** 有的网站（央美）少发一段证书，Node 验证不了，系统自带的 curl 可以。证书照样校验，没有跳过 */
const viaCurl = async (url) => new Response((await promisify(execFile)("curl", ["-sSfL", "--proto", "=https", "-m", "20", "-A", "art-quiz/1.0", url], { encoding: "buffer", maxBuffer: 2e7 })).stdout);

/* ---------- 从网页里认出“展览名 + 起止日期” ---------- */
const WEEK = "Mon|Tue|Wed|Thu|Fri|Sat|Sun|月|火|水|木|金|土|日|[周週][一二三四五六日天]";
const NAMED = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", middot: "·", hellip: "…", eacute: "é" };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&(\w+);/g, (all, n) => NAMED[n] ?? all);
/** 网页变成一行行文字；链接单独成行，写成“→网址” */
const toLines = (html) => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, "")
  .replace(/<a\s[^>]*?href=["']([^"']*)["'][^>]*>/gi, (_, u) => (/^(#|javascript:|mailto:|tel:|$)/i.test(u) ? "\n" : `\n→${u}\n`))
  .replace(/<\/?(p|div|li|ul|h\d|br|span|dt|dd|dl|time|section|article|td|tr|a|figcaption|em|strong|b|i)\b[^>]*>/gi, (tag) => (/^<\/?(em|i|b|strong)\b/i.test(tag) ? "" : "\n")).replace(/<[^>]+>/g, ""))
  .split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?", SEP = "\\s*(?:[-–—~～〜－−至到]+|起至)\\s*", GAP = "[\\s年月日./-]*";
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const pad = (n) => String(n).padStart(2, "0"), date = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
// 第二个年份常常省略；跨年的就加一年
const range = (y1, m1, d1, y2, m2, d2) => { const start = date(y1, m1, d1); let end = date(y2 || y1, m2, d2); if (!y2 && end < start) end = date(+y1 + 1, m2, d2); return { start, end }; };
const num = (s) => months.indexOf(s.slice(0, 3)) + 1;
const PATTERNS = [
  [new RegExp(`(20\\d\\d)\\s*[年./-]\\s*(\\d{1,2})\\s*[月./-]\\s*(\\d{1,2})日?${SEP}(?:(20\\d\\d)\\s*[年./-]\\s*)?(\\d{1,2})\\s*[月./-]\\s*(\\d{1,2})日?`, "g"), (m) => range(...m.slice(1))],
  // M+ 把起止日期分成两行写，中间没有连接号
  [/(20\d\d)年(\d{1,2})月(\d{1,2})日\n(20\d\d)年(\d{1,2})月(\d{1,2})日/g, (m) => range(...m.slice(1))],
  [new RegExp(`${MONTH} (\\d{1,2}),? ?,? ?(20\\d\\d)?${SEP}${MONTH} (\\d{1,2}),? ?,? ?(20\\d\\d)`, "g"), (m) => { const y1 = m[3] || (num(m[1]) > num(m[4]) ? m[6] - 1 : m[6]); return range(y1, num(m[1]), m[2], m[6], num(m[4]), m[5]); }],
  [new RegExp(`(\\d{1,2}) ${MONTH} (20\\d\\d)${SEP}(\\d{1,2}) ${MONTH} (20\\d\\d)`, "g"), (m) => range(m[3], num(m[2]), m[1], m[6], num(m[5]), m[4])],
];
/**
 * 每找到一段日期，就往上收集标题，直到遇到链接、上一段日期，或 stop 里的栏目名；skip 是要跳过的行（展厅、“展期”等）。
 * after：标题写在日期下面。first：标题下面还有副标题，只要第一行。linked：只要有自己网址的，可以挡住通知和合作场馆的活动。
 */
function scan(html, page, { stop, skip, after = false, first = false, linked = false, link = /./, max = 3 } = {}) {
  const text = toLines(html).join("\n")
    .replace(new RegExp(`\\s*[\\[(（](?:${WEEK})[^\\])）\\n]{0,12}[\\])）]`, "g"), "").replace(/\b(Mon|Tues?|Wednes|Wed|Thurs?|Thu|Fri|Satur|Sat|Sun)(day)?\b[.,]?(?= ?\d| ?[-–]|$)/gim, "").replace(/ (sat|sun|mon|tue|wed|thu|fri)\./gi, "").replace(/（(Sat|Sun|Mon|Tues|Wednes|Thurs|Fri)[a-z]*）/g, "");
  const found = PATTERNS.flatMap(([re, make]) => [...text.matchAll(re)].map((m) => ({ from: m.index, to: m.index + m[0].length, ...make(m) }))).sort((a, b) => a.from - b.from);
  const noise = /^(20\d\d|\d{1,2}[./]\d{1,2}|[\d\s./年月日:-]+|\W)$/, items = [];
  let last = 0;
  for (const f of found) {
    if (f.from < last) continue;
    const above = text.slice(last, f.from).split("\n"), lines = [];
    // 日期前面同一行的字是“展览时间：”之类，不要
    above.pop();
    const hrefs = above.filter((l) => l.startsWith("→")).map((l) => l.slice(1));
    if (after) { const next = text.slice(f.to).split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("→") && !skip?.test(l)); if (next) lines.push(next); }
    else for (const l of above.reverse()) {
      if (skip?.test(l) || noise.test(l)) continue;
      if (l.startsWith("→") || stop?.test(l) || lines.length >= max) { if (lines.length) break; if (stop?.test(l)) break; continue; }
      if (!lines.includes(l)) lines.unshift(l);
    }
    last = f.to;
    const href = hrefs.filter((u) => link.test(u)).at(-1), url = href ? new URL(href, page).href : page;
    const title = (first ? lines[0] ?? "" : lines.join(" ")).replace(/^(新馆|本馆)\s*\|\s*/, ""), below = text.slice(f.to).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
    if (title && !DULL.test(title) && (href || !linked)) items.push({ title, start: f.start, end: f.end, url, below });
  }
  return items;
}
const page = (url, rules, charset, get = ask) => async () => { const r = await get(url); return scan(new TextDecoder(charset ?? "utf-8").decode(await r.arrayBuffer()), r.url || url, rules); };
const pages = (...list) => async () => (await Promise.all(list.map((f) => f()))).flat();

// 常设轮换和志愿者活动不算
const DULL = /^\(|Collection Gallery Exhibition|Volunteer Staff|Collection Room$/;
const STOP = /^((Current|Upcoming|Future|Special|Thematic|Collection|Feature)?\s*(Exhibitions?|Gallery Exhibition|Collection Gallery)|Current|Upcoming|Feature|The Collection|FREE|Free|Paid|More|Read More|展览|活动|特别展览|正在展出|即将展出|将要展出|近期展览|開催中|開催予定|企画展|小企画|予告|Current event|Also on View|详 ?情|往期展览|> 浏览更多|扫码查看更多)$/i;
const SITES = {
  上海博物馆: async () => {
    const root = "https://www.shanghaimuseum.cn/mu/";
    const got = await (await ask(`${root}frontend/pg/display/search-exhibit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params: { exhibitTypeCode: "OFFLINE_EXHIBITION", langCode: "CHINESE", offlineExhibitionType: "PRESENT" }, page: 1, limit: 40 }) })).json();
    return got.data.filter((x) => x.exhibitDateRange).map((x) => { const [start, end] = x.exhibitDateRange.split(" - "); return { title: x.name, start, end, url: `${root}frontend/pg/article/id/${x.code}` }; });
  },
  上海当代艺术博物馆: async () => (await (await ask("https://www.powerstationofart.com/campus/api/feed/public/psa/whats-on/exhibitions?limit=12&offset=0", { headers: { "X-Language": "zh-Hans" } })).json()).items.map((x) => ({ title: x.title, start: x.startDate.slice(0, 10), end: x.endDate.slice(0, 10), url: `https://www.powerstationofart.com/whats-on/exhibitions/${x.slug}` })),
  浦东美术馆: pages(page("https://www.museumofartpd.org.cn/exhibition", { stop: STOP, link: /detail/ }), page("https://www.museumofartpd.org.cn/exhibitionwill", { stop: STOP, link: /detail/ })),
  西岸美术馆: page("https://wbmshanghai.com/zh-hans/exhibition", { stop: STOP, skip: /^展厅/, first: true, link: /exhibition\/./ }),
  龙美术馆: async () => (await page("http://www.thelongmuseum.org/", { stop: /^(查看详情|龙美术馆 .*馆|往期展览|查看全部|.*。)$/ })()).map((x) => (/重庆/.test(x.below) ? { ...x, place: "龙美术馆重庆馆" } : x)),
  广东美术馆: page("https://www.gdmoa.org/", { stop: STOP, link: /Exhibitions?\/|Current\// }),
  中央美术学院美术馆: page("https://www.cafamuseum.org/", { stop: STOP, link: /exhibit\/detail/ }, "utf-8", viaCurl),
  中国国家博物馆: page("https://www.chnmuseum.cn/zl/zzzc/", { stop: /^(正在展出|地点|.*展厅.*)$/, skip: /^展期$/, link: /shtml/ }),
  苏州博物馆: page("https://www.szmuseum.com/", { stop: STOP, max: 1, link: /^$/ }),
  浙江美术馆: pages(...[1, 2].map((type) => page(`https://www.zjam.org.cn/Site/Exbition/ExbitionList.aspx?type=${type}`, { stop: STOP, skip: /^展览时间/, link: /Detail/ }, "gb18030"))),
  "M+": page("https://www.mplus.org.hk/sc/exhibitions/", { after: true, link: /\/exhibitions\/./ }),
  香港艺术馆: page("https://hk.art.museum/sc/web/ma/exhibitions-and-events.html", { stop: STOP, skip: /^由$/ }),
  // 条款写明可以非商业使用，要注明来源
  香港故宫文化博物馆: async () => [...(await (await ask("https://www.hkpm.org.hk/sc/exhibition")).text()).matchAll(/eventData\['\w+'\] = (\[.*?\]);?\s*$/gm)].flatMap((m) => JSON.parse(m[1])).map((x) => ({ title: x.title, start: x.start, end: x.end, url: x.url })),
  森美术馆: page("https://www.mori.art.museum/en/exhibitions/", { stop: /^((CURRENT|UPCOMING) EXHIBITIONS|Also on View|MORE PICK-UPS|Tokyo City View|Mori Arts Center Gallery|Exhibition Schedule|.*Collections?)$/, link: /^[a-z0-9]+\/index\.html$/, linked: true }),
  东京都美术馆: page("https://www.tobikan.jp/en/exhibition/", { stop: STOP, skip: /^100th Anniversary of the Tokyo Metropolitan Art Museum$/ }),
  日本国立西洋美术馆: page("https://www.nmwa.go.jp/en/exhibitions/current.html", { stop: STOP, link: /exhibitions\/20/ }),
  国立新美术馆: page("https://www.nact.jp/exhibition_special/", { stop: STOP, link: /^20\d\d\// }),
  东京国立博物馆: page("https://www.tnm.jp/modules/r_exhibition/index.php?controller=ctg&cid=1", { stop: STOP, max: 1, link: /r_exhibition.*dtl/ }),
  东京都写真美术馆: page("https://topmuseum.jp/", { stop: STOP, skip: /展示室$|ホール$/, link: /\/exhibition\//, linked: true }),
  "Artizon 美术馆": page("https://www.artizon.museum/en/exhibition/", { stop: STOP, link: /detail/ }),
  横滨美术馆: page("https://yokohama.art.museum/eng/exhibition/", { stop: STOP, link: /exhibition\/./ }),
  京都国立近代美术馆: page("https://www.momak.go.jp/English/", { stop: STOP, max: 1, link: /exhibitionarchive|\?p=/ }),
  京都市京瓷美术馆: page("https://kyotocity-kyocera.museum/en/exhibition", { stop: STOP, link: /exhibition\/20/ }),
  "金泽 21 世纪美术馆": page("https://www.kanazawa21.jp/en/", { stop: STOP, link: /g=126/, linked: true }),
  大阪中之岛美术馆: page("https://nakka-art.jp/en/", { stop: STOP, link: /exhibition-post/ }),
  "POLA 美术馆": page("https://www.polamuseum.or.jp/en/exhibition/", { stop: STOP, link: /exhibition\/20/ }),
};

const { nodes } = load("graph"), venues = load("venues"), of = (type) => nodes.filter((n) => n.type === type && n.vector);
const read = reader({ artists: of("artist"), movements: of("movement"), aliases: load("aliases"), han: load("holdings").han });
let old = { items: [] }; try { old = load("shows"); } catch {}
const results = await Promise.all(Object.entries(SITES).map(async ([place, find]) => {
  let problem = "";
  const got = await findShows({ venues, read, all: true }, [{ name: place, find: () => find().then((list) => list.map((x) => ({ place, ...x })), (e) => { problem = e.cause?.code ?? e.message; throw e; }) }]);
  // 上次有、这次一个都认不出，多半是对方改版了
  const before = old.items.filter((x) => x.venue?.startsWith(place) && x.end >= got.day);
  if (!problem && !got.items.length && before.length) problem = "网页改版了？一个也没认出";
  console.log(`${problem ? "✗" : "✓"} ${place} ${problem || got.items.length}${problem && before.length ? `，保留上次的 ${before.length} 个` : ""}`);
  return { day: got.day, place, items: problem ? before : got.items, problem };
}));
const items = results.flatMap((r) => r.items);
if (results.every((r) => r.problem)) throw new Error("一家都没读到，没有改动文件");
// 先写到旁边再换上去，网页就不会读到写了一半的文件
fs.writeFileSync(at("shows.new"), `{"day":${JSON.stringify(results[0].day)},"places":${JSON.stringify(results.filter((r) => r.items.length).map((r) => r.place))},"items":[\n${items.map((x) => JSON.stringify(x)).join(",\n")}\n]}\n`);
fs.renameSync(at("shows.new"), at("shows"));
console.log(`共 ${items.length} 个展览，${items.filter((x) => x.hits.length).length} 个认得出和谁有关`);
if (process.argv.includes("--list")) for (const x of items) console.log([x.venue, x.title, x.start, x.end, x.url, x.hits.map(([id, via]) => nodes.find((n) => n.id === id).name + (via === "text" ? "~" : "")).join("、")].join(" | "));
