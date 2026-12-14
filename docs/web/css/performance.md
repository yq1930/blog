---
title: CSS 性能优化
description: 页面迟迟不画、滚动一卡一卡，CSS 的性能问题分加载和运行两段。讲清白屏、字体闪烁、强制布局怎么修。
---

# CSS 性能优化

手机打开一个落地页，白屏了两秒才出现内容。另一个页面更怪，标题先空着一块，过一会儿文字出现，字体还闪一下。滚动的时候，卡片一卡一卡地跟上。

打开 Performance 面板，长任务里全是 Layout。Network 里，一个中文字体文件有 4 MB。

CSS 的性能问题就这两类：加载阶段的阻塞，运行阶段的重复计算。先分清是哪一类，再动手。盲目给所有元素加 `will-change`、到处改选择器，往往没什么用。

## 浏览器的三道工序

浏览器把 HTML 和 CSS 变成画面，要经过这几步：

```text
HTML → DOM 树 ┐
              ├→ 样式计算 → 布局 → 绘制 → 合成 → 屏幕
CSS  → 样式表 ┘              ↑重排    ↑重绘   ↑仅合成
```

布局也叫重排。它要重新量每件家具的尺寸、重新摆位置。一件家具变大，周围的都得挪，这是最贵的一步。

绘制也叫重绘。位置没变，只是重新刷墙换颜色，成本中等。合成就便宜，像在透明玻璃上挪贴纸，墙和家具都不用动。

所以改什么属性，决定了要重做哪几步：

| 操作 | 触发 |
| --- | --- |
| 改 `transform`、`opacity` | 只合成 |
| 改 `color`、`background`、`box-shadow` | 绘制 + 合成 |
| 改 `width`、`height`、`margin`、`top`、字号；插入删除元素 | 布局 + 绘制 + 合成 |

改一个 `width` 要连走三步，改 `transform` 只走最后一步。想让动画便宜，答案就在这里。

## 加载阶段：白屏、字体和几 MB 的中文字库

### CSS 没到，页面不敢画

浏览器在 CSS 下载并解析完之前，不会渲染页面。这是故意的。先用无样式的 HTML 画一遍，等 CSS 到了再重排，用户会看到页面剧烈闪一下。

代价是 CSS 越大、请求越慢，白屏越久。思路就一句：首屏要的 CSS 尽快给，用不到的往后放。

- 构建时合并、压缩，减少请求数和体积。
- 别在 CSS 里写 `@import`。浏览器下载完当前文件、解析到 `@import` 才发现还有依赖，再发一次请求，成了串行等待。交给构建工具合并。
- 按需加载。路由级代码分割会让每个页面只加载自己的 CSS。
- 非关键样式别阻塞。打印样式加 `media="print"`，浏览器会低优先级下载，不阻塞首屏。

```html
<link rel="stylesheet" href="/assets/app.css" />
<link rel="stylesheet" href="/assets/print.css" media="print" />
```

对首屏特别敏感的落地页，可以把首屏用到的那点关键 CSS 直接内联在 `<head>` 里，剩下的再异步加载。判断标准是：去掉它，首屏会不会立刻变形。

### 字体先空白，再跳一下

页面打开，标题位置空了一两秒才出现文字。慢网络下更久。或者文字先用系统字体显示，过一会儿闪一下换成另一种字体，整段换行位置都变了。

原因是自定义字体没下载完。浏览器要么先隐藏文字等字体（FOIT），要么先用备用字体显示、下载完再替换（FOUT）。替换时两种字体宽度不同，布局就跳。

```css
@font-face {
  font-family: 'BrandSans';
  src: url('/fonts/brand-sans.woff2') format('woff2');
  font-display: swap; /* 先用备用字体显示，不让用户看空白 */
}
```

- `font-display: swap` 保证文字始终可见。
- 首屏标题用到的关键字体可以 `<link rel="preload" as="font" type="font/woff2" crossorigin>` 提前下载。`crossorigin` 不能省，否则会下载两次。
- 选一个和自定义字体宽度接近的备用字体，减少替换时的跳动。

### 中文字体别全量下载

为了标题好看引入一款中文字体，首页体积暴涨，手机上标题半天出不来。

英文字体几百个字符就够。中文字体动辄几万个汉字，单个文件几 MB 很常见。

- 能用系统字体就用系统字体。`-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif` 在各平台效果都不错，零下载。
- 只用在少量固定文字上（Logo、标题），用字体子集工具只留实际用到的字，体积能从几 MB 降到几十 KB。
- 必须全量使用，就选支持按 `unicode-range` 分片的字体服务。浏览器只会下载页面上出现的字所在的分片。

## 运行阶段：读写交替，布局算了几百遍

正常情况下，你连着改样式，浏览器会攒起来，下一帧统一算布局。

但如果你改完样式立刻读布局信息，比如 `offsetWidth`，浏览器为了给你准确的值，只能马上算一遍。这叫**强制同步布局**。

给列表里每一项设置高度，列表有几百项时，页面明显卡顿：

```js
// ❌ 读和写交替：每次循环都触发一次完整的布局计算
for (const el of items) {
  el.style.height = `${el.offsetWidth * 0.75}px` // 读 offsetWidth → 写 height → 下一轮再读……
}
```

第一轮写了 `height`，布局就脏了。第二轮读 `offsetWidth`，浏览器只好立刻重新布局。几百项就是几百次布局，这叫**布局抖动**（layout thrashing）。

修法是先把要读的读完，再统一写：

```js
// ✅ 先批量读，再批量写：整个过程只布局一次
const widths = items.map((el) => el.offsetWidth)
items.forEach((el, i) => {
  el.style.height = `${widths[i] * 0.75}px`
})
```

会触发强制布局的读取有这些：`offsetWidth/Height/Top/Left`、`clientWidth/Height`、`scrollTop/scrollHeight`、`getBoundingClientRect()`、`getComputedStyle()`。

当然，这个例子最好的写法是根本不用 JS。`aspect-ratio: 4 / 3` 就能让高度跟着宽度走。

## 运行阶段：滚动、毛玻璃和长页面

### 滚动时每一帧都在量布局

页面上有“滚到某处显示返回顶部”“元素进视口播动画”这类功能，滚动时明显掉帧。

```js
// ❌ 滚动时每一帧都读布局，还可能触发多次
window.addEventListener('scroll', () => {
  for (const el of sections) {
    if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('is-visible')
  }
})
```

`scroll` 事件触发得非常频繁。每次都对很多元素调 `getBoundingClientRect()`，再配合改类名，就成了反复的读写交替。

判断“元素是否进入视口”交给 `IntersectionObserver`。浏览器会在合适的时机异步通知你，不用你在滚动里反复测量：

```js
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add('is-visible')
      observer.unobserve(entry.target) // 只需要触发一次
    }
  }
})

sections.forEach((el) => observer.observe(el))
```

确实需要监听滚动时，加上 `{ passive: true }` 告诉浏览器你不会阻止滚动。再用 `requestAnimationFrame` 把处理合并到每帧一次。

### 毛玻璃和大阴影在低端机上很贵

电脑上很流畅的页面，中低端安卓手机上滚动卡，特别是有固定顶栏的页面。

`backdrop-filter: blur()`（毛玻璃）、大范围的 `box-shadow`、`filter` 都是绘制成本很高的效果。固定在顶部的毛玻璃顶栏，滚动的每一帧都要重新模糊它后面的内容。

性能敏感的地方就降级。半透明纯色背景代替毛玻璃，减小阴影的模糊半径。或者只在高性能设备上开这些效果。

### 长页面让浏览器跳过看不见的部分

```css
.feed-item {
  content-visibility: auto;            /* 不在屏幕附近的元素，跳过布局和绘制 */
  contain-intrinsic-size: auto 320px;  /* 预估高度，避免滚动条跳动 */
}
```

`content-visibility: auto` 对很长的列表、文档效果明显。必须给 `contain-intrinsic-size` 当占位高度，否则浏览器把屏幕外元素当成 0 高度，滚动条会忽长忽短。

独立的小部件（卡片、第三方挂件）可以用 `contain: layout paint`，告诉浏览器它内部的变化不影响外面，缩小每次重算的范围。

### 选择器通常不是瓶颈

浏览器从右往左匹配选择器，`.nav *` 这类写法确实更慢。但在现代浏览器里，选择器匹配很少成为真正的瓶颈。

保持两个习惯就够了：关键选择器用类名，嵌套不超过 3 层。精力先花在前面几个问题上。

## 出问题先看这几处

- 白屏久：用 Lighthouse 跑一次，看 “Eliminate render-blocking resources” 里列了哪些 CSS 和字体；在 Network 面板看它们的大小和加载时机。
- 文字跳动、布局偏移：DevTools 的 Rendering 面板勾选 Layout Shift Regions，发生偏移的区域会闪蓝色。
- 交互卡顿：Performance 面板录制，找长任务里的紫色 Layout 块。强制同步布局的地方会有 “Forced reflow” 警告，并指向触发它的代码行。
- 滚动卡顿：Rendering 面板勾选 Paint flashing，看滚动时哪些区域在不停重绘。

## 想接着看

- [动画与过渡](/web/css/animation)：为什么 `transform` 动画更流畅
- [性能与加载体验](/web/frontend/performance)：LCP、CLS、INP 等指标怎么看
- [事件循环与执行模型](/web/JavaScript/event-loop)：长任务如何阻塞交互
