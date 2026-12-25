// 检查线上小后台的规则。运行：node worker/test.mjs     不联网，不用真密钥；Cloudflare 的部分用替身代替
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

registerHooks({
  resolve: (name, context, next) => (name === "cloudflare:workers" ? { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true } : next(name, context)),
});
const { default: app, Ledger, ...others } = await import("./index.mjs");

assert.deepEqual(Object.keys(others), [], "入口导出了别的东西，Workers 会启动不了");
const DAILY = 400, SITE = "https://someone-tokki.github.io", FAKE = "fake-key-for-test";
function setup(keys = {}, perMinute = Infinity) {
  const books = new Map(), seen = new Map(), waits = [], logs = [];
  const sql = () => { const db = new DatabaseSync(":memory:"); return { db, exec: (q, ...v) => { const s = db.prepare(q); const rows = s.columns().length ? s.all(...v) : (s.run(...v), []); return { toArray: () => rows }; } }; };
  const env = { ...keys,
    VISITOR: { limit: async ({ key }) => { seen.set(key, (seen.get(key) ?? 0) + 1); return { success: seen.get(key) <= perMinute }; } },
    LEDGER: { getByName: (name) => { if (!books.has(name)) books.set(name, new Ledger({ storage: { sql: sql() } }, env)); const b = books.get(name); return { look: async (...a) => b.look(...a), save: async (...a) => b.save(...a) }; } } };
  const call = async (body, { origin = SITE, method = "POST", path = "/api/lookup", ip = "192.0.2.1" } = {}) => {
    const r = await app.fetch(new Request(`https://x.test${path}`, { method, headers: { ...(origin && { Origin: origin }), "CF-Connecting-IP": ip }, ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }) }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits.splice(0)); return r;
  };
  return { call, books, logs };
}
// 假的史密森尼：每查一次有两个请求
let asks = 0, broken = false;
globalThis.fetch = async (url) => {
  assert.match(String(url), /^https:\/\/api\.si\.edu\//, "问了不该问的网站"); asks++;
  if (broken) return new Response("", { status: broken });
  return Response.json({ response: { rows: [{ title: "Test Work", content: { descriptiveNonRepeating: { record_link: "https://example.org/1", data_source: "Test" }, freetext: { name: [{ label: "Artist", content: "Homer, Winslow 1836-1910" }], date: [{ content: "1890" }] } } }] } });
};
const logged = []; const log = console.log; console.log = (...a) => logged.push(a.join(" "));
const ask = { from: "smithsonian", term: "Winslow Homer" };

{ // 来源、方法和内容不对的都挡住，也不会去查
  const { call } = setup({ SMITHSONIAN_KEY: FAKE });
  for (const origin of [null, "null", "https://example.com", "http://someone-tokki.github.io", "https://someone-tokki.github.io.example.com"]) { const r = await call(ask, { origin }); assert.equal(r.status, 403); assert.equal(r.headers.get("Access-Control-Allow-Origin"), null); }
  assert.equal((await call(null, { method: "GET" })).status, 405);
  assert.equal((await call(ask, { path: "/" })).status, 404);
  for (const bad of ["", "坏的", "null", "x".repeat(5000), { from: "smithsonian" }, { from: "constructor", term: "a" }, { from: "smithsonian", term: "  " }, { from: "smithsonian", term: "a".repeat(201) }, { from: "smithsonian", term: 1 }]) { const s = (await call(bad)).status; assert.ok(s === 400 || (bad === "null" && s >= 400), `${JSON.stringify(bad)?.slice(0, 40)} → ${s}`); }
  assert.equal(asks, 0);
  const pre = await call(null, { method: "OPTIONS" });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get("Access-Control-Allow-Origin"), SITE); assert.equal(pre.headers.get("Access-Control-Allow-Headers"), "Content-Type");
}
{ // 没填密钥就当没有这个来源
  const { call } = setup(); assert.equal((await call(ask)).status, 204); assert.equal(asks, 0);
}
{ // 查到结果；同一个名字当天只查一次；结果里没有密钥
  const { call, books } = setup({ SMITHSONIAN_KEY: `${FAKE}\n` });
  const first = await call(ask), text = await first.text();
  assert.equal(first.status, 200); assert.equal(first.headers.get("Access-Control-Allow-Origin"), SITE); assert.equal(JSON.parse(text)[0].maker, "Winslow Homer"); assert.ok(!text.includes(FAKE));
  assert.equal(asks, 2);
  assert.equal(await (await call({ ...ask, term: " winslow homer " })).text(), text); assert.equal(asks, 2, "同一个名字又查了一次");
  // 换一天：旧结果删掉，次数重新算
  const book = books.get("smithsonian"); assert.deepEqual({ ...book.look("另一个", "2099-01-01", 1) }, {});
  assert.deepEqual(book.look("再一个", "2099-01-01", 1), { full: true });
  assert.equal(book.sql.exec("SELECT * FROM saved").toArray().length, 0, "旧结果没有删"); assert.equal(book.sql.exec("SELECT * FROM used").toArray().length, 1);
}
{ // 没查成：不保存，也不透露搜索内容和密钥
  broken = 500; const { call, books } = setup({ SMITHSONIAN_KEY: FAKE }); const r = await call(ask);
  assert.equal(r.status, 502); assert.ok(!(await r.text()).includes(FAKE)); assert.equal(books.get("smithsonian").sql.exec("SELECT * FROM saved").toArray().length, 0);
  assert.ok(logged.length && !logged.join().includes(FAKE) && !logged.join().includes("Homer"));
  broken = 429; assert.equal((await call(ask)).status, 429, "对方限流时应当说次数用完"); broken = false;
}
{ // 每天的总上限；查过的名字仍然能看
  const { call } = setup({ SMITHSONIAN_KEY: FAKE }); asks = 0;
  for (let i = 0; i < DAILY; i++) assert.equal((await call({ ...ask, term: `n${i}` })).status, 200);
  assert.equal((await call({ ...ask, term: "多一个" })).status, 429); assert.equal((await call({ ...ask, term: "n0" })).status, 200); assert.equal(asks, DAILY * 2);
}
{ // 每个访客分开限次数
  const { call } = setup({ SMITHSONIAN_KEY: FAKE }, 2);
  assert.deepEqual([(await call(ask)).status, (await call(ask)).status, (await call(ask)).status, (await call(ask, { ip: "192.0.2.2" })).status], [200, 200, 429, 200]);
}
console.log = log; console.log("小后台的规则都通过");
