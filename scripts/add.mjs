// 把艺术家、流派、作品、主张、城市或美术馆永久加进图谱。会在 M+、MoMA、Tate 和 Wikidata 里交叉查找。
// 先看候选：node scripts/add.mjs "蔡国强"
// 再加入：  node scripts/add.mjs "蔡国强" 编号
import fs from "node:fs";
import { findEntries, toNode } from "../lib/cloud.mjs";

const [name, pick] = process.argv.slice(2);
if (!name) { console.log('用法：node scripts/add.mjs "名字" [编号]'); process.exit(1); }
const file = new URL("../data/graph.json", import.meta.url), graph = JSON.parse(fs.readFileSync(file));
const people = await findEntries(name, undefined, graph.nodes);
if (!people.length) { console.log("公开资料里没有找到。请手动写进 data/graph.json，格式见 AGENTS.md。"); process.exit(1); }
if (!pick) { for (const p of people) console.log(`${p.id}  [${p.typeName}] ${p.name}  ${p.about}`); console.log("\n确认是谁之后，把编号加在命令后面再运行一次。"); process.exit(0); }
const person = people.find((p) => p.id === pick);
if (!person) { console.log("候选里没有这个编号。"); process.exit(1); }
const { node, edges, more = [], existing, error } = await toNode(person, graph.nodes, graph.edges);
if (error) { console.log(error); process.exit(1); }
if (existing) { console.log(`图谱里已经有${node.name}了。`); process.exit(0); }
if (["artist", "movement", "idea"].includes(node.type) && !node.vector) { console.log(`${node.name}的公开资料里线索太少，估算不出审美数值。请手动添加，格式见 AGENTS.md。`); process.exit(1); }
for (const n of [...more, node]) graph.nodes.splice(graph.nodes.findLastIndex((x) => x.type === n.type) + 1, 0, n);
graph.edges.push(...edges);
const lines = (list) => list.map((x) => JSON.stringify(x).replaceAll('":', '": ').replaceAll(',"', ', "')).join(",\n");
fs.writeFileSync(file, `{\n"nodes": [\n${lines(graph.nodes)}\n],\n"edges": [\n${lines(graph.edges)}\n]\n}\n`);
console.log(`已加入${node.name}，关系 ${edges.length} 条。数值是估算的，请核对后改准，并去掉 estimated 和 basis；origin 为 guess 的流派关系也要核对，改成 editor 或删掉。\n接着运行：node scripts/layout.mjs 和 node scripts/check.mjs`);
