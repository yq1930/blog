---
title: CSS 变量与主题系统
description: CSS 变量像电子价签，改一处全站一起变。讲清它和 Sass 变量的区别、令牌分层、主题切换，以及变量不生效时怎么查。
---

# CSS 变量与主题系统

项目做久了，你会在样式里看到几百个 `#123642`、`16px`、`8px`。品牌色一换，全局搜索替换，总有几处漏掉。做暗色模式时更明显：一堆写死的颜色怎么都变不过来。

CSS 变量（自定义属性）就是干这个的：把颜色、间距、字号这些设计决定集中定义成**令牌**（token），组件只引用令牌。改一处，全站一起变。

## 它和 Sass 变量的区别，在于值什么时候定下来

Sass、Less 的变量像印好的价格标签：编译时就被替换成具体的值，生成的 CSS 里已经没有变量了。运行时想改，只能重新编译。

CSS 变量像超市的电子价签：变量本身一直存在浏览器里，后台改一个价格，所有价签同时更新。

```css
:root {
  --color-primary: #123642; /* 定义：名字必须以两个短横线开头 */
}

.button {
  background: var(--color-primary); /* 使用 */
}
```

它还有两个特性，绕不开：

- 会继承。定义在父元素上的变量，所有后代都能用；定义在 `:root`（即 `<html>`）上，就是全局可用。
- 可以局部覆盖。在某个元素上重新定义同名变量，只影响它和它的后代。主题切换就是靠这一点。

## 从散落的魔法值到一套令牌

直接把颜色写进选择器，就是所谓的魔法值。你只能从字面上猜它为什么是这个颜色，改的时候也不知道还有多少处在用它。

```css
/* ❌ 散落各处的魔法值 */
.header { background: #123642; padding: 16px 24px; }
.card { border: 1px solid #123642; padding: 24px; }

/* ✅ 集中定义，分散使用 */
:root {
  --color-primary: #123642;
  --space-4: 1rem;
  --space-6: 1.5rem;
  --radius-md: 8px;
}

.header { background: var(--color-primary); padding: var(--space-4) var(--space-6); }
.card { border: 1px solid var(--color-primary); padding: var(--space-6); border-radius: var(--radius-md); }
```

命名要描述**用途**，不要描述**外观**：叫 `--color-primary`，不叫 `--color-dark-blue`。品牌色可能从蓝换成绿，但「主色」这个用途不会变。

## 令牌分两层，组件只碰语义层

```css
:root {
  /* 基础层：调色板，回答“我们有哪些颜色”，组件不直接用 */
  --blue-700: #123642;
  --blue-900: #0d2734;
  --gray-200: #e5e7eb;
  --gray-500: #6b7280;

  /* 语义层：回答“这个颜色用在哪”，组件只用这一层 */
  --color-primary: var(--blue-700);
  --color-text: var(--blue-900);
  --color-text-muted: var(--gray-500);
  --color-border: var(--gray-200);
  --color-bg: #ffffff;
}
```

分层的好处是各管一层。换品牌色只改基础层；做暗色模式时只改语义层的指向；组件代码一行不用动。

## 切主题，换的是语义层的指向

```css
:root {
  --color-bg: #ffffff;
  --color-text: #0d2734;
}

[data-theme='dark'] {
  --color-bg: #0d2734;
  --color-text: #e7f4ef;
}

body {
  background: var(--color-bg);
  color: var(--color-text);
}
```

```js
document.documentElement.dataset.theme = 'dark' // 一行切换整站主题
```

切换时组件不需要重新渲染，浏览器拿变量的新值重新算样式就行。暗色模式的完整做法（跟随系统、避免闪烁、对比度）见 [颜色与暗色模式](/web/css/color-and-dark-mode)。

组件也可以把可定制项暴露成变量：

```css
.badge {
  --badge-bg: var(--color-primary); /* 组件内部的默认值 */
  background: var(--badge-bg);
}

/* 使用方只改变量，不需要知道组件内部结构 */
.sidebar .badge {
  --badge-bg: var(--color-text-muted);
}
```

这比父组件用 `:deep()` 去改子组件内部的类名可靠得多。组件内部结构怎么改，只要变量名不变，定制就不会失效。

## 变量不生效的三种情况

三种都很难查，因为浏览器一条报错都没有。

### 拼错了，样式静默失效

按钮的背景色突然变成透明，控制台干干净净。

```css
.button {
  background: var(--color-primry); /* 少了一个 a */
}
```

引用一个不存在的变量不会报错。这条声明在计算时被当作无效，属性退回默认值：`background` 变透明，`color` 则继承父元素。

DevTools 的 Styles 面板里，引用未定义变量的地方会有提示，悬停能看到值是「未定义」，顺着它改拼写。要防止再犯，令牌集中在一个文件里定义，编辑器能给 `var(--` 自动补全；再用 stylelint 插件（比如 `stylelint-value-no-unknown-custom-properties`）在提交前检查未定义变量。

::: warning
`var(--x, 默认值)` 里的默认值只在变量**未定义**时生效。它能防止样式完全失效，也会让拼写错误更难被发现。
:::

### 弹窗拿不到页面上定义的变量

主题变量定义在 `.app` 上，页面里一切正常，但弹窗、下拉菜单、提示框全都没有主题色。

CSS 变量靠继承传递。弹窗组件通常用 Vue 的 `<Teleport>` 或 React 的 Portal 渲染到 `<body>` 下面，它已经不是 `.app` 的后代，自然继承不到：

```text
html
└── body
    ├── div.app  ← 变量定义在这里
    │   └── 页面内容（能拿到变量）
    └── div.modal ← 被传送到 body 下（拿不到变量）
```

修法很简单：全局令牌定义在 `:root` 上；需要切主题时，把 `data-theme` 也加在 `<html>` 上，而不是某个容器上。

### 变量里存数字，拼单位不生效

想用变量控制尺寸，写了 `width: var(--size)px`，宽度完全没生效。

```css
:root { --size: 16; }
.icon { width: var(--size)px; } /* ❌ 结果是 "16 px"，不是 "16px" */
```

`var()` 替换之后，变量值和后面的 `px` 是两个独立的部分，不会被拼成一个带单位的数值。修法是用 `calc()` 乘上单位：

```css
.icon { width: calc(var(--size) * 1px); }
```

更简单的做法是变量直接带单位，写成 `--size: 16px`。只有需要用同一个数字做不同计算（比如同时算宽度和动画时长）时，才存纯数字。

## 暗色模式下总有几处不变色

切到暗色模式后，大部分页面正常，但某些按钮、分割线、表格背景还是亮色。原因很直白：这些组件里写死了颜色，没有引用令牌。

修法是全局搜索 `#`、`rgb(`、`hsl(` 这些颜色写法，把它们替换成语义令牌。再用 stylelint 的 `color-no-hex` 等规则，禁止在令牌文件之外写颜色字面量，新代码从源头就不会再写死。

## 用 JS 改变量，是 Sass 做不到的

CSS 变量可以在运行时读写：

```js
// 用户拖动调整侧栏宽度
layout.style.setProperty('--sidebar-width', `${width}px`)

// 读取变量的当前值
getComputedStyle(document.documentElement).getPropertyValue('--color-primary')
```

```css
.layout { grid-template-columns: var(--sidebar-width, 240px) minmax(0, 1fr); }
```

性能上要留意：变量设在哪个元素上，浏览器就要重新计算这个元素和它所有后代的样式。拖动、动画这类高频更新，把变量设在**离使用者最近的元素**上，不要设在 `:root`。

## 出问题先看这几处

- 样式不对：选中元素，在 Computed 面板看最终值；在 Styles 面板把鼠标悬停在 `var(--xxx)` 上，看它解析成什么。
- 变量没生效：确认元素是不是在定义变量的元素的后代里，弹窗和 Teleport 最容易出问题。
- 某个主题下颜色不对：在 Elements 面板给 `<html>` 切一下 `data-theme`，逐个组件检查；顺手搜一下代码里写死的颜色。

## 想接着看

- [颜色与暗色模式](/web/css/color-and-dark-mode)：主题切换的完整做法
- [BEM 命名规范](/web/css/BEM规范)：组件命名与可定制项
- [CSS 架构与组织](/web/css/architecture)：令牌文件放在哪一层
