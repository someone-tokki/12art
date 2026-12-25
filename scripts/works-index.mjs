// 把 data/works/ 里的作品名，和中文维基条目里提到的作品名（data/mentions.json），汇成一份目录 data/works-index.json，供“扩大搜索”按作品名查找。
// 改了 data/works/ 之后运行：node scripts/works-index.mjs
import fs from "node:fs";
const dir = new URL("../data/works/", import.meta.url), rows = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  JSON.parse(fs.readFileSync(new URL(file, dir))).forEach((w, i) => rows.push([file.slice(0, -5), i, w.name, ...(w.nameEn && w.nameEn !== w.name ? [w.nameEn] : [])]));
}
// 只在条目里提到、没有单独资料的，序号写 -1
for (const [id, title] of JSON.parse(fs.readFileSync(new URL("../data/mentions.json", import.meta.url)))) rows.push([id, -1, title]);
fs.writeFileSync(new URL("../data/works-index.json", import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(`${rows.length} 件作品`);
