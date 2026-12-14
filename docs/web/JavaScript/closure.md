---
title: 闭包与作用域
description: 闭包就是函数把出生时的变量一起背走。这篇讲清循环里的回调为什么全打同一个值、回调为什么读到旧数据、弹窗开多了为什么变卡。
---

# 闭包与作用域

你给三个按钮各绑了一个回调，想让它们打印自己的编号。点一遍，三行全是 `3`。

后来你把主题切到深色模式，按钮点下去，打印的还是浅色。

再后来，弹窗开开关关十几次，页面越来越卡；缩放窗口时，同一段布局代码跑了好几遍。

三件事看着不挨着，根子是同一个：闭包。闭包说白了，就是函数被创建时，把身边那圈变量一起背走了。它几乎无处不在，平时你感觉不到；出了问题又很难看穿，因为代码里没有任何标记提醒你。

## 变量去哪找，写的时候已经定了

JavaScript 找变量的规则叫词法作用域。意思是：一个函数能看到哪些变量，只看它写在哪，不看它在哪被调用。

下面这段代码里，`show` 写在外层，所以它看到的是外层的 `name`，哪怕它是在 `run` 里被调用的。

```js
const name = '外层'

function show() {
  return name // 写在外层旁边，所以找到的是外层的 name
}

function run() {
  const name = 'run 内部'
  return show() // 在这里调用，但 show 看不到 run 里的 name
}

run() // '外层'
```

找不到就一层层往外找，一直到全局。还找不到，才会报 `ReferenceError`。

## 函数背上了一个背包

函数被创建的那一刻，会背上一个背包，里面装着它能访问到的外层变量。之后这个函数被带到哪儿执行，背包都跟着它。

```js
function makeCounter() {
  let count = 0 // 装进背包
  return {
    inc() {
      count += 1
      return count
    },
    get() {
      return count
    }
  }
}

const counter = makeCounter()
counter.inc() // 1
counter.inc() // 2
counter.get() // 2
// 外部没有任何办法直接改 count，它成了真正的私有变量
```

注意一个细节：背包里装的是变量本身，不是变量的快照。`inc` 和 `get` 拿到的是同一个 `count`，一个改了，另一个立刻能看到。这也意味着，只要背它的函数还活着，这些变量就一直不释放。后面几个问题，都是从这一点长出来的。

这个特性有正经用处。比如搜索框，每输入一个字就发请求太浪费，通常只发最后一次。这种写法叫防抖：连续触发时，只执行最后一次。

```js
function debounce(fn, wait = 300) {
  let timer = null // 每次调用共享的背包变量

  return function (...args) {
    clearTimeout(timer) // 新输入来了，取消上一次的计划
    timer = setTimeout(() => fn.apply(this, args), wait)
  }
}

const onInput = debounce((event) => {
  search(event.target.value)
}, 300)

input.addEventListener('input', onInput)
```

`timer` 必须在多次调用之间活着，不然每次都没法清掉上一次的计划。这就是闭包在干活。

## 循环里的回调为什么全打 3

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 0)
}
// 打印 3 3 3，而不是 0 1 2
```

你以为是 0、1、2，结果是 3、3、3。问题不在回调，在 `var`。`var` 没有块级作用域，整个循环只有一个 `i`，三个回调的背包里装的是同一个变量。等它们开始执行，循环早结束了，`i` 已经是 3。

换成 `let` 就好了。`let` 每一轮都创建一个新的 `i`，三个回调各背各的。

```js
for (let i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 0) // 0 1 2
}
```

以后看到 `var` 加循环加回调，比如 `setTimeout`、事件绑定、请求回调，就多留个心眼。新代码里干脆别用 `var`。

## 回调里的数据为什么一直是旧的

页面上主题已经切成深色，按钮点下去，打印的却还是浅色。

```js
let settings = { theme: 'light' }

function bindButton(current) {
  button.addEventListener('click', () => {
    console.log(current.theme) // 读的是绑定那一刻传进来的对象
  })
}

bindButton(settings)
settings = { theme: 'dark' } // 换成了一个新对象
// 点击按钮：仍然打印 'light'
```

监听器只在绑定那一刻创建一次，背包里装的是参数 `current`，指向当时那个浅色对象。后来 `settings` 被重新赋值，指向了新对象，但没人通知监听器。

修法很简单：别信创建时捕获的值，等回调真正执行时再去读最新的数据。

```js
button.addEventListener('click', () => {
  console.log(settings.theme) // 每次点击时读取当前的 settings
})
```

React 和 Vue 里也有同一个坑。React 的 `useEffect` 里写 `setInterval(() => setCount(count + 1), 1000)`，那个 `count` 永远是第一次渲染的 0，改成 `setCount((c) => c + 1)` 才对。Vue 3 的 `setup` 里写 `const title = props.title`，拿到的是那一刻的值，想跟着父组件变，得用 `computed(() => props.title)` 或 `toRef(props, 'title')`。

规律就一句：只执行一次的代码里创建的闭包，捕获的是那一刻的数据。

## 弹窗开开关关，页面为什么越来越卡

```js
function openDialog() {
  const bigData = loadHugeTable() // 很大的数据
  window.addEventListener('resize', () => {
    layout(bigData)
  })
}
```

每打开一次弹窗，就往 `window` 上加一个监听器，关的时候从来没删。`window` 一直活着，监听器就一直活着，它背包里的 `bigData` 也跟着永远回收不掉。所以内存一路上涨，缩放窗口时那段布局代码被执行十几遍。

修法是关的时候把监听器摘掉。`AbortController` 能一次性取消用同一个 `signal` 绑定的所有监听：

```js
function openDialog() {
  const bigData = loadHugeTable()
  const controller = new AbortController()

  window.addEventListener('resize', () => layout(bigData), {
    signal: controller.signal
  })

  return function closeDialog() {
    controller.abort() // 监听器被移除，bigData 可以被回收
  }
}
```

也别听风就是雨。不是所有闭包都会泄漏。只有当闭包被一个活得比它久的东西拿着，比如 `window`、`document`、全局 store、定时器，它背包里的变量才会迟迟释放不掉。

## 别为了显得高级去包函数

闭包是好东西，但不是越多越好。一层套一层的函数，读代码的人要逐个拆开背包，才知道变量从哪来。简单逻辑老老实实写在原地，比包三层闭包强。

还有一条边界：需要私有状态时，用闭包是合理的；但别把状态藏在全局变量里，那只是把问题换了个地方。

## 出问题的时候，先看这几处

读到旧值或者错值，去 DevTools 的 Sources 面板给回调打断点，看右侧 Scope 里的 Closure 一栏。它列出的就是这个函数背包里的变量和当前值。再对一下这个回调是什么时候创建的，只创建一次的，基本就是过期闭包。

怀疑内存泄漏，打开 Memory 面板拍一次堆快照，重复几次可疑操作再拍一次，对比看哪类对象一直在涨。搜索 `Detached` 能找到已经从页面移除、却还被引用的 DOM 节点。选中它看 Retainers 引用链，通常能追到某个没移除的监听器或定时器。

## 想接着看

- [原型与继承](/web/JavaScript/prototype)：`this` 是怎么丢的，箭头函数为什么能解决
- [事件循环与执行模型](/web/JavaScript/event-loop)：为什么 `setTimeout` 回调总在循环结束后才执行
- [Vue 性能优化](/web/vue/performance)：组件卸载时该清掉什么
