---
title: 移动端适配
description: 手机上的毛病在电脑上复现不了：点不准、被刘海挡住、键盘顶起底栏。这篇讲清概念，也给出改法和真机调试办法。
---

# 移动端适配

产品经理在群里发来一张截图：iPhone 上，“提交订单”按钮的下半截被底部横条挡住了。

你在电脑的开发者工具里切到 iPhone 模拟器，看了一遍，好好的。

另一个问题是键盘。用户在评论框里打字，键盘一弹，固定底部的工具栏跳到了屏幕中间。

这些在电脑上根本复现不了，它们都和手机屏幕的基本规则有关。

## 三种像素，两种视口

物理像素是屏幕上真实的发光点。CSS 像素是你写在样式里的 `px`。

设备像素比（`devicePixelRatio`，简称 DPR）说的是 1 个 CSS 像素对应几个物理像素。

现在的手机通常是 2 或 3。也就是你写的 `1px`，在屏幕上实际占 2 到 3 个物理像素。

视口也有两个。布局视口是页面排版用的宽度，由 viewport 设置决定。

视觉视口是用户此刻真正看到的区域。双指放大、键盘弹出时，视觉视口会变小，布局视口不变。

可以把布局视口想成一整面墙，视觉视口是你透过窗户看到的那一块。

键盘弹出时，像窗户被挡住一半，墙并没有变小。很多“固定元素位置不对”的问题都出在这。

## 从 viewport 那一行开始

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
```

`width=device-width` 让布局视口等于设备宽度。少了它，手机会按约 980px 宽排版再缩小。

`initial-scale=1` 表示初始不缩放。`viewport-fit=cover` 让页面延伸到刘海和圆角区域，配合安全区域用。

不要加 `user-scalable=no` 或 `maximum-scale=1` 禁止缩放。视力不好的用户需要放大，这也是可访问性要求。

## 按钮总点错，是因为手指比鼠标粗

列表右侧有“编辑”和“删除”两个小图标，用户经常想点编辑却点到了删除。

手指的接触面积比鼠标指针大得多。20px 的按钮在手机上很难点准，两个按钮挨太近更容易误触。

点击区域至少 44×44 CSS 像素，苹果和谷歌的规范给了差不多的数值。图标本身可以小，按钮要够大。

相邻按钮之间留至少 8px 间距：

```css
.icon-button {
  display: inline-grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
}

.icon-button svg {
  width: 18px;
  height: 18px;
}
```

危险操作（删除）最好和常用操作分开放，或者加一步确认。

## 刘海和底部横条

固定在底部的“提交订单”栏，有一半被 iPhone 底部的横条挡住。横屏时，左侧内容被刘海遮挡。

开启 `viewport-fit=cover` 后，用 `env()` 读系统提供的安全区域尺寸：

```css
.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 12px 16px;
  /* 在原有内边距的基础上，再加上底部安全区域的高度 */
  padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
}
```

`env()` 的第二个参数是回退值，在没有安全区域的设备上生效。

页面整体也要注意左右两侧的 `safe-area-inset-left/right`，横屏时尤其明显。

## 100vh 少了那一截

手机浏览器的地址栏、工具栏会随滚动收起展开。`100vh` 是按收起时的最大高度算的。

用 `100dvh`（动态视口高度），保留 `100vh` 做回退。详见 [响应式布局与容器](/web/css/layout)。

## 键盘一弹，底部栏飞到了中间

点页面下方的输入框，键盘弹出后把它挡住了，用户看不到自己在输入什么。

固定底部的工具栏，在 iOS 上被键盘“顶”到屏幕中间，或者干脆被键盘盖住。

键盘弹出时，变化的是视觉视口。系统处理方式还不一样：有的缩小布局视口，有的只是把页面往上推。

`position: fixed` 相对哪个视口定位，各浏览器也不一致。

输入框获得焦点后，先确保它滚到可见位置：

```js
input.addEventListener('focus', () => {
  // 等键盘动画结束再滚动
  setTimeout(() => input.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)
})
```

要让底部栏贴在键盘上方，用 `visualViewport` 算键盘占的高度：

```js
const vv = window.visualViewport
if (vv) {
  const update = () => {
    const keyboard = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
    document.documentElement.style.setProperty('--keyboard-height', `${keyboard}px`)
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
}
```

```css
.composer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--keyboard-height, 0px);
}
```

带输入框的页面（聊天、评论、表单）必须在 iOS 和安卓真机上各测一遍。模拟器几乎复现不了键盘问题。

## 弹窗里滑动，背后的页面也跟着滚

打开底部弹出的选择面板，在面板里上下滑选项。滑到底之后再滑，背后的页面开始滚。

这叫滚动穿透。

浏览器的默认行为叫“滚动链”：内部区域滚到头之后，继续的滚动会传给外层可滚动的元素。

```css
.sheet__body {
  overflow-y: auto;
  overscroll-behavior: contain; /* 滚到头时不再把滚动传给外层 */
}
```

弹窗打开期间要完全锁住背景，可以在打开时固定 `body`，关闭时恢复原来的滚动位置：

```js
let savedY = 0

function lockScroll() {
  savedY = window.scrollY
  Object.assign(document.body.style, { position: 'fixed', top: `-${savedY}px`, width: '100%' })
}

function unlockScroll() {
  Object.assign(document.body.style, { position: '', top: '', width: '' })
  window.scrollTo(0, savedY) // 回到打开弹窗前的位置
}
```

只写 `body { overflow: hidden }`，在 iOS Safari 的部分版本上锁不住，关闭后页面还可能跳回顶部。

所以要像上面这样，记录位置再恢复。

## 1px 的分割线看起来特别粗

设计稿上细细的分割线，在 3 倍屏手机上看着明显比设计稿粗。

设计师通常按物理像素画 1 像素细线。CSS 的 `1px` 在 DPR 为 3 的屏幕上占 3 个物理像素。

较新的 iOS 和安卓浏览器支持小数像素，可以直接写 `0.5px`。

要兼容更多设备，用伪元素画线再缩放：

```css
.list-item {
  position: relative;
}

.list-item::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1px;
  background: var(--color-border);
  transform: scaleY(0.5); /* 缩成一半，看起来更细 */
  transform-origin: bottom;
}
```

## 键盘也要选对

| 内容 | 写法 | 弹出的键盘 |
| --- | --- | --- |
| 邮箱 | `type="email"` | 带 @ 和 . |
| 手机号 | `type="tel"` | 拨号键盘 |
| 验证码、证件号 | `type="text" inputmode="numeric"` | 数字键盘，不会吞掉开头的 0 |
| 金额 | `inputmode="decimal"` | 带小数点的数字键盘 |
| 搜索 | `type="search" enterkeyhint="search"` | 回车键显示“搜索” |

输入框字号不要小于 16px，否则 iOS 会自动放大页面。详见 [表单设计与校验](/web/frontend/form-design)。

## 手势打架时，把一部分交给浏览器

横向轮播和页面纵向滚动打架：想上下滚页面，却拖动了轮播。给轮播设 `touch-action: pan-y`，纵向滚动交给浏览器。

自定义画板、地图和浏览器缩放打架：双指缩放时整个页面被放大。给该区域设 `touch-action: none`，自己处理手势。

下拉刷新和列表滚动打架：列表没滚到顶就触发了刷新。只在滚动位置为 0 时启用下拉刷新。

不需要浏览器自带的下拉刷新时，可以设 `overscroll-behavior-y: contain`。

`touch-action: none` 会让该区域完全不能滚动页面，只在确实需要完全接管手势的地方用。

## 手机很慢，别按电脑的预算写

手机的 CPU、内存和网络都比电脑差很多。

- 图片用 `srcset` 按屏幕宽度加载合适尺寸，屏幕下方的图懒加载。
- 滚动监听加 `{ passive: true }`，可见性判断用 `IntersectionObserver`。
- 动画只改 `transform` 和 `opacity`。
- 测试时在 Performance 面板把 CPU 降速 4 到 6 倍，接近中低端手机的真实表现。

## 真机调试

- iPhone：iOS 18 起在“设置 → App → Safari → 高级”，更早的系统在“设置 → Safari → 高级”，在这里打开“网页检查器”，用数据线连 Mac。Mac 版 Safari 的“开发”菜单里选手机上的页面，就能用完整的开发者工具。
- 安卓：手机开 USB 调试，连电脑后在 Chrome 地址栏打开 `chrome://inspect`，选对应页面。
- 微信等 App 内置浏览器：通常连不上开发者工具。可以在测试环境临时引入 vConsole 或 eruda，看日志、网络请求和本地存储。别发布到生产环境。
- 先用 DevTools 设备模式粗查布局，再用真机细查键盘、安全区域、手势、滚动穿透。

## 想接着看

- [响应式布局与容器](/web/css/layout)：`dvh`、横向滚动条。
- [表单设计与校验](/web/frontend/form-design)：中文输入法、数字输入。
- [移动 H5 会话与恢复](/practice/mobile-h5-reliability)：微信 H5 里的真实问题。
