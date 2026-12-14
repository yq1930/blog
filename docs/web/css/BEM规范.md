---
title: BEM 命名规范
description: CSS 类名是全局的，改一处可能坏一片。这篇讲清选择器优先级怎么算，以及怎么用 BEM 的类名把样式锁在组件里。
---

# BEM 命名规范

你给文章页的标题调了个字号，第二天有人来问：为什么弹窗的标题也变了？

你想覆盖一个样式，加一层选择器不够，再加一层，最后还是写上了 `!important`。

团队里没人敢删旧样式，因为不知道哪个页面还在用。

这些不是谁写得烂，是 CSS 本身的规则：类名全局生效。BEM 就是一套命名约定，用类名写清“这个样式属于哪个组件”。

## CSS 是一块公共白板

你写一行 `.title { font-size: 20px }`，所有用了 `title` 这个类名的元素都会变，不管它在哪个页面、哪个组件。大家都在同一块白板上写字，撞车是迟早的事。

撞车时，浏览器按优先级决定谁生效。简化记法是数一数，选择器里有几个 ID、几个类、几个标签：

| 选择器 | 优先级（ID, 类, 标签） |
| --- | --- |
| `p` | (0, 0, 1) |
| `.title` | (0, 1, 0) |
| `.card .title` | (0, 2, 0) |
| `.page .card h2.title` | (0, 3, 1) |
| `#main .title` | (1, 1, 0) |

从左往右逐位比，大的赢。完全相同时，后写的赢。

问题就出在这。想覆盖 `.card .title`，你得写 `.page .card .title`；别人再覆盖你，再加一层。优先级越堆越高，最后只能上 `!important`。

BEM 的解法很直接：每个元素给一个独一无二的类名，选择器只用一层类。大家都是 (0, 1, 0)，不用比谁层级深。

## 名字里写清它属于谁

BEM 是三个词的缩写：块（Block）、元素（Element）、修饰符（Modifier）。块是能单独拿走的组件，元素是块里面的一部分，修饰符是这个块或元素的一种变体。

用类名写出来就是 `.article-card`、`.article-card__title`、`.article-card--featured`。双下划线接元素，双横线接修饰符。

```html
<article class="article-card article-card--featured">
  <p class="article-card__meta">工程化</p>
  <h2 class="article-card__title">前端工程化地图</h2>
  <a class="article-card__link" href="/engineering/toolchain">继续阅读</a>
</article>
```

```css
.article-card { padding: 1.25rem; border: 1px solid var(--color-border); }
.article-card__title { margin: 0.5rem 0; }
.article-card--featured { border-color: var(--color-primary); }
```

看到 `article-card__title`，谁都知道它属于哪个组件。全局搜这个类名，用到的地方全在，删改才有底气。接手旧项目的人，也能从类名看出边界，不用先翻一遍样式文件。

## 一个东西该不该独立成块

判断就一句：把它挪到另一个页面，它还成立吗？

搜索框放哪儿都是搜索框，所以 `.search-form` 是块。输入框离开搜索框就没意义，所以 `.search-form__input` 是元素。页面头部里放个搜索框，那是两个块叠着用，各管各的。

```html
<header class="site-header">
  <a class="site-header__logo" href="/">野塘漫水</a>
  <form class="search-form">
    <input class="search-form__input" type="search" />
    <button class="search-form__submit">搜索</button>
  </form>
</header>
```

`site-header` 别去改搜索框的样式，比如写 `.site-header input`。要不同外观，给搜索框加个修饰符，比如 `.search-form--compact`。

## 选择器别绑在结构上

给卡片外面多包一层 `div` 做布局，卡片标题的样式就没了。因为你写的是 `.list > .item > h2`，它把 DOM 结构写死了。结构一动，选择器就匹配不上。

而且层级越深优先级越高，后面的人越难覆盖。

```css
.list > .item > h2 { font-size: 1.25rem; } /* ❌ 依赖精确的 DOM 结构 */
```

```css
.list-item__title { font-size: 1.25rem; } /* ✅ 和结构无关，只认类名 */
```

选择器尽量只剩一个类。看到三层以上的嵌套，或者 Sass 里写出五六层，就该停下来重构了。

还有一种更极端的写法。有人会写出 `.card__body__header__title__icon`，以为是照着 DOM 层级写。

BEM 里元素只属于块，不属于另一个元素。DOM 嵌套再深，类名都只有 `block__element` 两段：

```html
<div class="card">
  <div class="card__body">
    <h3 class="card__title">
      <svg class="card__icon"></svg> 标题
    </h3>
  </div>
</div>
```

如果其中某块复杂到需要自己的子元素，就把它提升成一个新的块，别继续往下连。

## 修饰符：带上基础类，名字写含义

有人的按钮写成了 `class="button--primary"`，结果显示成浏览器默认样式，只有颜色对。

修饰符只描述“和基础样式有什么不同”，内边距、圆角、字号都写在 `.button` 上。只写修饰符，等于把基础样式全丢了。

```html
<button class="button--primary">保存</button> <!-- ❌ 少了基础类 button -->
```

```html
<button class="button button--primary">保存</button>
```

修饰符的名字也有讲究。品牌主色从红换成橙，代码里还满地是 `.button-red`。类名和效果对不上，新人看了要误解。

修饰符该写它代表什么，不是它长什么样。`.button-red` 改成 `.button--danger`，`.text-12px` 改成 `.text--caption`，`.card-big` 改成 `.card--featured`。

组件自己的状态用修饰符，比如 `.button--loading`、`.tab--active`。JS 临时切换、多个组件都可能用的状态，用 `is-` 前缀，比如 `.is-open`、`.is-disabled`。谁加、谁删，提前约好。

## scoped 让冲突少了，BEM 还要吗

CSS Modules 会把类名改成带哈希的新名字，全局冲突从技术上就没了。Vue 的 scoped 不改类名，而是给元素加一个 `data-v-xxx` 属性，让样式只命中当前组件。这时 BEM 的价值变成“让结构可读”：看到 `__title`、`--active`，关系一眼就明白。

scoped 也有自己的坑。父组件想改子组件内部的样式，得用 `:deep()`；可滥用 `:deep()`，又回到了跨组件改样式。更好的办法，是让子组件通过修饰符或 CSS 变量，把可定制的部分暴露出来，具体见 [CSS 变量与主题系统](/web/css/design-tokens)。

另外，scoped 生成的属性选择器也会把优先级抬高一点，跨组件覆盖时照样要小心。

不过 BEM 也有代价。类名会变长，HTML 里一长串 `article-card__title`，写起来确实啰嗦。组件很小，或者项目只有你一个人维护，未必值得上全套 BEM。

比选哪套规范更重要的，是团队里所有人用同一套。一半 BEM、一半随手起名，查起来比完全不用还费劲。

## 出问题的时候，先看这几处

在 DevTools 里选中元素，看 Styles 面板。被划掉的规则就是被覆盖了，鼠标放到选择器上能看到它的优先级。

找到赢的那条规则，看它来自哪个文件，是优先级更高，还是写得更靠后。想让自己赢，优先去降对方的优先级，改成单层类名，而不是抬自己的。

看到 `!important`，先搜一遍项目里还有多少处。它通常是一场优先级战争留下的遗迹。

## 想接着看

- [CSS 架构与组织](/web/css/architecture)：样式文件怎么分层
- [现代 CSS 选择器](/web/css/selectors)：`:where()` 怎么把优先级降到 0
- [CSS 变量与主题系统](/web/css/design-tokens)：用变量暴露组件的可定制项
