---
title: 响应式布局与容器
description: 手机上字小得要放大、页面能左右晃、弹窗底部被地址栏挡住。这篇讲清宽度该由谁决定，以及这些毛病怎么修。
---

# 响应式布局与容器

手机上打开页面，字小得像缩略图，得双指放大才看得清。

页面上能左右拖，右边多出一截空白，底部总有一条横向滚动条。

全屏弹窗在手机上，底部的确定按钮被浏览器工具栏挡住，点不到。

这些问题看着杂，根子是同一个：宽度到底由谁决定。

## 先检查 head 里那一行

字变小这件事，多半不是 CSS 的错。没有 viewport 设置时，手机浏览器会假装自己有 980px 宽，按桌面版排一遍，再整体缩小塞进屏幕。你看到的「字小」，是整页被缩放后的效果。

```html
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

脚手架一般默认有这一行，手写 HTML 时最容易漏。另外不要加 user-scalable=no 去禁止缩放，视力不好的用户要靠它放大。

## 内容像水，容器是杯子

块级元素（div、p、section）默认撑满父容器，高度由内容决定。就像水倒进杯子，杯子多宽，水面就多宽。大多数时候你不用写死宽度，元素自己会适应。

响应式的思路就三条。宽度用百分比、fr、min() 这类相对单位。给容器一个最大宽度，免得大屏上一行字太长。只在布局真放不下时，才用断点改结构。

高度也一样，交给内容决定。内容一变，写死的固定高度不是裁字就是留白。

写死 width: 1200px，等于把水冻成冰块。杯子一小就溢出来，横向滚动条多半就是这么来的。

```css
.page-shell {
  width: min(100% - 32px, 72rem); /* 小屏左右各留 16px，大屏最多 72rem */
  margin-inline: auto;            /* 水平居中 */
}

.article-body {
  max-width: 45rem; /* 正文单独限制行宽，阅读更舒服 */
}
```

min(A, B) 取两者中小的那个。屏幕窄时 100% - 32px 更小，自动留出边距；屏幕宽时 72rem 更小，容器不再变宽。一行代码同时解决贴边和过宽。

正文和页面容器分开设宽。表格、卡片列表可以宽一些，大段文字每行保持在 35～45 个汉字最舒服。

## 让布局自己换行，少写断点

「手机一列、平板两列、电脑三列」这种需求，不一定非要三套媒体查询。

```css
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
  gap: 1rem;
}
```

意思是：每张卡片至少 16rem 宽，容器能放几列就放几列，剩下的空间平分。容器变窄，列数自己减少。里面的 min(16rem, 100%) 是防溢出，屏幕比 16rem 还窄时也撑不破。原理见 [Grid 网格布局](/web/css/grid)。

按钮组、标签列表这类一维排列，Flex 加上 flex-wrap: wrap 就能自动换行：

```css
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}
```

断点也别按设备型号加，要加在内容开始难看的地方：导航挤不下了、两栏正文太窄了、按钮挤在一起点不准了。打开 DevTools 的设备模式，慢慢拖宽度，看哪里开始坏，就在那里加。

断点的数量越少越好。每多一个，就多一种布局要维护、要测。

```css
/* 默认写小屏样式（移动优先），宽度足够时再升级为两栏 */
.page-layout {
  display: grid;
  gap: 2rem;
}

@media (min-width: 56rem) {
  .page-layout {
    grid-template-columns: minmax(0, 1fr) 18rem;
  }
}
```

「移动优先」是小屏样式打底，用 min-width 往上加；「桌面优先」是用 max-width 往下改。前者通常更好维护，因为小屏布局往往更简单，往上加东西比往下拆东西容易。

组件还会碰到另一种情况：同一张卡片，放宽的主栏里该横排，放窄的侧栏里该竖排。媒体查询只看屏幕宽度，做不到这件事。容器查询可以，它让组件根据所在容器的宽度变：

```css
.card-slot {
  container-type: inline-size; /* 声明它是一个可被查询的容器 */
}

.card {
  display: grid;
  gap: 0.75rem;
}

@container (min-width: 30rem) {
  .card {
    grid-template-columns: 8rem 1fr; /* 容器够宽时，图片和文字横排 */
  }
}
```

主流浏览器从 2023 年起都支持容器查询，做可复用组件时优先考虑它。

## 页面能左右晃，是某个元素宽了

手机上页面能左右拖，右边多一截空白，说明有元素比视口宽。常见元凶就这几类：

| 元凶 | 例子 | 修复 |
| --- | --- | --- |
| 写死的宽度 | `width: 400px` | 改成 `max-width: 100%` 或相对单位 |
| `100vw` | 桌面端 `100vw` 包含滚动条宽度，比可用宽度多十几像素 | 用 `100%` 代替 |
| 长单词、长链接 | 一串没有空格的 URL | `overflow-wrap: anywhere` |
| 图片、视频、iframe | 原始尺寸比屏幕宽 | `max-width: 100%; height: auto` |
| 负外边距、绝对定位 | 装饰元素伸出容器 | 父元素 `overflow: hidden` 或 `overflow-x: clip` |

想快速找到它，在控制台跑一段：

```js
const limit = document.documentElement.clientWidth
;[...document.querySelectorAll('body *')]
  .filter((el) => el.getBoundingClientRect().right > limit + 1)
  .forEach((el) => console.log(el))
```

列表里最深的那一层通常就是源头，上面的父元素只是被它撑宽了。

全局再给媒体元素加一层保护：

```css
img,
video,
iframe {
  max-width: 100%;
  height: auto;
}
```

别随手给 html、body 或外层容器加 overflow-x: hidden 把问题盖住。它可能裁掉该显示的内容，还会把元素变成滚动容器，里面的 position: sticky 直接失效。确实要裁装饰元素，用不会产生滚动容器的 overflow-x: clip。

## 100vh 的全屏，总是差一截

全屏弹窗写了 height: 100vh，手机上底部按钮被工具栏挡住，或者页面能多滚出一段。

手机浏览器的地址栏和工具栏，会随着滚动收起、展开。100vh 是按「工具栏收起」时的最大高度算的，工具栏一展开，实际可见区域就比它小。

用动态视口单位 dvh，它跟着工具栏变。老浏览器保留 vh 兜底：

```css
.fullscreen {
  height: 100vh;  /* 不支持 dvh 的浏览器使用这一行 */
  height: 100dvh; /* 支持的浏览器会用这一行覆盖上一行 */
}
```

还有 svh（工具栏展开时的最小高度）和 lvh（工具栏收起时的最大高度）。要高度稳定、不随滚动跳动，用 svh。底部固定按钮还得让开 iPhone 的安全区域，见 [移动端适配](/web/frontend/mobile)。

## 图片加载完，内容往下跳

读着文章，图片一加载，正在看的文字被挤到下面。这叫布局偏移，会算进 CLS（累计布局偏移）这个体验指标。

原因很简单：图片下载完之前，浏览器不知道它多高，只能先按 0 高排版。给宽高属性，或者用 aspect-ratio 预留比例，位置就能提前留好。加载时页面乱跳，用户会点错，也会烦：

```css
.cover {
  width: 100%;
  height: auto;
  aspect-ratio: 1200 / 630;
  object-fit: cover;
}
```

宽表格也一样，硬塞进小屏没法看。别压扁它，包一层能横向滚动的容器：

```css
.table-scroll {
  overflow-x: auto;
}
```

## 出问题先看这几处

- 用 DevTools 的设备模式看 320、375、768，也要看它们之间的宽度。很多问题出在「不是标准机型宽度」的中间状态。
- 拿极端内容测：超长标题、超长英文单词、空列表、只有一条、上百条。
- 出现横向滚动：跑上面那段查找脚本，或者临时给所有元素加 * { outline: 1px solid red; }，看谁伸出了边界。
- 真机复测：dvh、安全区域、工具栏遮挡这几类问题，模拟器经常复现不出来。

## 想接着看

- [Flexbox 弹性布局](/web/css/flexbox)：一维排列与空间分配
- [Grid 网格布局](/web/css/grid)：二维布局与 minmax 的细节
- [移动端适配](/web/frontend/mobile)：安全区域、键盘弹起、点击区域
