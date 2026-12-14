---
title: 浏览器与 DOM 操作
description: 直接操作 DOM 的代码还在埋点、SDK 和老项目里。这篇讲清脚本什么时候跑、事件怎么绑，以及点一次为什么触发三次。
---

# 浏览器与 DOM 操作

晚上十点，埋点脚本在线上报了一个错：`Cannot read properties of null (reading 'addEventListener')`。

本地怎么点都正常。换到网速慢的环境，脚本在按钮出现之前就跑了。

另一个下午更吓人：一个用户把昵称改成 `<img src=x onerror="alert(document.cookie)">`，所有能看到他昵称的人，页面都弹了窗。

这类代码在 Vue、React 项目里少了，但没有消失。埋点、第三方 SDK、老项目、组件里的 `ref` 操作，都还在直接动 DOM。

## DOM 是一棵树，脚本用 API 改它

浏览器把 HTML 解析成一棵对象树，叫 DOM，也就是文档对象模型。

JS 没法直接改 HTML 文本，只能通过 API 读写这棵树。树一变，浏览器重新绘制页面。

```text
document
└── html
    ├── head
    └── body
        ├── header
        └── ul#todo-list
            ├── li  ← 每个节点都是一个 JS 对象
            └── li
```

几个常用的全局对象：`window` 管窗口和全局环境，定时器、视口大小、事件监听都找它。

`document` 管当前页面的 DOM 树。`location` 管地址和查询参数。`navigator` 管浏览器能力，功能检测、语言偏好用它。

布局判断用 `window.innerWidth`（视口宽度），不要用 `screen.width`（设备屏幕宽度，不随窗口变）。

## 脚本跑的时候，按钮可能还没被解析

控制台报 `Cannot read properties of null (reading 'addEventListener')`，可页面上明明有这个按钮。

```html
<head>
  <script src="./app.js"></script> <!-- 这时 body 还没被解析 -->
</head>
<body>
  <button id="save">保存</button>
</body>
```

浏览器从上往下解析 HTML，遇到普通 `<script>` 会停下来先执行它。

脚本跑的时候，下面的按钮还没解析出来，DOM 树里根本没有它。

让脚本等 DOM 解析完再执行。最省事的办法是加 `defer`：

```html
<script src="./app.js" defer></script>
```

用 `type="module"` 也行，模块脚本默认就是延迟执行的。

新项目统一用 `defer` 或模块脚本。如果你的脚本是动态插入、执行时机不确定，先看 `document.readyState`，必要时等 `DOMContentLoaded`。

## 选择元素，别靠样式类名

`querySelector` 返回第一个匹配的元素。`querySelectorAll` 返回所有匹配的元素，是个静态列表，不随 DOM 变化自动更新。

选择器应该依赖专门给 JS 用的标记，而不是样式类名：

```html
<button type="button" class="btn btn-primary" data-action="save">保存</button>
```

```js
const saveButton = document.querySelector('[data-action="save"]')
saveButton?.addEventListener('click', saveDraft)
```

如果 JS 依赖 `.btn-primary`，哪天设计把按钮颜色调整、类名改成 `.btn-main`，功能就悄悄坏了。

`data-*` 属性等于告诉所有人：这个属性有脚本在用，别乱改。

可选链 `?.` 能让“元素不存在”时安全跳过，但别用它掩盖真正的错误。关键元素缺失时，开发环境应该直接报错。

## 展示用户内容，默认用 textContent

| API | 会不会把字符串当 HTML 解析 | 建议 |
| --- | --- | --- |
| `textContent` | 不会 | 展示文本的默认选择 |
| `innerHTML` | 会 | 只用于可信的、确实需要 HTML 的内容 |
| `classList` | — | 切换样式状态 |
| `setAttribute` / `dataset` | — | 更新属性和语义 |

先看一个真实事故。

某个用户把昵称改成 `<img src=x onerror="alert(document.cookie)">`。所有能看到他昵称的人，页面都弹了窗。

把 `alert` 换成把 Cookie 发到自己服务器的代码，就能冒充这些用户。

```js
list.innerHTML += `<li>${user.name}</li>` // ❌ 用户内容被当作 HTML 执行
```

`innerHTML` 会把字符串当 HTML 解析。字符串里的标签和事件属性会被真实执行。

浏览器分不清哪些尖括号是“要展示的文字”，哪些是“要执行的标签”。

这种攻击叫 XSS，跨站脚本攻击。

修法是改用 DOM API 创建元素，文本用 `textContent` 填：

```js
function createUserItem(user) {
  const li = document.createElement('li')
  li.dataset.id = user.id
  li.textContent = user.name // 永远只当作文字
  return li
}

list.append(createUserItem(user))
```

来自用户、接口、URL 的内容，默认不配被当作 HTML。

确实要展示富文本，先用 DOMPurify 这类白名单净化库过滤。

Vue 的 `v-html`、React 的 `dangerouslySetInnerHTML` 是同样的风险点，代码评审要重点看。

## 事件会往上冒，监听器绑在上层就行

点一个按钮时，`click` 事件先在按钮上触发，然后依次传给父元素、祖父元素，一直到 `document`。

这叫事件冒泡。

可以想成小区的快递。与其每家雇一个人守门签收，不如让物业前台统一签收，再按门牌号分发。

事件委托就是这个意思：只在父元素上绑一个监听器，用 `event.target` 判断真正被点的是谁。

### 列表刷新后，新加的按钮点不动

页面初始化时给每个“删除”按钮绑了点击事件。之后用“加载更多”追加的列表项，删除按钮完全没反应。

```js
// ❌ 只绑定了“此刻已经存在”的按钮
document.querySelectorAll('.remove-btn').forEach((btn) => {
  btn.addEventListener('click', onRemove)
})
```

`querySelectorAll` 拿到的是执行那一刻的元素。后来新插入的按钮，从没被绑过。

你可以把监听器绑在一直存在的父元素上，再用 `closest` 找真正的按钮：

```js
document.querySelector('#todo-list')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]')
  if (!button) return // 点在了别处

  const item = button.closest('li')
  if (button.dataset.action === 'remove') item?.remove()
})
```

用 `closest` 而不是直接判断 `event.target`，是因为按钮里可能有图标。点到图标时，`event.target` 是图标，不是按钮。

列表、表格这类会动态增减的区域，统一用事件委托。监听器也从“每行一个”变成“整个列表一个”。

## 点一次，请求发了三次

每打开一次弹窗，“确定”按钮被点击后发的请求就多一个。第三次打开时，点一下发三个请求。

```js
function openDialog(order) {
  dialog.hidden = false
  confirmBtn.addEventListener('click', () => submit(order)) // ❌ 每次打开都新增一个监听器
}
```

`addEventListener` 只会对同一个函数引用去重。

这里每次传的都是新创建的箭头函数，所以每打开一次就追加一个监听器，越绑越多。

更糟的是，旧监听器里还记着旧的 `order`，可能提交错数据。

监听器只在初始化时绑一次，打开弹窗时只更新数据：

```js
let currentOrder = null
confirmBtn.addEventListener('click', () => submit(currentOrder)) // 只绑定一次

function openDialog(order) {
  currentOrder = order
  dialog.hidden = false
}
```

确实要在打开时绑，就在关闭时移除。可以用 `AbortController` 的 `signal` 绑定，关闭时 `abort()`。

把“绑定事件”写在只执行一次的初始化代码里，别写在“打开”“渲染”这类反复执行的函数里。

## 搜索“A&B 公司”，后端只收到 A

搜索“A&B 公司”时，后端收到的关键词只有“A”。

```js
location.href = `/search?q=${keyword}&page=1` // ❌ & 把参数截断了
```

`&`、`=`、`#`、`?` 在 URL 里有特殊含义。直接拼进去会破坏参数结构。

用 `URLSearchParams` 生成和解析参数，它会自动编码：

```js
const params = new URLSearchParams({ q: keyword, page: '1' })
location.href = `/search?${params}`

// 读取当前页面参数
const q = new URLSearchParams(location.search).get('q')
```

## 出问题先看这几处

- 元素是 `null`：先在报错那行打断点，去 Elements 面板确认此刻 DOM 里有没有它。没有就是时机问题，有就是选择器错了。
- 点一次触发多次：选中元素，看右侧 Event Listeners 标签，能看到绑了几个监听器、来自哪个文件哪一行。Chrome 控制台里也能用 `getEventListeners(元素)`。
- 元素被谁改了：Elements 面板右键 → Break on → subtree modifications。下次有代码改它就断住，调用栈里就是“凶手”。

## 想接着看

- [闭包与作用域](/web/JavaScript/closure)：没移除的监听器为什么会造成内存泄漏。
- [可访问性实战](/web/frontend/accessibility)：按钮和链接该怎么选。
- [前端调试技巧](/web/frontend/debugging)：更多 DevTools 断点用法。
