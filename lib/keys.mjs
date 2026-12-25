// 从本机文件里读密钥。只给 server.mjs 用；网页和线上后台都不要引用这个文件。
// 密钥放在 ~/.config/12art/keys.txt（网站文件夹外面），一行一个，比如 europeana=密钥。没填的来源会自动跳过。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const KEYS = path.join(os.homedir(), ".config/12art/keys.txt");
/** 每次都重新读，填好密钥不用重开服务 */
export function keyOf(id) {
  try { return fs.readFileSync(KEYS, "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([a-z]+)\s*[=＝:：]\s*["'“”]?([^\s"'“”]+)/i)).find((m) => m?.[1].toLowerCase() === id)?.[2] ?? ""; } catch { return ""; }
}
