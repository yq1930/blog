---
title: 颜色与暗色模式
description: 暗色模式是第二套配色，不是反色。这篇讲清主题切换怎么实现，以及闪白、原生控件、图标和对比度这些容易漏的地方。
---

# 颜色与暗色模式

给网站加暗色模式，写一组变量、切换一个属性，半天就能做完。真正花时间的是上线后的一连串反馈。

每次刷新页面，都先闪一下白色再变暗，晚上特别刺眼。页面是暗的，滚动条、输入框、下拉框还是白的。某些图标和按钮就是不变色。灰色的次要文字在暗背景上几乎看不清。

这些问题看着散，其实是一件事：暗色模式不是把颜色反过来，而是一整套要单独调的配色。

## 暗色不是把颜色反过来

最省事的想法是把颜色取反，白变黑、黑变白。但照片会变成底片效果。品牌色会变得刺眼或发灰。阴影投在黑色背景上看不见，原本靠阴影区分的层次也消失了。

正确的做法是为暗色模式单独设计一套语义颜色。背景用深灰而不是纯黑，文字用浅灰而不是纯白。品牌色适当提亮、降低饱和度。层级靠「越靠上的表面越亮」来区分。

颜色的写法也有讲究。HEX 最常见，适合直接存色值。RGB 在需要透明度时方便。HSL 适合手动调同色系的深浅。OKLCH 适合生成整套色阶，同样的亮度值，看起来亮度也真的相同。

HSL 的问题是「明度」和人眼感受不一致。`hsl(60 100% 50%)` 是黄，`hsl(240 100% 50%)` 是蓝，明度都是 50%，但黄色看起来亮得多。生成暗色模式色阶时用 OKLCH，对比度更容易控制。

## 一套语义变量，加一个主题属性

```css
:root {
  --color-bg: #ffffff;
  --color-surface: #f4f6f5;
  --color-text: #13262e;
  --color-text-muted: #55676d;
  --color-border: #dde4e1;
  --color-primary: #167f84;
}

:root[data-theme='dark'] {
  --color-bg: #0f1a1f;          /* 深灰，不是纯黑 */
  --color-surface: #17252b;     /* 越“靠上”的表面越亮 */
  --color-text: #e3ece9;        /* 浅灰，不是纯白 */
  --color-text-muted: #9fb2b6;
  --color-border: #2a3b42;
  --color-primary: #4fb3b5;     /* 品牌色提亮，保证在暗背景上可读 */
}
```

组件只引用语义变量，比如 `var(--color-text)`，不关心当前是什么主题。变量的分层设计见 [CSS 变量与主题系统](/web/css/design-tokens)。

### 跟随系统，同时允许手动切换

用户的选择通常有三种：浅色、深色、跟随系统。

```css
/* 用户没有手动选择时，跟随系统 */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {
    --color-bg: #0f1a1f;
    /* ……其余暗色变量，与上面 [data-theme='dark'] 保持一致 */
  }
}
```

```js
function applyTheme(choice) {
  // choice: 'light' | 'dark' | 'system'
  const root = document.documentElement
  if (choice === 'system') {
    root.removeAttribute('data-theme')
  } else {
    root.dataset.theme = choice
  }
  localStorage.setItem('theme', choice)
}
```

暗色变量要在两个地方各写一遍，媒体查询和 `data-theme` 各一份。用 Sass mixin 或构建工具生成，可以避免两边不同步。

## 刷新时先闪一下白

已经选了暗色模式，每次打开或刷新页面，还是先显示一下白色页面，然后才变暗。

原因是主题在应用的 JS 加载、执行之后才设置。在那之前，浏览器已经用默认的浅色样式把页面画出来了。

修法是在 `<head>` 里、样式表之前，放一小段同步执行的内联脚本，在第一次绘制前就设置好主题：

```html
<head>
  <script>
    ;(function () {
      try {
        var choice = localStorage.getItem('theme')
        if (choice === 'light' || choice === 'dark') {
          document.documentElement.dataset.theme = choice
        }
      } catch (e) {
        // 隐私模式等情况下 localStorage 可能不可用，此时跟随系统即可
      }
    })()
  </script>
  <link rel="stylesheet" href="/assets/app.css" />
</head>
```

这段脚本必须很小，不依赖任何库，也不能加 `defer` 或 `async`。服务端渲染的项目，可以把用户的选择存在 Cookie 里，服务端直接输出带 `data-theme` 的 HTML。

## 浏览器画的控件，和写死颜色的图标

页面背景已经变暗，但浏览器绘制的滚动条、`<input>`、`<select>`、日期选择器依然是浅色。这些原生控件由浏览器绘制，它们不知道你的页面是暗色主题。

用 `color-scheme` 属性告诉浏览器当前用哪种配色：

```css
:root {
  color-scheme: light dark; /* 支持两种，跟随系统 */
}
:root[data-theme='light'] { color-scheme: light; }
:root[data-theme='dark']  { color-scheme: dark; }
```

浏览器会据此切换滚动条、表单控件和默认背景的配色。一行代码解决一大片问题。

图标和某些组件是另一类原因。SVG 图标的 `fill` 或 `stroke` 写死了颜色，比如 `fill="#333"`。组件样式里直接写了颜色值，没有引用变量。第三方组件库还有自己的一套颜色变量。

SVG 图标的颜色改为 `currentColor`，它会跟随父元素的文字颜色：

```html
<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
  <path fill="currentColor" d="M12 2 2 22h20L12 2z" />
</svg>
```

然后去代码里搜写死的 `#`、`rgb(`，换成语义变量。第三方组件库通常提供暗色主题或 CSS 变量，按它的文档切换，并把它的变量映射到你自己的令牌上。

## 对比度和阴影，在暗背景上最容易翻车

次要说明文字在暗背景上几乎看不见。或者纯白正文配纯黑背景，看久了眼睛很累。

对比度太低看不清，太高又会产生眩光。很多人在亮色模式下精心检查过对比度，暗色模式却是凭感觉调的。

每个主题都要单独检查对比度。WCAG 建议正文与背景的对比度至少 **4.5:1**，大号文字至少 **3:1**。同时避免纯白配纯黑，那是 21:1，换成浅灰文字配深灰背景。在 DevTools 的 Styles 面板点击颜色色块，取色器里会直接显示当前对比度，并标出是否达标。

阴影的问题是另一个方向。亮色模式下靠阴影浮起来的卡片，在暗色模式下和背景融为一体。因为阴影是更暗的颜色，投在本来就很暗的背景上几乎不可见。

修法是暗色模式下用表面亮度表达层级。越靠上、越「浮起来」的元素，背景色越亮，必要时再加一条低对比度的边框。

```css
:root[data-theme='dark'] {
  --color-surface: #17252b;        /* 卡片 */
  --color-surface-raised: #1f3038; /* 弹窗、下拉菜单，更亮一些 */
}
```

## 状态别只靠颜色，切换别全加过渡

「红色表示失败、绿色表示成功」，对红绿色弱的用户来说两者可能没有区别。暗色模式下，有些颜色的辨识度还会进一步下降。状态信息要同时配上图标或文字，比如「✓ 已保存」「✕ 保存失败」。

切换主题时颜色瞬间跳变会有点突兀，可以给背景和文字颜色加一个短过渡：

```css
body {
  transition: background-color 200ms ease, color 200ms ease;
}
```

不要写 `* { transition: all 200ms }`。它会让页面上所有属性的变化都带上过渡，包括布局变化，既卡又容易出意外的动画。开启了「减少动态效果」的用户，应该关掉这个过渡。

## 出问题先看这几处

- 模拟系统主题：DevTools → Ctrl/Cmd + Shift + P → 输入 Rendering → 在 Emulate CSS media feature prefers-color-scheme 里切换 light/dark，不用改系统设置。
- 找写死的颜色：在代码里搜索 `#`、`rgb(`、`hsl(`，再在页面上逐个组件检查两种主题。
- 检查对比度：Styles 面板的取色器、Lighthouse 的无障碍检查，都会标出对比度不足的文字。
- 复现闪烁：在 Network 面板把网速调慢再刷新，主题闪烁会更明显。

## 最后：暗色是第二套设计，不是开关

如果产品只有「跟随系统」一种选择，代码能少一半：不用存 localStorage，也不用内联脚本。要不要手动切换，先跟产品问清楚，别自己加。

另外，两套主题都得单独验收。亮色模式看着没问题，不代表暗色模式也及格。纯黑配纯白最省事，也最难看，别用它开场。

## 想接着看

- [CSS 变量与主题系统](/web/css/design-tokens)：语义令牌怎么分层
- [可访问性实战](/web/frontend/accessibility)：对比度和色弱用户
- [动画与过渡](/web/css/animation)：减少动态效果的设置
