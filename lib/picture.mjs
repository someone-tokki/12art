// 维基共享资源的图片。图片不存在本站：数据里只记文件名（image）和文件名编码的前两位（hash），用到时才去取。
export const commons = (file, width) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`;
export const commonsPage = (file) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(" ", "_"))}`;
/** 直接取缩略图更快；没有 hash 的（tif、svg 等）走跳转地址 */
export const direct = (w, width) => { const f = encodeURIComponent(w.image.replaceAll(" ", "_")); return w.hash ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${w.hash[0]}/${w.hash}/${f}/${width}px-${f}` : commons(w.image, width); };
/** 给 img 装上图片：先直接取，不行再走跳转地址，还不行就调用 fail。不带来源网址 */
export function picture(img, w, width, fail) {
  img.referrerPolicy = "no-referrer";
  img.onerror = () => { img.onerror = fail ?? null; img.src = commons(w.image, width); };
  img.src = direct(w, width);
  return img;
}
