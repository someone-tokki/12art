<div align="center">

<a href="https://someone-tokki.github.io/12art/"><img src="docs/cover.png" alt="你的审美最像谁？" width="860"></a>

# 12art

一个艺术审美测评：回答几十个问题，看看你的审美最接近哪个流派、哪些艺术家，适合住在哪座城市。

**[开始测评](https://someone-tokki.github.io/12art/)** ·
[浏览艺术图谱](https://someone-tokki.github.io/12art/graph/) ·
[和其他人对比](https://someone-tokki.github.io/12art/#vs) ·
[English](https://someone-tokki.github.io/12art/?lang=en)

</div>

> **In English:** 12art is an art taste quiz. Answer 40 to 100 questions and see which art movements, artists and ideas your taste is closest to, and which city would suit you. The whole site can be switched to English: [take the quiz](https://someone-tokki.github.io/12art/?lang=en).

## 测评

可以选 40、60 或 100 题，约 5 到 13 分钟。题目每次从 500 道题里随机抽，有文字题，也有两张画二选一的看图题。不需要懂艺术史。

做完后会得到一份报告：

- 你在 10 条审美轴上的位置，以及所在的象限
- 最接近的流派、艺术家和艺术主张
- 适合居住的城市、推荐的美术馆和近期展览
- 可以保存的分享图片，还能和朋友或艺术家逐轴对比，最多 4 个人

<img src="docs/report.jpg" alt="测评报告：最接近的流派和十条审美轴" width="860">

分享图片的十条色带就是十条审美轴，颜色从得分里算，每个人的都不一样：

<img src="docs/share.jpg" alt="个人分享图：十条网点色带和结果" width="420"> <img src="docs/compare.jpg" alt="对比图：两个名字叠印，下面是相似度" width="420">

### 十条轴

| 方面 | 轴 | 一端 | 另一端 |
|---|---|---|---|
| 造型 | 形象 | 写实 | 抽象 |
| 造型 | 构图 | 规整 | 自由 |
| 造型 | 繁简 | 极简 | 繁复 |
| 氛围 | 色彩 | 克制 | 浓烈 |
| 氛围 | 情绪 | 宁静 | 激烈 |
| 氛围 | 题材 | 日常 | 幻想 |
| 观念 | 目的 | 自足 | 介入 |
| 观念 | 创作 | 理性 | 直觉 |
| 观念 | 传统 | 传承 | 革新 |
| 观念 | 价值 | 技艺 | 观念 |

## 艺术图谱

226 个流派、1,439 位艺术家、3,004 件作品、108 个艺术主张和 141 座城市，都放在同一张图里。左右是时间，上下是地区，用师承、影响和反对的关系连起来。可以缩放、搜索，也可以按地区和职业筛选。

<img src="docs/graph.jpg" alt="艺术图谱：左右为时间，上下为地区" width="860">

每位艺术家都有自己的页面，写着介绍、代表作品、审美数值和相似的人。

<img src="docs/artist.jpg" alt="葛饰北斋的页面，有介绍和代表作品" width="860">

## 中英文

右上角可以切换中文和英文，第一次打开时按浏览器的语言选。题目、报告、图谱、搜索和分享图片都有英文。艺术家的长篇介绍还只有中文，英文页面里显示一句短评，再按图谱里的关系写一段。

## 在自己的电脑上运行

需要 [Node.js](https://nodejs.org/) 18 或更新的版本，不用安装别的东西。

```bash
git clone https://github.com/someone-tokki/12art.git
```

```bash
cd 12art && node server.mjs
```

然后打开 <http://127.0.0.1:4174/>。

改了 `data/` 里的内容后，先算坐标，再检查：

```bash
node scripts/layout.mjs && node scripts/check.mjs
```

<details>
<summary>文件夹里有什么</summary>

| 位置 | 内容 |
|---|---|
| `index.html`、`quiz/` | 主页、测评、报告和对比 |
| `graph/` | 艺术图谱 |
| `artist/` | 艺术家页面 |
| `lib/` | 计分、匹配、搜索和展览 |
| `data/` | 图谱、题库、作品和美术馆资料，英文在 `data/en/` |
| `scripts/` | 整理和检查数据的脚本 |
| `server.mjs` | 本机小服务，能更新展览，也能带密钥查更多来源 |

推送到 `main` 后，GitHub Actions 会先检查数据，通过才更新网站。

</details>

## 隐私

- 答案、结果和选的语言只存在你的浏览器里，分享图片在本机生成，不上传。
- 结果链接把数值放在网址的 `#` 后面，不会发给服务器。拿到链接的人能看到结果。分享图片上的二维码就是这个链接，对比图的还带着名字。
- 查近期展览时只发送日期；点“扩大搜索”时只发送搜索的名字。
- 线上扩大搜索时，史密森尼学会和巴黎博物馆联盟由放在 Cloudflare 的小后台代查，搜索的名字会经过它。查到的结果在那里暂存，第二天有人再查同一来源时删掉；不记录是谁搜的，也不发送答案和得分。
- 作品图片直接从维基共享资源载入。

## 资料和版权

- **作品资料**：[M+](https://github.com/mplusmuseum)、[MoMA](https://github.com/MuseumofModernArt/collection)、[Tate](https://github.com/tategallery/collection)、[国立台湾美术馆](https://data.gov.tw/dataset/35289)、[惠特尼美术馆](https://github.com/whitneymuseum/open-access)、[美国国家美术馆](https://github.com/NationalGalleryOfArt/opendata)和 [Wikidata](https://www.wikidata.org/)，各按原来的许可使用。
- **展览**：克利夫兰艺术博物馆、芝加哥艺术博物馆、惠特尼美术馆、[巴黎市开放数据](https://opendata.paris.fr/explore/dataset/que-faire-a-paris-/)（ODbL）、台湾文化部，以及中国大陆、香港和日本各馆的官网。
- **图片**：只显示公版或 CC 授权的图片，由[维基共享资源](https://commons.wikimedia.org/)提供。仍受保护的作品不放图，只给出链接。
- **审美数值**：是编辑判断，不是艺术家本人的表态。结果只供参考，重测时会有变化。

这是非商业的个人项目，灵感来自 [12 Axes](https://12axes.vercel.app/)，主题、题目、数据、文案和代码都是自己的，和它没有从属关系。

本仓库暂未选用开源许可证。想使用其中的内容，请先[开一个 issue](https://github.com/someone-tokki/12art/issues) 说明。
