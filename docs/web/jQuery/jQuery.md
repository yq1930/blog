---
title: jQuery：选择、遍历与事件
description: jQuery 出错常常静默。这篇讲 prop 与 attr 的区别、事件为什么重复触发，以及怎么换成原生 API。
---

# jQuery：选择、遍历与事件

后台模板里嵌着一段 jQuery。你给「确认」按钮绑了事件，用户点一次，表单却提交了三次。

另一头，复选框明明被取消了勾选，校验还是放行；控制台干干净净，没有一行报错。

这些现象看着像玄学，其实都落在 jQuery 对象和事件机制上。老项目里绕不开它，知道它怎么工作，排查能少走很多弯路。

## jQuery 对象是一组元素的遥控器

`$('.item')` 返回的不是 DOM 元素，而是一个包装了一组元素的对象，类似数组。你对它调用的方法，会作用到组里的每一个元素。

```js
$('.item').addClass('is-active') // 给所有 .item 都加上类名
```

可以把它想成一个能同时控制多台电视的遥控器。如果一台都没连上，你按什么键都不会报错，只是什么也不发生。这既是它方便的地方，也是很多静默失败的来源。

顺带记住：空集合也是对象，`if ($('.item'))` 永远为真。判断有没有找到，看 `.length`，不要看真假值。

`$('#confirm-dialog').addClass('is-open')` 执行了，弹窗没打开，控制台也没声音——多半是选择器写错，或者元素还没渲染出来。

关键操作前先查 `.length`，让问题暴露：

```js
const $dialog = $('#confirm-dialog')
if (!$dialog.length) {
  console.warn('没有找到确认弹窗元素') // 让问题暴露出来
  return
}
$dialog.addClass('is-open')
```

脚本放在 `<head>` 里时，还要等 DOM 解析完再执行：

```js
$(function () {
  // DOM 解析完成后再执行，等同于 DOMContentLoaded
})
```

找元素和遍历，常用的就几个：ID、类名、属性选择器交给 `$()`；`.find()` 找后代，`.closest()` 往上找祖先，`.filter()` 筛当前集合，`.eq(0)` 取第一个。遍历方法返回新的 jQuery 对象，可以一直链下去。

## 表单的当前状态，用 prop 不用 attr

复选框页面加载时是勾选的。用户取消勾选后，代码 `$('#agree').attr('checked')` 读到的还是 `"checked"`，没勾协议的人也过了校验。

原因是 HTML 属性（attribute）和 DOM 属性（property）不是一回事。attribute 是写在 HTML 里的初始值，用户操作不会改它。property 是元素当前的状态，用户勾选、取消时实时变化。`.attr()` 读写前者，`.prop()` 读写后者。

表单的当前状态，`checked`、`selected`、`disabled`、`value`，一律用 `.prop()` 或 `.val()`：

```js
const agreed = $('#agree').prop('checked') // ✅ 当前是否勾选
$('#submit').prop('disabled', !agreed)
```

## 事件：点一次触发三次，this 还不对

每次打开弹窗都跑一次初始化，打开三次之后，点一下「确定」提交了三次。

```js
function initDialog() {
  $('#confirm').on('click', submit) // ❌ 每次初始化都多绑一次
}
```

`.on()` 每调用一次就追加一个监听器，不会自动去重。修法一是用事件命名空间，绑之前先解绑同名空间：

```js
$('#confirm').off('click.dialog').on('click.dialog', submit)
```

更推荐修法二，事件委托。只在页面初始化时绑一次，内容怎么变都不用重绑：

```js
$(document).on('click', '[data-action="confirm"]', function () {
  submit($(this).data('id'))
})
```

事件委托还顺手解决了「动态加进来的元素没有事件」的问题，原理见 [浏览器与 DOM 操作](/web/JavaScript/browser) 里的事件冒泡。事件绑在 `document` 上，点击从目标一路冒泡上来，命中选择器才执行。

同一类问题还有 `this` 的版本：

```js
$('#list').on('click', '.remove', () => {
  $(this).closest('li').remove() // ❌ 什么都没删
})
```

箭头函数没有自己的 `this`。这里拿到的是外层代码的 `this`，模块顶层通常是 `undefined`，不是被点的那个元素。换成普通函数，或者从事件对象上取：

```js
$('#list').on('click', '.remove', (event) => {
  $(event.currentTarget).closest('li').remove() // currentTarget 是匹配到 .remove 的元素
})
```

## 别让 jQuery 越界：用户内容和框架的地盘

`.html(str)` 把字符串当 HTML 解析，`.text(str)` 只当文字。来自用户、接口、URL 的内容，一律用 `.text()`：

```js
$('#nickname').text(user.nickname) // ✅ 安全
$('#nickname').html(user.nickname) // ❌ 昵称里的脚本会被执行
```

还有一类冲突发生在框架边上。Vue 组件里用 jQuery 插件初始化了日期选择器，过一会儿它消失了，或者事件失灵。因为 Vue 按自己记录的虚拟 DOM 更新真实 DOM，jQuery 在背后改过的内容它不知道，下一次渲染就可能被覆盖或删掉。

给插件一块「独立领地」，并在组件销毁时清理：

```js
const el = ref(null)
let picker = null

onMounted(() => {
  picker = $(el.value).datepicker({ /* 配置 */ }) // 只在挂载后初始化一次
})

onBeforeUnmount(() => {
  picker?.datepicker('destroy') // 销毁插件，解绑事件，避免内存泄漏
})
```

模板里这个元素内部，不要再放由 Vue 渲染的动态内容。同一块 DOM 只让一个主人管：要么 jQuery，要么框架。

## 页面上只能有一个 $

引入某个第三方脚本后，`$` 突然不是 jQuery 了；或者 jQuery 插件报 `$(...).xxx is not a function`。原因无非两个：别的库也占了全局 `$`，或者页面引入了两个版本的 jQuery，插件挂在其中一个上，代码用的是另一个。

先看版本：控制台执行 `$.fn.jquery` 和 `jQuery.fn.jquery`。只保留一份 jQuery，插件必须在 jQuery 之后加载，否则它找不到 `$.fn`。需要和其他库共存时，用立即执行函数把 `$` 限定成 jQuery：

```js
;(function ($) {
  // 这里的 $ 一定是 jQuery
  $('.card').addClass('is-ready')
})(jQuery)
```

## 可以开始换成原生 API 了

新代码不必再依赖 jQuery，现代浏览器的原生 API 已经够用。常见写法对照：

| jQuery | 原生 |
| --- | --- |
| `$('.item')` | `document.querySelectorAll('.item')` |
| `$el.find('.x')` | `el.querySelector('.x')` |
| `$el.closest('li')` | `el.closest('li')` |
| `$el.addClass('a')` / `.toggleClass('a')` | `el.classList.add('a')` / `.toggle('a')` |
| `$el.text(s)` | `el.textContent = s` |
| `$el.prop('checked')` | `el.checked` |
| `$el.on('click', fn)` | `el.addEventListener('click', fn)` |
| `$.ajax(...)` | `fetch(...)` |

迁移不用一次重写整个页面。原生 API 没有 jQuery 的链式封装，换来的是少一层依赖、更小的体积，以及和框架相同的操作方式。已经用 jQuery 的页面，局部修改就继续用它，保持风格统一。从独立的小组件开始换，先补上行为测试，再逐个替换。改动前确认 jQuery 和插件版本，老版本的 jQuery 有已知安全漏洞，能升级就升级。

## 出问题先看这几处

- 没反应：在控制台执行同样的选择器，看 `.length` 是不是 0。
- 事件重复触发：在 Elements 面板的 Event Listeners 里看绑定数量。jQuery 绑的事件也可以用 `$._data(元素, 'events')` 查，这是内部 API，只用于调试。
- 状态读取不对：确认用的是 `.prop()` 而不是 `.attr()`。
- 插件方法不存在：检查 jQuery 版本和加载顺序，插件必须在 jQuery 之后加载。

## 想接着看

- [浏览器与 DOM 操作](/web/JavaScript/browser)：原生 DOM 与事件委托
- [原型与继承](/web/JavaScript/prototype)：`this` 是怎么确定的
- [技术债务治理](/engineering/tech-debt)：老代码的渐进式替换
