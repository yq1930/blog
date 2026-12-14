---
title: 可访问性实战
description: 无障碍不是额外工程，多数问题只是 HTML 没用对。这篇讲语义标签、键盘、弹窗焦点和动态提示怎么处理。
---

# 可访问性实战

产品验收那天，产品经理没用鼠标，只用 Tab 键走了一遍，第三次就停住了：「保存」按钮根本拿不到焦点。换读屏软件再走一遍，首页的图标关闭按钮只念「按钮」。打开修改弹窗，Tab 键一路跑到了背后的页面。表单提交失败，提示只把边框变红，读屏软件一声不吭。

这些问题看起来很散，修起来大多不用引框架。HTML 用对了，浏览器就会把该给的信息交给读屏软件、放大镜这类辅助技术。

## 浏览器在心里还建了一棵树

接口调不通时，你会在 Network 面板看 HTTP 请求。辅助技术理解页面，靠的是浏览器同时维护的另一棵树：无障碍树。

打电话描述一个网页，你最先说的通常是三件事：这是按钮还是输入框，它叫什么，现在是什么状态。无障碍树记的就是这三样。

每个节点上，role 是角色，比如按钮、链接、输入框。name 是名称，也就是读屏念出来的那串字。state 是状态，比如已展开、已选中、不可用。名称不是从文字猜的，是按规范算出来的。

HTML 标签本身自带角色。`<button>` 是 button，`<a href>` 是 link，`<input type="text">` 是 textbox。写对了，浏览器会自动补全。

```html
<!-- 无障碍树：文本“提交”（不知道能点） -->
<div class="btn" onclick="submit()">提交</div>

<!-- 无障碍树：按钮，名称“提交”（能聚焦、能用回车和空格触发） -->
<button type="button" onclick="submit()">提交</button>
```

图里两个按钮长得一样，点起来也一样。但键盘走到左边那个，Tab 会直接跳过。读屏念到它，只能说「第 2 组」这类结构信息，说不出「提交」。

Chrome DevTools 的 Elements 面板右侧有 Accessibility 一栏，选中元素就能看到它的无障碍树。

## 标签和名字，读屏靠这两样判断

### 选对标签就赢一半

读屏用户靠结构理解页面。从外到内说几种。操作触发用 button，去另一个页面用 a 加 href，页面区域用 header、nav、main、footer，标题按层级用 h1 到 h6。表单里每个输入框的说明，用 label 的 for 关联到对应 id。

按钮和链接最容易混。做完一件事、页面状态变了，用 button。跳到另一个地址，用 a 加 href。别用 a href="#" 加 click 去做按钮，也别用 button 加 location.href 去做链接。

### 别让 div 冒充按钮

这类按钮的毛病很典型。能点，但 Tab 停不下来，按回车没反应，读屏也说不出它是什么。

能替换就替换成原生按钮，样式自己写：

```html
<button type="button" class="btn btn--primary">提交</button>
```

实在替换不了，至少补上角色和键盘行为：

```html
<div role="button" tabindex="0" class="btn">提交</div>
```

```js
btn.addEventListener('keydown', (event) => {
  // 原生按钮：回车和空格都能触发，这里得自己实现
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    btn.click()
  }
})
```

但这是补丁。原生 button 自带回车、空格、焦点和禁用状态，补出来的总会漏。

评审时全局搜一遍 div 和 span 上的 @click、onClick，比通读代码快。

### 图标按钮得有个名字

```html
<button type="button" aria-label="关闭对话框">
  <svg aria-hidden="true" viewBox="0 0 24 24"><!-- 图标 --></svg>
</button>
```

按钮里只有图标没有文字，读屏只能念「按钮」。用 `aria-label` 给它一个名字。图标里的 svg 加 `aria-hidden="true"`，免得读屏把图标当内容念。

### placeholder 不是标签

```html
<label for="phone">手机号</label>
<input id="phone" type="tel" autocomplete="tel" placeholder="例如 138 0000 0000" />
```

placeholder 只是示例。输入后它消失，读屏不一定念，颜色还淡。label 的 for 和输入框的 id 对上，点文字也能聚焦输入框。

## 键盘能走完，焦点别丢

### 键盘能把主流程走完

鼠标能做的操作，键盘都要能做。Tab 和 Shift+Tab 的顺序跟视觉顺序一致。Enter 激活链接、按钮和提交。Space 勾选框、按按钮。Esc 关闭弹窗和下拉。方向键在菜单、选项卡、单选组里移动。

状态要看得见。焦点框是键盘用户唯一的位置提示，别用全局 `outline: none` 抹掉。自定义样式时用 `:focus-visible`，只在键盘操作时显示。

### 弹窗要把焦点关在里面

```html
<button type="button" id="open-btn">删除文章</button>

<dialog id="confirm-dialog" aria-labelledby="confirm-title">
  <h2 id="confirm-title">确定删除这篇文章吗？</h2>
  <form method="dialog">
    <button value="cancel">取消</button>
    <button value="confirm">删除</button>
  </form>
</dialog>
```

```js
const dialog = document.querySelector('#confirm-dialog')
document.querySelector('#open-btn').addEventListener('click', () => {
  dialog.showModal() // 背景页面变为不可交互，Esc 自动关闭
})
dialog.addEventListener('close', () => {
  if (dialog.returnValue === 'confirm') deleteArticle()
})
```

原生 dialog 用 `showModal()` 打开，一大半活浏览器已经做了。背景页面不可交互，Esc 能关，关闭后焦点回到触发按钮。

手写弹窗或者用组件库的，逐条查四件事。打开时焦点移入第一个可操作项。Tab 在弹窗内循环，不跑到背后。Esc 能关。关闭后焦点回到打开它的按钮。

## 动态提示得能被念出来

```html
<!-- 页面加载时就存在，内容变化时播报 -->
<div class="toast-region" aria-live="polite"></div>
```

```js
document.querySelector('.toast-region').textContent = '文章已保存'
```

同步状态用 `aria-live="polite"`，等当前朗读停下再念。严重错误用 `role="alert"`，立即打断。

关键在时机。live 区域要在页面加载时就存在，往里改 textContent 才会播报。如果提示节点是后插进 DOM 的，插入时文字已经是最终内容，很多读屏会漏掉。

## 颜色、字号和 ARIA

### 颜色和字号也有下限

正文对比度至少 4.5:1，大号文字至少 3:1。别只用颜色表示状态，红色边框旁边补一句错误文字。正文别小于 16px，行高至少 1.5。

### ARIA 能不用就不用

原生标签能表达清楚的，别加 ARIA。用错比不用更糟，常见的是给普通容器乱套 role。

确实要补的时候：控件没有可见文字，用 `aria-label` 补名字。说明文字在别处，用 `aria-labelledby` 或 `aria-describedby` 指过去。展开收起，用 `aria-expanded` 报告状态。校验失败，用 `aria-invalid` 标记。动态播报，用 `aria-live`。`aria-hidden` 只给纯装饰元素，别用在可以聚焦的控件上。

可访问性没有一次做完的版本。先保证主流程能用键盘走完，再处理边角。原生 App、小程序各有平台规范，这篇讲的 Web 做法不能直接照搬。

## 出问题先看这几处

- 拔掉鼠标，只用键盘走一遍注册、登录、下单、提交表单。
- 在 DevTools 的无障碍树里看 role、name、state 是不是你要的。
- Lighthouse 的 Accessibility 和 axe DevTools，能扫出漏标签和低对比度。
- 亲自听：Mac 上 Cmd+F5 打开 VoiceOver，Windows 装 NVDA，把主流程听一遍。

## 想接着看

- [表单设计里，哪些校验该由前端做](/web/frontend/form-design)
- [CSS 选择器与状态样式](/web/css/selectors)
- [颜色、对比度与深色模式](/web/css/color-and-dark-mode)
