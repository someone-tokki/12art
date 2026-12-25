// 要密钥的来源。只在本机的 server.mjs 里运行，网页不要引用这个文件。
// 密钥放在 ~/.config/12art/keys.txt（网站文件夹外面），一行一个，比如 europeana=密钥。没填的来源会自动跳过。
// 加一个：在 KEYED 里加一项，再到 sources.mjs 的 SOURCES 里加一行 keyed(名字, 代号)。返回的样子和 sources.mjs 一致，不能带上密钥。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const KEYS = path.join(os.homedir(), ".config/12art/keys.txt");
/** 每次都重新读，填好密钥不用重开服务 */
export function keyOf(id) {
  try { return fs.readFileSync(KEYS, "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([a-z]+)\s*[=＝:：]\s*["'“”]?([^\s"'“”]+)/i)).find((m) => m?.[1].toLowerCase() === id)?.[2] ?? ""; } catch { return ""; }
}
async function json(url, headers = {}, body) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "art-quiz/1.0", ...headers }, ...(body ? { method: "POST", body } : {}), redirect: body ? "error" : "follow" });
  // 出错信息里不能带网址，史密森尼的密钥写在网址里
  if (!r.ok) throw new Error([401, 403].includes(r.status) ? "密钥不对或没有权限" : r.status === 429 ? "查得太频繁" : `回答 ${r.status}`);
  return r.json();
}
const year = (s) => parseInt(String(s ?? "").match(/\b1\d{3}\b|\b20\d\d\b/)?.[0], 10) || null;
const life = (s) => { const m = String(s ?? "").match(/\b(1\d{3}|20\d\d)\s*[–-]\s*(1\d{3}|20\d\d)?/); return { born: +m?.[1] || null, died: +m?.[2] || null }; };
/** “Paik, Nam June 1932-2006”“Isamu Noguchi, born Los Angeles” → 只留名字 */
const person = (s) => { const bare = s.replace(/\s*[（(\[].*/, "").replace(/,?\s*(born|died|active|b\.|ca?\.|\d{4}).*$/i, "").trim(), parts = bare.split(/,\s*/); 
  // “Winslow Homer, American” 后面是国籍，不是名
  if (parts.length === 2 && parts[0].includes(" ") && /^[A-Z]\w+(an|ese|ish|ch|iss|ek|ic|li|qi)$/.test(parts[1])) return parts[0];
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : bare; };
const quoted = (s) => `"${s.replace(/["\\]/g, " ").trim()}"`;

export const KEYED = {
  europeana: { name: "Europeana", find: async (term, key) => {
    const q = new URLSearchParams({ query: `who:${quoted(term)}`, rows: 20, profile: "standard" }); q.append("qf", "TYPE:(IMAGE OR VIDEO OR 3D)");
    const { items = [] } = await json(`https://api.europeana.eu/record/v2/search.json?${q}`, { "X-Api-Key": key });
    return items.map((i) => {
      // 作者有时只是一个网址，名字另放在 edmAgentLabel
      const by = [...(i.dcCreator ?? []), ...(i.edmAgentLabel ?? []).map((a) => a.def)].find((s) => s && !/^(https?:|#)/.test(s));
      return by && i.title?.[0] ? { kind: "work", site: i.dataProvider?.[0] ?? "Europeana", title: i.title[0], maker: person(by), ...life(by), year: year(i.year?.[0]), url: `https://www.europeana.eu/item${i.id}` } : null;
    }).filter(Boolean);
  } },
  // 接口里只有可以自由使用的作品，现当代的很少；图书馆的书目不受影响，所以两样都查
  smithsonian: { name: "史密森尼学会", find: async (term, key) => {
    const ask = async (where, q) => (await json(`https://api.si.edu/openaccess/api/v1.0/${where}?${new URLSearchParams({ q, rows: 20, api_key: key })}`)).response?.rows ?? [];
    const [works, books] = await Promise.all([ask("category/art_design/search", quoted(term)), ask("search", `${quoted(term)} AND unit_code:"SIL"`)]);
    const read = (x) => { const c = x.content, d = c.descriptiveNonRepeating ?? {}; return { names: c.freetext?.name ?? [], date: c.freetext?.date?.[0]?.content, site: d.data_source, url: d.record_link ?? d.guid }; };
    return [...works.map((x) => {
      const { names, date, site, url } = read(x), by = names.find((n) => /artist|maker|designer|photographer|architect|creator|printmaker/i.test(n.label))?.content;
      return by && url ? { kind: "work", site: site ?? "史密森尼学会", title: x.title, maker: person(by), ...life(by), year: year(date), url } : null;
    }), ...books.map((x) => {
      const { names, date, url } = read(x), video = /\[(videorecording|motion picture)/i.test(x.title);
      return url ? { kind: "material", what: video ? "影像" : "书", title: x.title.replace(/\s*\[(videorecording|motion picture)[^\]]*\]/i, "").split(" / ")[0], by: names.filter((n) => /author|editor/i.test(n.label)).slice(0, 2).map((n) => person(n.content)).join("、"), year: year(date), url, site: "史密森尼图书馆" } : null;
    })].filter(Boolean);
  } },
  // 先按名字全文检索拿到编号，再一次取回这些作品：每次搜索两次请求，每天最多 1000 次。条款要求注明 Paris Musées
  paris: { name: "巴黎博物馆联盟", find: async (term, key) => {
    const ask = async (query) => {
      const { data, errors } = await json("https://apicollections.parismusees.paris.fr/graphql", { "Content-Type": "application/json", "auth-token": key }, JSON.stringify({ query }));
      if (!data) throw new Error(`查询没有被接受${errors?.length ? `（${errors.length} 处）` : ""}`);
      return data;
    };
    const keys = JSON.stringify(term.split(/\s+/).filter(Boolean));
    const found = await ask(`{ searchAPISearch(index_id: "collections", fulltext: { keys: ${keys}, conjunction: "AND" }, conditions: [{ name: "type_contenu_chaine_s", value: "oeuvre" }], range: { offset: 0, limit: 30 }) { documents { ... on CollectionsDoc { nid_entier_s } } } }`);
    const ids = [...new Set((found.searchAPISearch?.documents ?? []).map((d) => d.nid_entier_s).filter(Number.isSafeInteger))].slice(0, 20);
    if (!ids.length) return [];
    const got = await ask(`{ nodeQuery(limit: ${ids.length}, filter: { conditions: [{ field: "type", value: ["oeuvre"] }, { field: "nid", value: ${JSON.stringify(ids.map(String))}, operator: IN }] }) { entities { ... on NodeOeuvre { title absolutePath fieldCartelAuteur fieldDateProduction { startYear } fieldMusee { entity { name } } fieldOeuvreAuteurs { entity { fieldAuteurAuteur { entity { name } } } } } } } }`);
    return (got.nodeQuery?.entities ?? []).map((w) => {
      // 有的名字夹着汉字：“Zao, Wou-ki 趙無極”
      const HAN = /[\u3400-\u9fff]+/g, raw = (w.fieldOeuvreAuteurs ?? []).map((a) => a?.entity?.fieldAuteurAuteur?.entity?.name).filter(Boolean), latin = (n) => person(n.replace(HAN, "").replace(/\s+/g, " ").trim()), names = raw.map(latin), same = (n) => n.toLowerCase().split(/\s+/).sort().join(" ");
      // 一件作品可能有几位作者（画家、刻版的人、出版的人），优先记要找的那位
      const by = names.find((n) => same(n) === same(term)) ?? names[0] ?? (w.fieldCartelAuteur ? person(w.fieldCartelAuteur) : "");
      return by && w.title && w.absolutePath ? { kind: "work", site: `Paris Musées${w.fieldMusee?.entity?.name ? `，${w.fieldMusee.entity.name}` : ""}`, title: w.title, maker: by, makerHan: raw.find((n) => latin(n) === by)?.match(HAN)?.[0], born: null, died: null, year: w.fieldDateProduction?.startYear || null, url: w.absolutePath.replace(/^http:/, "https:").replace("apicollections.parismusees.paris.fr", "www.parismuseescollections.paris.fr/fr") } : null;
    }).filter(Boolean);
  } },
};
