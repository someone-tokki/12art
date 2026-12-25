// 二维码：把一段网址变成黑白格子，按 QR Code Model 2 的字节模式写，不依赖别的库。只做到第 20 版，分享图够用了

// 每一版（1–20）里，每块的纠错字节数和块数。M 能多容忍些遮挡，L 装得多
const LEVEL = {
  M: { bits: 0, ecc: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26], blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16] },
  L: { bits: 1, ecc: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28], blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8] },
};
/** 这一版一共能放多少字节 */
function room(v) {
  let n = (16 * v + 128) * v + 64;
  if (v > 1) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v > 6) n -= 36; }
  return n >> 3;
}
const times = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >> 7) * 0x11d) ^ (((b >> i) & 1) * a); return z; };
function correction(data, size) {
  const by = Array(size).fill(0); by[size - 1] = 1;
  for (let i = 0, root = 1; i < size; i++, root = times(root, 2)) for (let j = 0; j < size; j++) by[j] = times(by[j], root) ^ (by[j + 1] ?? 0);
  const rest = Array(size).fill(0);
  for (const b of data) { const k = b ^ rest.shift(); rest.push(0); by.forEach((c, i) => { rest[i] ^= times(c, k); }); }
  return rest;
}
/** 数据加纠错码，按块交错排好 */
function codewords(bytes, v, { ecc, blocks }) {
  const total = room(v), each = ecc[v - 1], n = blocks[v - 1], space = total - each * n, bits = [];
  const put = (value, size) => { for (let i = size - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, space * 8 - bits.length)); put(0, -bits.length & 7);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < space; pad ^= 0xec ^ 0x11) data.push(pad);
  const short = Math.floor(space / n), long = space % n, parts = []; // 后面几块各多一个字节
  for (let i = 0, at = 0; i < n; i++) { const size = short + (i >= n - long ? 1 : 0); parts.push(data.slice(at, (at += size))); }
  const extra = parts.map((p) => correction(p, each)), out = [];
  for (let i = 0; i <= short; i++) for (const p of parts) if (i < p.length) out.push(p[i]);
  for (let i = 0; i < each; i++) for (const e of extra) out.push(e[i]);
  return out;
}
const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
/** 越低越好认：连成长条、成块、像定位角、黑白不匀都扣分 */
function penalty(grid) {
  const n = grid.length; let score = 0, dark = 0;
  for (const line of [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))]) {
    const s = line.map(Number).join("");
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    for (const like of ["10111010000", "00001011101"]) for (let i = s.indexOf(like); i >= 0; i = s.indexOf(like, i + 1)) score += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += grid[y][x]; if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3; }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** 返回一行行的 true/false，true 是黑格。优先用 M，太长换 L，还放不下返回 null。most 是最大版本，第 v 版每边 17+4v 格 */
export function qr(text, most = 20) {
  const bytes = [...new TextEncoder().encode(text)];
  for (const level of [LEVEL.M, LEVEL.L]) for (let v = 1; v <= most; v++) {
    if (bytes.length + (v < 10 ? 2 : 3) > room(v) - level.ecc[v - 1] * level.blocks[v - 1]) continue;
    return draw(codewords(bytes, v, level), v, level.bits);
  }
  return null;
}
function draw(words, v, level) {
  const n = 17 + 4 * v, grid = Array.from({ length: n }, () => Array(n).fill(false)), fixed = Array.from({ length: n }, () => Array(n).fill(false));
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) { grid[y][x] = !!on; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const far = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, far !== 2 && far !== 4); }
  const count = v === 1 ? 0 : Math.floor(v / 7) + 2, step = Math.ceil((4 * v + 4) / (2 * count - 2)) * 2, spots = count ? [6, ...Array.from({ length: count - 1 }, (_, i) => n - 7 - (count - 2 - i) * step)] : [];
  spots.forEach((cx, i) => spots.forEach((cy, j) => { if ((!i && !j) || (!i && j === count - 1) || (i === count - 1 && !j)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => {
    const data = (level << 3) | mask; let rest = data; for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
    const bits = ((data << 10) | rest) ^ 0x5412, bit = (i) => (bits >> i) & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i)); set(8, n - 8, 1);
  };
  format(0);
  if (v > 6) { let rest = v; for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >> 11) * 0x1f25); const bits = (v << 12) | rest; for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (bits >> i) & 1); set(b, a, (bits >> i) & 1); } }
  // 从右下角起，两列一组蛇形往上填
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - i : i; if (!fixed[y][x] && k < words.length * 8) { grid[y][x] = ((words[k >> 3] >> (7 - (k & 7))) & 1) === 1; k++; } } }
  const flip = (mask) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASK[mask](x, y) === 0) grid[y][x] = !grid[y][x]; };
  const scores = MASK.map((_, m) => { flip(m); format(m); const s = penalty(grid); flip(m); return s; }), best = scores.indexOf(Math.min(...scores));
  flip(best); format(best);
  return grid;
}
