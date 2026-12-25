// 线上的小后台（Cloudflare Workers）：带着密钥替网页去问 lib/keyed.mjs 里的来源，作用和本机 server.mjs 的 /api/lookup 一样。
// 收到 POST { from, term }。200 是结果，204 是这个来源没填密钥，429 是次数用完，502 是没查成。
// 密钥由用户在 Cloudflare 的 Settings → Variables and Secrets 里填，类型选 Secret，名字见 KEY。不要写进这里或 wrangler.jsonc。
import { DurableObject } from "cloudflare:workers";
import { KEYED } from "../lib/keyed.mjs";

const SITES = new Set(["https://someone-tokki.github.io"]);
/** Europeana 的个人密钥只供试验，拿到项目密钥再填 */
const KEY = { europeana: "EUROPEANA_KEY", smithsonian: "SMITHSONIAN_KEY", paris: "PARIS_KEY" };
/** 不能导出，Workers 的入口只许导出类和处理函数。每个来源每天最多查几次。巴黎每天只给 1000 次请求，每查一次用两次，再给本机留一些 */
const DAILY = 400;
// 巴黎的次数按当地日期算
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const digest = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** 每个来源一本账：今天查了几次，今天查过的结果。过了一天的，下次有人查时删掉 */
export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS used (day TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, day TEXT NOT NULL, body TEXT NOT NULL)");
  }
  /** 今天查过就给结果；没查过就记一次，次数用完则 full */
  look(id, day, most) {
    this.sql.exec("DELETE FROM saved WHERE day <> ?", day);
    this.sql.exec("DELETE FROM used WHERE day <> ?", day);
    const [hit] = this.sql.exec("SELECT body FROM saved WHERE id = ?", id).toArray();
    if (hit) return { body: hit.body };
    const n = this.sql.exec("SELECT n FROM used WHERE day = ?", day).toArray()[0]?.n ?? 0;
    if (n >= most) return { full: true };
    this.sql.exec("INSERT INTO used (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1", day);
    return {};
  }
  save(id, day, body) { this.sql.exec("INSERT OR REPLACE INTO saved (id, day, body) VALUES (?, ?, ?)", id, day, body); }
}

/** 边读边数，太长就不要 */
async function asked(request) {
  let text = ""; const read = new TextDecoder();
  for await (const part of request.body ?? []) { text += read.decode(part, { stream: true }); if (text.length > 1000) throw new Error("太长"); }
  return JSON.parse(text);
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin");
    // 挡住别的网页。程序可以伪造来源，所以下面还要限次数
    if (!SITES.has(origin)) return new Response("只给本站使用", { status: 403 });
    const send = (status, body = null, more = {}) => new Response(body, { status, headers: { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(body && { "Content-Type": "text/plain; charset=utf-8" }), ...more } });
    const found = (body) => send(200, body, { "Content-Type": "application/json; charset=utf-8" });
    if (request.method === "OPTIONS") return send(204, null, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" });
    if (new URL(request.url).pathname !== "/api/lookup") return send(404);
    if (request.method !== "POST") return send(405);
    let from = "";
    try {
      // IP 只用来数次数，不存
      if (!(await env.VISITOR.limit({ key: request.headers.get("CF-Connecting-IP") ?? "?" })).success) return send(429, "查得太快，过一分钟再试");
      let term; try { ({ from, term } = await asked(request)); } catch { return send(400); }
      if (!Object.hasOwn(KEY, from) || !Object.hasOwn(KEYED, from) || typeof term !== "string" || !term.trim() || term.length > 200) return send(400);
      const key = env[KEY[from]]?.trim(); if (!key) return send(204);
      term = term.trim().normalize("NFC");
      const day = today(), id = await digest(term.toLowerCase()), ledger = env.LEDGER.getByName(from), got = await ledger.look(id, day, DAILY);
      if (got.body) return found(got.body);
      if (got.full) return send(429, "这个来源今天的次数用完了，明天再试");
      const body = JSON.stringify(await KEYED[from].find(term, key));
      ctx.waitUntil(ledger.save(id, day, body).catch(() => {}));
      return found(body);
    } catch (e) {
      // 只记来源和错误类别，不记搜索的名字、网址和密钥
      console.log(`${Object.hasOwn(KEY, from) ? from : "请求"} 没查成：${e?.name}`);
      return e?.limited ? send(429, "这个来源的次数用完了，晚点再试") : send(502, "没有查成");
    }
  },
};
