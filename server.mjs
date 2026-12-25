// 本机小服务：打开网站，并在做完题时更新大陆、香港和日本的展览。运行：node server.mjs     （换端口：node server.mjs 4175）
// 只监听本机，别的电脑连不上。除了网站文件，只多两个入口：
// POST /api/shows 运行 scripts/shows.mjs，再把 data/shows.json 发回去；POST /api/lookup 带着密钥去问 lib/keyed.mjs 里的来源，密钥不会发给网页。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { KEYED } from "./lib/keyed.mjs";
import { keyOf } from "./lib/keys.mjs";

const PORT = Number(process.argv[2]) || 4174, ROOT = path.dirname(fileURLToPath(import.meta.url)), SHOWS = path.join(ROOT, "data/shows.json");
/** 一小时内查过就直接用，免得连做几次题时反复打扰二十多家美术馆 */
const REST = 3600000;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const HERE = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

let last = 0, running = null;
/** 同时来几个请求也只跑一次 */
function refresh() {
  if (Date.now() - last < REST) return Promise.resolve();
  return (running ??= new Promise((done, fail) => execFile(process.execPath, [path.join(ROOT, "scripts/shows.mjs")], { cwd: ROOT, timeout: 60000 }, (error, out) => {
    running = null;
    if (error) { console.log(`更新展览失败：${error.message.split("\n")[0]}`); return fail(error); }
    last = Date.now(); console.log(out.split("\n").filter((l) => /^(✗|共)/.test(l)).join("\n")); done();
  })));
}
/** 读网页发来的 { from, term }，太长就不要 */
async function asked(req) { let text = ""; for await (const part of req) { text += part; if (text.length > 1000) throw new Error("太长"); } return JSON.parse(text); }
const send = (res, status, body = "", type = "text/plain; charset=utf-8", more = {}) => { res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", ...more }); res.end(body); };

http.createServer(async (req, res) => {
  // 只认本机网址，挡住别的网页借浏览器来调用
  if (!HERE.has(req.headers.host)) return send(res, 403, "只能在本机打开");
  let where; try { where = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return send(res, 400); }
  if (where === "/api/shows") {
    if (req.method !== "POST" || !HERE.has(req.headers.origin?.replace(/^http:\/\//, ""))) return send(res, 403);
    try { await refresh(); return send(res, 200, fs.readFileSync(SHOWS), TYPES[".json"]); } catch { return send(res, 502, "展览没有更新成功"); }
  }
  if (where === "/api/lookup") {
    if (req.method !== "POST" || !HERE.has(req.headers.origin?.replace(/^http:\/\//, ""))) return send(res, 403);
    let from, term; try { ({ from, term } = await asked(req)); } catch { return send(res, 400); }
    if (!Object.hasOwn(KEYED, from) || typeof term !== "string" || !term.trim() || term.length > 200) return send(res, 400);
    const key = keyOf(from); if (!key) return send(res, 204);
    try { return send(res, 200, JSON.stringify(await KEYED[from].find(term.trim(), key)), TYPES[".json"]); } catch (e) { console.log(`${KEYED[from].name}没查成：${e.name === "TimeoutError" ? "等太久" : e.message}`); return e.limited ? send(res, 429, "次数用完了") : send(res, 502, "没有查成"); }
  }
  if (!["GET", "HEAD"].includes(req.method)) return send(res, 405);
  // 不给隐藏文件，也不能跑出项目文件夹
  const file = path.join(ROOT, where);
  if (where.includes("\0") || where.split("/").some((p) => p.startsWith(".")) || !(file + path.sep).startsWith(ROOT + path.sep)) return send(res, 404, "没有这个页面");
  try {
    const stat = await fs.promises.stat(file);
    if (stat.isDirectory() && !where.endsWith("/")) return send(res, 301, "", undefined, { Location: `${encodeURI(where)}/` });
    const target = stat.isDirectory() ? path.join(file, "index.html") : file, info = await fs.promises.stat(target), stamp = info.mtime.toUTCString();
    // 文件没变就让浏览器用自己存的；变了就马上发新的，不用强制刷新
    if (req.headers["if-modified-since"] === stamp) return send(res, 304, "", undefined, { "Last-Modified": stamp });
    res.writeHead(200, { "Content-Type": TYPES[path.extname(target)] ?? "application/octet-stream", "Content-Length": info.size, "Last-Modified": stamp, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(target).on("error", () => res.destroy()).pipe(res);
  } catch { send(res, 404, "没有这个页面"); }
}).on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `端口 ${PORT} 已经有程序在用。先关掉它（可能是原来的 python3 -m http.server），再运行一次。` : e.message); process.exit(1); })
  .listen(PORT, "127.0.0.1", () => console.log(`打开 http://127.0.0.1:${PORT}/`));
