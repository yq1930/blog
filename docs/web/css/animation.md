---
title: 动画与过渡
description: 动画卡不卡，看改的是哪个属性。显隐、展开、播完回跳、fixed 错位，几个老问题从浏览器画一帧讲起。
---

# 动画与过渡

晚上十点，你给后台的抽屉加滑出动画。`left: -300px` 改成 `left: 0`，配 `transition: left 300ms`，在旧 MacBook 上肉眼可见地一顿一顿。

换成 `transform: translateX()` 之后，同一个效果顺了。代码只改了几行，你也没做什么优化。

第二周做弹层淡入，把 `display: none` 改成 `block` 的同时把 `opacity` 从 0 调到 1，结果它是直接蹦出来的，没有过渡。

这两个问题看着都像“玄学”，其实都跟浏览器每一帧怎么画有关。搞清楚这一点，剩下几个常见的动画毛病都能顺着推出来。

## 一帧画面是怎么画出来的

浏览器画一帧，大致要经过三步：

```text
布局（Layout）：算出每个元素的位置和大小
    ↓
绘制（Paint）：把文字、颜色、阴影画到图层上
    ↓
合成（Composite）：把多个图层叠起来，显示到屏幕
```

动画每一帧都会重走这个流程。改哪个属性，决定了要从哪一步开始重来：

| 改的属性 | 从哪一步重来 | 成本 |
| --- | --- | --- |
| `width`、`height`、`top`、`left`、`margin` | 布局 | 高：还会影响周围的元素 |
| `color`、`background`、`box-shadow` | 绘制 | 中 |
| `transform`、`opacity` | 只需合成 | 低：可以交给 GPU，不占主线程 |

打个比方：改 `width` 像重新摆家具，屋里所有东西都要重新量尺寸。改 `background` 像重新刷墙；改 `transform` 则像在透明玻璃上挪一张贴纸，下面的画完全不用动。

所以做动画的第一原则是：移动用 `translate`，缩放用 `scale`，显隐用 `opacity`。

```css
/* ❌ 改 left：每帧都要重新布局 */
.drawer { left: -300px; transition: left 300ms; }
.drawer.is-open { left: 0; }

/* ✅ 改 transform：只需合成，流畅得多 */
.drawer { transform: translateX(-100%); transition: transform 300ms ease-out; }
.drawer.is-open { transform: translateX(0); }
```

`left` 每一帧都要重新布局，元素多的时候掉帧就出现在这里。`transform` 交给合成层，主线程不用跟着每帧算位置。

## transition 管状态，animation 管主动播放

`transition` 只在属性值变化时工作，比如 hover、切类名。它只有起点和终点两个状态。

`animation` 靠 `@keyframes`，元素渲染出来就能播，可以定义很多个中间状态，也能循环。

一句话分：状态切换用 `transition`，主动播放的动效用 `animation`。

```css
/* 状态切换用 transition */
.button { transition: background-color 150ms ease; }
.button:hover { background-color: var(--color-primary-hover); }

/* 循环动效用 animation */
@keyframes spin {
  to { transform: rotate(360deg); }
}
.spinner { animation: spin 800ms linear infinite; }
```

`transition` 不能循环，`animation` 可以。反过来，`animation` 需要你写关键帧，简单的悬停变色就别上它。

## display:none 的元素，过渡没有起点

弹层用 `display: none` 隐藏，显示时同时把 `opacity` 从 0 改成 1。结果是直接蹦出来，没有淡入。

原因不复杂：`display: none` 的元素根本不参与渲染，浏览器没有“它原本是透明的”这个起点。`display` 和 `opacity` 在同一帧改，过渡找不到可以开始的状态。

把显隐改成 `visibility` 加 `opacity`，元素一直在渲染树里，就有得过渡了：

```css
.popover {
  opacity: 0;
  visibility: hidden;
  transition: opacity 200ms ease, visibility 200ms;
}
.popover.is-open {
  opacity: 1;
  visibility: visible;
}
```

`visibility: hidden` 的元素看不见、点不到，读屏软件也读不到，效果和 `display: none` 接近，但它能参与过渡。

用 Vue 的话，`<Transition>` 已经处理好插入和移除的时机，直接用就行。

::: details 新写法：@starting-style
较新的浏览器支持用 `@starting-style` 声明“元素刚出现时的起始样式”，再配合 `transition-behavior: allow-discrete`，可以直接对 `display` 做过渡。目前浏览器支持还不完全一致，正式使用前先确认目标用户的浏览器版本。
:::

## height:auto 动不了，换 grid 的 0fr 到 1fr

折叠面板从 `height: 0` 展开到 `height: auto`，没有动画，直接跳到展开状态。

过渡需要在两个具体的数值之间算中间值。`auto` 不是数值，浏览器不知道 0 到 `auto` 的一半是多少。

用 Grid 的 `fr` 单位绕过去。`0fr` 到 `1fr` 是可以过渡的：

```html
<div class="collapse" :class="{ 'is-open': open }">
  <div class="collapse__inner">折叠的内容……</div>
</div>
```

```css
.collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 250ms ease;
}
.collapse.is-open {
  grid-template-rows: 1fr;
}
.collapse__inner {
  overflow: hidden; /* 收起时把内容藏起来 */
  min-height: 0;
}
```

`min-height: 0` 不能省。少了它，内容会把行撑开，`0fr` 收不回去。

另一种常见写法是把 `max-height` 从 0 过渡到 `1000px`。内容通常远小于这个值，收起时会先有一段看不出变化的“延迟”，不如 Grid 自然。

## 动画播完跳回原位，是因为终点没写在元素上

元素用 `@keyframes` 从下方滑入，播完的瞬间又跳回原位，或者透明度变回 0。

`animation` 默认只在播放期间生效。结束后，元素恢复成它自身样式里定义的状态。

最清晰的做法是让元素的正常样式就是最终状态，动画只负责“从起点过来”：

```css
@keyframes slide-in {
  from { opacity: 0; transform: translateY(16px); }
  /* 不写 to：默认使用元素自身的样式作为终点 */
}

.toast {
  opacity: 1;
  transform: none;
  animation: slide-in 250ms ease-out;
}
```

不写 `to`，终点就取元素自身的样式。动画播完，不需要任何额外处理，元素本来就在该在的位置。

另一种做法是加 `animation-fill-mode: forwards`，让元素停在最后一帧。能用，但元素的真实样式和看到的样式不一致，后面改样式时容易困惑。

## 容器加了 transform，里面 fixed 弹窗就跑偏

给页面主体容器加入场动画，`transform: translateY(...)` 一动，里面的全屏弹窗就不覆盖整个屏幕了，只盖住容器。`z-index` 写成 9999，也压不住页面头部。

带 `transform` 的元素会产生两个副作用。`filter`、`perspective`、`will-change: transform` 也一样。

第一，它成为里面所有 `position: fixed` 元素的定位参照物。fixed 不再相对屏幕定位，而是相对这个容器。

第二，它创建新的层叠上下文。里面元素的 `z-index` 只在容器内部比较，再大也越不过容器本身的层级。

弹窗、抽屉、全局提示这类要相对屏幕定位的组件，渲染到 `<body>` 下面，别放在可能被加动画的容器里。Vue 用 `<Teleport to="body">`，React 用 Portal。

给大容器加 `transform` 动画前，先检查里面有没有 fixed 元素。动画结束后，把 `transform` 恢复成 `none`。

## 时长和缓动有个大致区间

时长：按钮、开关这类小反馈 100～200ms；弹窗、抽屉 200～300ms；超过 400ms，用户会觉得慢。

缓动：入场用 `ease-out`，先快后慢，像物体落定；退场用 `ease-in`，先慢后快，像离开；`linear` 只适合匀速旋转的加载圈。

数量：同一屏里同时动的东西别太多。动画是引导视线的，不是让每个元素都抢注意力。

## 尊重「减少动态效果」

有些用户对动画敏感，会头晕、恶心，会在系统里打开“减少动态效果”。这时应该关掉或弱化动画：

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

这里用 `0.01ms` 而不是 `0`，是为了让依赖 `transitionend`、`animationend` 的 JS 逻辑仍然能触发。

还有一点：重要的状态变化不能只靠动画表达，得有文字或图标。动效没了，信息不能跟着没。

## will-change 别到处加

`will-change: transform` 会提前给元素创建独立图层，动画开始时更顺滑。但每个图层都占内存，到处加反而更卡，手机上尤其明显。

只加在确实会频繁动画的少数元素上。动画结束后去掉，比如在 `transitionend` 里移除。不要写 `* { will-change: transform }`。

它和 `transform` 一样会影响里面的 fixed 元素和 `z-index`。

## 动画不对，先这样查

效果不对：打开 DevTools 的 Animations 面板，快捷键 Ctrl/Cmd + Shift + P，输入 Animations。可以把动画放慢到 10%、反复回放，逐帧看。

卡顿：用 Performance 面板录一段，看每帧里有没有紫色的 Layout、绿色的 Paint 块。有，说明动画属性触发了布局或绘制。

看哪些区域在重绘：Rendering 面板勾上 Paint flashing，重绘区域会闪绿色。动画期间大片闪绿，就该考虑换成 `transform`。

fixed 或 z-index 异常：顺着元素往上找祖先，看有没有 `transform`、`filter`、`will-change`。

## 想接着看

- [CSS 性能优化](/web/css/performance)：布局、绘制、合成的详细成本。
- [事件循环与执行模型](/web/JavaScript/event-loop)：用 `requestAnimationFrame` 做 JS 动画。
- [可访问性实战](/web/frontend/accessibility)：动效与无障碍。
