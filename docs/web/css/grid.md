---
title: Grid 网格布局
description: 先画格子再放内容。这篇讲清轨道、fr、auto-fit 怎么工作，以及 1fr 被长代码撑宽这类问题怎么修。
---

# Grid 网格布局

给文章页做布局。左边正文，右边 18rem 的侧栏。用 grid 两行 CSS 写完，看着很干净。

后来发了一篇带长代码的文章。页面横向滚动条冒出来了，侧栏被顶出屏幕。打开 DevTools 看，主栏比整个视口还宽。

这类问题不是 grid 写错了，是它的默认行为和你以为的不一样。先把「画格子」这件事搞清，剩下的就好办了。

## 先画格子，再放东西

Grid 是专门做二维布局的工具，同时控制行和列。页面骨架、卡片矩阵、表单的标签与输入框对齐，用它都比 Flexbox 省事。

它的工作方式像停车场。先在地上画好线，定义好行和列。车进来后按顺序一个格子一个格子停进去。

```text
     线1      线2            线3      线4
      │ 200px │     1fr      │ 200px │
线1 ──┼───────┼──────────────┼───────┼──
      │  ①   │      ②      │  ③   │   ← 第 1 行轨道
线2 ──┼───────┼──────────────┼───────┼──
      │  ④   │      ⑤      │  ⑥   │   ← 第 2 行轨道
线3 ──┴───────┴──────────────┴───────┴──
```

四个概念要分清。轨道是一整行或一整列，比如上图中间那列 `1fr`。网格线是轨道之间的分隔线，从 1 开始编号，跨列跨行时用它定位。单元格是一行和一列交叉的格子。区域是几个相邻单元格拼成的矩形，可以起名字。

```css
.grid {
  display: grid;
  grid-template-columns: 200px 1fr 200px; /* 画三列 */
  gap: 1rem;                              /* 格子之间的间距 */
}
```

子元素不用写任何定位代码，会自动按顺序填进格子。放不下就自动新开一行。

## fr 是「剩下的空间分几份」

`fr` 是 Grid 最常用的单位。它表示剩余空间的份数。剩余空间等于容器宽度，减去固定宽度的列和间距。

```css
.three-col {
  display: grid;
  grid-template-columns: 1fr 2fr 1fr; /* 剩余空间按 1:2:1 分配 */
}
```

单位怎么选，看这张表：

| 单位 | 含义 | 适合 |
| --- | --- | --- |
| `px` / `rem` | 固定长度 | 侧栏、图标列 |
| `fr` | 剩余空间的份数 | 主区、等分列 |
| `auto` | 由内容决定 | 标签列、按钮列 |
| `minmax(a, b)` | 最小 a、最大 b | 响应式列 |

## 1fr 为什么会被长代码撑破

回到开头那个页面。布局代码是这样的：

```css
.page {
  display: grid;
  grid-template-columns: 1fr 18rem;
}
```

问题出在 `1fr` 身上。它其实是 `minmax(auto, 1fr)` 的简写。它的最小值是 `auto`，也就是不能比内容的最小宽度更窄。

一行不能断开的长代码，最小宽度就是整行代码的宽度。于是这一列被撑开了。这和 Flexbox 里 `min-width: auto` 是同一类问题。

修法是把最小值明确设为 0：

```css
.page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 18rem;
}

.page pre {
  overflow-x: auto; /* 代码块自己横向滚动，而不是撑开页面 */
}
```

放内容长度不可控的列时，比如正文、表格、代码，用 `minmax(0, 1fr)` 代替 `1fr`。

## 卡片网格，不用写媒体查询

```css
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
  gap: 1rem;
}
```

从里往外读。`minmax(16rem, 1fr)` 表示每列最少 16rem，最多平分剩余空间。`repeat(auto-fit, ...)` 表示在容器里尽可能多放这样的列。容器变窄，放不下就自动减少列数，一个断点都不用写。

外面那层 `min(16rem, 100%)` 是给窄屏兜底的。

为什么需要它？`minmax(16rem, 1fr)` 的最小值是 16rem，也就是 256px。容器扣掉内边距后如果比 256px 还窄，一列也放不下，可这一列又必须至少 256px，于是溢出屏幕。换成 `min(16rem, 100%)` 之后，容器够宽时是 16rem，比 16rem 还窄时就是容器的 100%。

还有另一种情况。搜索结果只有两条时，两张卡片各占半个屏幕，图片被拉伸得很难看。原因是 `auto-fit` 会把没用到的空列折叠掉，再把空间分给现有卡片。

```text
容器能放 4 列，但只有 2 张卡片：

auto-fit:  [   卡片 1    ][   卡片 2    ]       空列被折叠，卡片拉伸
auto-fill: [ 卡片1 ][ 卡片2 ][      ][      ]   空列保留，卡片保持宽度
```

希望卡片宽度稳定，就改用 `auto-fill`。或者给最大值设上限，比如 `minmax(min(16rem, 100%), 20rem)`，再用 `justify-content` 控制整体对齐。

## 用区域名字搭页面骨架

```css
.page {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  grid-template-rows: auto 1fr auto;
  grid-template-areas:
    "header  header"
    "sidebar main"
    "footer  footer";
  min-height: 100dvh;
}

.page__header  { grid-area: header; }
.page__sidebar { grid-area: sidebar; }
.page__main    { grid-area: main; }
.page__footer  { grid-area: footer; }

/* 窄屏：改成单列，只需要重画这张图 */
@media (max-width: 48rem) {
  .page {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      "header"
      "main"
      "sidebar"
      "footer";
  }
}
```

调整布局时只改「图」，子元素的代码一行都不用动。

`grid-template-areas` 的规则很严。任何一条不满足，整条声明都会被浏览器丢弃。每行字符串的单元格数量必须相同，并且等于列数。同名区域必须连成一个矩形，不能是 L 形或者断开的。空单元格用 `.` 表示，不能留空。

声明被丢弃后，子元素的 `grid-area` 找不到对应区域，全部按默认规则排成一列。浏览器不会报错，你只会觉得 Grid 完全没生效。

在 DevTools 的 Styles 面板里，无效的声明会被划掉，并带一个黄色警告图标。看到它就说明区域定义写错了。修改区域定义时，逐行数一下单元格数量。

## 跨行跨列，还有隐式行

```css
.featured {
  grid-column: span 2; /* 跨 2 列 */
}

.hero {
  grid-column: 1 / -1; /* 从第 1 条线到最后一条线，即占满整行 */
}
```

`-1` 表示最后一条网格线。`1 / -1` 是「占满一整行」的常用写法。

子元素数量超出你定义的行数时，浏览器会自动创建隐式行。它们的高度默认由内容决定。需要统一高度时，用 `grid-auto-rows` 设置：

```css
.gallery {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-auto-rows: 12rem; /* 自动生成的行都是 12rem 高 */
}
```

慎用 `grid-auto-flow: dense` 和 `order`。`dense` 会让后面的小元素回填前面的空隙，`order` 会改变显示顺序。它们只改变视觉顺序，不改变 DOM 顺序。用键盘 Tab 浏览或使用读屏软件的用户，会按 DOM 顺序在页面上跳来跳去。内容的阅读顺序有意义时，就别用它们打乱。

## Grid 还是 Flexbox

判断标准很简单。需要行和列同时对齐，用 Grid。只沿一个方向排开，用 Flexbox。

页面骨架（头部、侧栏、主区、页脚）、卡片矩阵、相册、表单的「标签 + 输入框」对齐，这些用 Grid。导航条、按钮组、标签列表、一行内的对齐和间距分配，这些用 Flexbox。

两者经常嵌套使用。Grid 搭骨架，骨架里的导航条用 Flexbox。

## 出问题先看这几处

- 打开 Grid 可视化。DevTools 的 Elements 面板里，Grid 容器旁边有 `grid` 标记。点一下，页面上会画出网格线、线编号和区域名称，一眼就能看出元素落在了哪个格子。
- 列被撑宽：选中那一列里的元素，看是哪个子元素的内容最宽。把 `1fr` 改成 `minmax(0, 1fr)` 验证。
- 布局整体失效：在 Styles 面板找有没有被划掉、带警告图标的 `grid-template-*` 声明。
- 用不同数量的数据测试：0 条、1 条、2 条、刚好一行、多行。`auto-fit` 和 `auto-fill` 的差异只在数量少时出现。

## 想接着看

- [Flexbox 弹性布局](/web/css/flexbox)：`min-width: auto` 的同类问题
- [响应式布局与容器](/web/css/layout)：容器查询与断点
- [可访问性实战](/web/frontend/accessibility)：视觉顺序与键盘顺序
