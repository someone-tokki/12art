/**
 * 条目的介绍。手写过的（about）直接用；没有的艺术家，按图谱里的资料整理成一段。
 * out(type) / into(type)：从它出发 / 指向它的关系另一端的节点。
 */
export function describe(n, out, into) {
  if (n.about) return n.about;
  if (n.type !== "artist") return n.features ?? n.claim ?? n.note ?? "";
  const names = (list, max = 3) => list.slice(0, max).map((x) => x.name).join("、") + (list.length > max ? "等" : "");
  const end = (t) => (t ? t.replace(/[。.]?$/, "。") : "");
  const join = (...parts) => end(parts.filter(Boolean).join("，"));
  const [style] = out("member"), teachers = out("student"), masters = out("influenced").filter((x) => !teachers.includes(x)), pupils = into("student"), lived = out("lived"), works = out("created");
  return [
    end(n.note),
    style ? end(n.basis ? `按公开资料推测，风格可能接近${style.name}` : `作品常归入${style.name}${style.features ? `，特点是${style.features.replace(/[。.]$/, "")}` : ""}`) : "",
    join(teachers.length && `师从${names(teachers)}`, masters.length && `受${names(masters)}影响`, lived.length && `在${names(lived)}生活或工作过`, pupils.length && `学生有${names(pupils)}`),
    works.length ? `可以先看${works.slice(0, 3).map((w) => `《${w.name}》`).join("")}。` : "",
  ].join("");
}
