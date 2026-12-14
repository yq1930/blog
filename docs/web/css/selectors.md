---
title: 现代 CSS 选择器
description: 选择器决定样式落在谁身上。这篇讲从右往左的匹配顺序、:is 的优先级陷阱，以及触屏 hover 和焦点框怎么处理。
---

# 现代 CSS 选择器

设计稿上有张卡片，鼠标移上去会浮起来。你在 `.card:hover` 里写了上浮加阴影，桌面浏览器上很顺。上线后手机用户点一下卡片，它就卡在浮起状态，直到点页面别处才恢复。

选择器决定样式落在谁身上。这几年 CSS 多了 `:is()`、`:where()`、`:has()` 这些，很多以前要写 JS 的效果，现在一行 CSS 就能做。但用得不对，问题也不好查。

## 浏览器从右往左匹配

看到 `.nav .item a`，浏览器不是先找 `.nav` 再往里找。它先找出页面上所有 `a`，再逐个往上检查：父级里有没有 `.item`，再往上有没有 `.nav`。

```text
.nav  .item  a
  ③     ②    ①   ← 匹配顺序：从最右边的“关键选择器”开始
```

所以最右边那段（关键选择器）最影响匹配成本。`.nav *` 意味着先把页面上所有元素都拿到，再逐个检查。

不过实际项目里，选择器性能问题远没有优先级问题常见。记住两条就够：嵌套不超过 3 层，关键选择器尽量是一个类名。

## 几个好用的新选择器

| 选择器 | 作用 | 典型用途 |
| --- | --- | --- |
| `:is(A, B)` | 匹配任意一个，优先级取参数里最高的 | 简化冗长的分组 |
| `:where(A, B)` | 同 `:is`，但优先级永远是 0 | 写容易被覆盖的默认样式 |
| `:has(...)` | 选择包含某种子元素的元素 | 父元素根据内容改变样式 |
| `:not(A)` | 排除 | 除了最后一项都加分割线 |
| `[attr^="x"]` | 属性以 x 开头 | 外部链接、文件类型图标 |
| `:focus-visible` | 只在键盘聚焦时匹配 | 焦点样式 |

```css
/* :is 收敛重复的选择器 */
.article :is(h2, h3, h4) { scroll-margin-top: 4rem; }

/* :where 写默认样式，任何类名都能轻松覆盖 */
:where(.prose) a { color: var(--color-primary); }

/* :has 让父元素根据子元素变化：勾选了的选项卡片高亮 */
.option:has(input:checked) { border-color: var(--color-primary); }

/* 表单里有无效输入时，提交按钮变灰 */
form:has(:invalid) .submit { opacity: 0.6; }

/* 除最后一项外都加分割线 */
.list > li:not(:last-child) { border-bottom: 1px solid var(--color-border); }
```

`:has()` 是这几年最有用的 CSS 能力之一。以前「父元素跟着子元素状态变」只能靠 JS 切类名，现在纯 CSS 就能做。主流浏览器在 2023 年底都已支持。它有一个限制：`:has()` 不能嵌套在另一个 `:has()` 里。

## 用了 :is()，样式覆盖不掉

主题里写了一条导航链接的样式，页面里想覆盖它，写了 `.nav-link--active { color: red }`，怎么都不生效。

```css
:is(#site-nav, .side-nav) a { color: var(--color-text); }
```

因为 `:is()` 的优先级取参数里最高的那个。这里有个 `#site-nav`，整条规则的优先级就变成 (1, 0, 1)，任何只靠类名的规则都赢不了。

给别人用的默认样式，外面包一层 `:where()`。它的优先级永远是 0：

```css
:where(#site-nav, .side-nav) a { color: var(--color-text); } /* 优先级 (0, 0, 1) */
.nav-link--active { color: var(--color-primary); }           /* 轻松覆盖 */
```

优先级的三个数字，依次是 ID 数、类（属性、伪类）数、标签（伪元素）数。从左往右逐位比较，前一位大就赢。

组件库、主题、reset 的默认样式，一律用 `:where()` 包起来。自己的样式里也别用 ID 选择器。

## :nth-child(2) 数错了

列表顶部有一个分组标题，`.item:nth-child(2)` 想选中第二个 `.item`，结果选中的是第一个。

```html
<ul>
  <li class="list-title">分组 A</li>
  <li class="item">第一项</li>  <!-- 被 .item:nth-child(2) 选中 -->
  <li class="item">第二项</li>
</ul>
```

因为 `:nth-child(2)` 数的是所有兄弟元素里的第 2 个，再检查它有没有 `.item` 类。它不是「`.item` 里的第 2 个」。`:nth-of-type` 也帮不上忙，它按标签名计数，这里大家都是 `li`。

现代浏览器支持 `of S` 语法，表示在匹配 S 的元素里计数：

```css
li:nth-child(2 of .item) { font-weight: 600; } /* 真正的第二个 .item */
```

要兼容旧浏览器，更稳的办法是调整结构（把标题移出列表），或者直接给目标元素加类名。结构一变，`nth-child` 的数字就得跟着改，这也是它脆的地方。

## 手机上 hover 粘住不走

卡片的 hover 效果是上浮加阴影。在手机上点一下卡片，它就一直保持上浮状态，直到点击页面其他地方。

触屏设备没有「鼠标悬停」。浏览器为了兼容，会在点击时触发 `:hover`，并一直保持到下一次点击别处。

所以只在真正支持悬停的设备上启用 hover：

```css
@media (hover: hover) and (pointer: fine) {
  .card:hover {
    transform: translateY(-4px);
    box-shadow: var(--shadow-lg);
  }
}
```

点击反馈用 `:active`。它在手指按下时生效，抬起就消失。

## 去掉了焦点框，键盘用户就迷路

设计觉得点击按钮时出现的那圈蓝色外框不好看，于是全局加了 `*:focus { outline: none }`。之后用 Tab 键浏览页面的用户，完全看不出焦点停在哪里。

焦点框是键盘用户的鼠标指针。直接去掉，等于让他们闭着眼操作。

用 `:focus-visible` 代替 `:focus`。浏览器会判断：鼠标点击时一般不显示，键盘操作时显示。

```css
/* 去掉旧的统一样式，只在需要时显示清晰的焦点框 */
:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
```

## 身份用类名，状态用伪类

- 组件身份用类名：`.button`、`.button--primary`；
- 交互状态用伪类：`:hover`、`:focus-visible`、`:active`、`:disabled`；
- 表单状态也是伪类：`:checked`、`:invalid`、`:placeholder-shown`；
- 结构位置用伪类：`:first-child`、`:last-child`、`:nth-child()`；
- 包含关系用 `:has()`。

能用伪类表达的状态，就别用 JS 切类名。伪类描述的是元素当前的客观状态，状态一变样式自动跟上，不用再加一个类名。

比如禁用按钮，用原生的 `disabled` 属性加 `:disabled`，既省代码，屏幕阅读器也能正确识别。

另外，样式别依赖 DOM 层级：

```css
.header > nav > ul > li > a { color: var(--color-text); } /* ❌ 多一层 div 就失效 */
.nav-link { color: var(--color-text); }                   /* ✅ */
```

## 出问题先看这几处

- 想知道一个选择器选中了谁：在控制台跑 `document.querySelectorAll('你的选择器')`，看返回的元素列表。
- 想看优先级：在 Styles 面板把鼠标悬停在选择器上，Chrome 会显示它的优先级数值。
- 调 hover、focus、active 样式：在 Styles 面板点 `:hov`，勾上对应状态，元素会强制保持，不用一直把鼠标放上去。
- 测焦点样式：拔掉鼠标，只用 Tab、Shift+Tab、回车、空格走一遍主要流程。

## 想接着看

- [BEM 命名规范](/web/css/BEM规范)：优先级怎么计算。
- [CSS 架构与组织](/web/css/architecture)：用 `@layer` 管理覆盖关系。
- [可访问性实战](/web/frontend/accessibility)：键盘操作与焦点管理。
