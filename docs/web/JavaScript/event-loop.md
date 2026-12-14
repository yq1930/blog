---
title: 事件循环与执行模型
description: setTimeout 为什么不立刻执行？倒计时切到后台为什么不准？加载提示为什么不出现？用厨师和订单讲清事件循环。
---

# 事件循环与执行模型

`setTimeout(fn, 0)` 不是马上执行。倒计时切到后台再回来，能差好几分钟。点了按钮先设「加载中」，再跑一段计算，加载提示一帧都没出现过。一个大循环，整个页面点到没反应。

四件事，背后是同一个东西：事件循环。

理解它之后，异步代码的执行顺序就不用猜了。你可以在脑子里推一遍，而不是背结论。

## 店里只有一个厨师

JavaScript 主线程像一家店里唯一的厨师，同一时间只能做一道菜。

**调用栈**是他手上这道菜。菜没做完，别的事一概不理。

**宏任务队列**是排队的正式订单：定时器到点、用户点击、网络响应，各变成一张订单排进来。

**微任务队列**是贴在灶台上的便签：`Promise.then` 的回调、`await` 之后的代码，都写在便签上。

**渲染**是把做好的菜摆上橱窗：浏览器把 DOM 变化真正画到屏幕上。

厨师一天的动作就是循环：

```text
┌─► 从宏任务队列取一张订单，做完（调用栈清空）
│        │
│        ▼
│   把灶台上的便签全部处理完（清空微任务队列，包括处理中新贴上的）
│        │
│        ▼
│   如果到了刷新时间，把画面更新到屏幕（渲染）
│        │
└────────┘
```

记住两条就够用。第一，当前代码没跑完，别的事都不会发生，包括渲染和响应点击。第二，微任务总在下一个宏任务之前清空。所以 Promise 回调比 `setTimeout` 先跑。

### 拿这个模型推一次输出顺序

```js
console.log('1')
setTimeout(() => console.log('2'), 0)
Promise.resolve().then(() => console.log('3'))
console.log('4')
// 输出：1 4 3 2
```

推一遍：`1`、`4` 是同步代码，最先跑。`then` 的回调成了便签，当前订单结束就处理，输出 `3`。`setTimeout` 的回调是张新订单，排最后，输出 `2`。

`await` 后面那行也是便签：

```js
async function task() {
  console.log('A')
  await null
  console.log('B') // 这一行变成微任务
}

console.log('1')
task()
console.log('2')
// 输出：1 A 2 B
```

`task()` 跑完同步部分就让出，等微任务再继续。

把常见来源归一下类：

| 类别 | 常见来源 | 什么时候执行 |
| --- | --- | --- |
| 同步代码 | 脚本顶层、函数调用 | 立即执行，直到调用栈清空 |
| 微任务 | `Promise.then/catch/finally`、`await` 之后的代码、`queueMicrotask`、`MutationObserver` | 当前任务结束后，全部清空 |
| 宏任务 | `setTimeout`、`setInterval`、用户事件、网络回调、`MessageChannel` | 每轮循环取一个 |
| 渲染前回调 | `requestAnimationFrame` | 浏览器准备绘制下一帧之前 |

## 倒计时为什么越走越慢

活动页的倒计时，开着放一会儿就比真实时间慢几秒。手机切到后台再回来，差了好几分钟。

```js
let remaining = 60
const timer = setInterval(() => {
  remaining -= 1 // ❌ 假设每次都正好过了 1 秒
  render(remaining)
}, 1000)
```

原因是定时器的时间只是**最少等待时间**，不是准确时间：

- 主线程正在做别的，到点的定时器只能排队等；
- 嵌套层级很深的定时器，浏览器会强制把间隔提到至少 4ms；
- 页面在后台时，浏览器会把定时器节流到每秒甚至每分钟一次，省电。

每次少走一点，累积起来就是明显的误差。

不要数「定时器触发了几次」。每次触发时，用**截止时间**重新算剩余时间：

```js
const deadline = Date.now() + 60_000 // 记住结束的绝对时间

const timer = setInterval(() => {
  const remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000))
  render(remaining)
  if (remaining === 0) clearInterval(timer)
}, 1000)
```

和真实时间挂钩的逻辑，倒计时、超时判断、计时器，都用时间戳差值算。活动开始、截止这类关键时间还要以服务器时间为准，因为用户的手机时间可能不准。

## 加载提示为什么一帧都没出现

点「导出」后，代码先显示加载提示，再跑一段很重的计算。结果界面卡住两秒，提示一次都没闪过，计算完直接出结果。

```js
button.addEventListener('click', () => {
  loadingEl.hidden = false   // 想先显示加载提示
  const result = heavyCalc() // 同步计算 2 秒
  loadingEl.hidden = true
  show(result)
})
```

修改 DOM 不等于立刻画到屏幕上。渲染发生在**当前任务结束之后**，而整个点击回调就是一个任务。等它结束时，`hidden` 已经被改回 `true`，浏览器根本没机会把「加载中」画出来。

修法是先让出主线程，让浏览器渲染一帧，再开始计算：

```js
function nextFrame() {
  // 等到下一帧绘制之后再继续
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
}

button.addEventListener('click', async () => {
  loadingEl.hidden = false
  await nextFrame() // 浏览器在这里把加载提示画出来
  const result = heavyCalc()
  loadingEl.hidden = true
  show(result)
})
```

真正的解法是别让重计算阻塞主线程，下一节说。但只要你需要「先让用户看到某个变化，再做耗时操作」，就得先让出一次主线程。

## 大循环为什么让页面点不动

导入几万行的表格时，页面完全卡死。按钮点不动，滚动不了，浏览器甚至提示「页面无响应」。

处理几万行数据的同步循环是一道巨大的菜。厨师做完之前，所有点击和渲染都在排队。浏览器把超过 50ms 的任务叫**长任务**，用户能明显感觉到卡。

办法一是**分片**，每处理一批就让出主线程，让点击和渲染插进来：

```js
async function processInChunks(rows, size = 500) {
  for (let i = 0; i < rows.length; i += size) {
    processBatch(rows.slice(i, i + size))
    updateProgress(Math.min(i + size, rows.length), rows.length)
    await new Promise((resolve) => setTimeout(resolve, 0)) // 让出主线程
  }
}
```

办法二是**放进 Web Worker**。Worker 是另一个线程，另一个厨师。纯计算交给它，主线程只管界面。

数据量可能很大的处理，导入、导出、解析、排序大列表，都要先估算耗时。超过几十毫秒就分片，或者丢进 Worker。

::: warning 微任务也会卡死页面
厨师会把便签**全部**处理完才去渲染，处理过程中新贴上的便签也要处理。如果代码在 `then` 里不断产生新的 `then`，渲染就永远轮不到，页面同样会卡死。让出主线程必须用宏任务（`setTimeout`、`MessageChannel`），`await Promise.resolve()` 做不到。
:::

## 动画交给 requestAnimationFrame

屏幕通常每秒刷新 60 次，约 16.7ms 一帧。`requestAnimationFrame` 的回调正好在每次绘制前执行，用它更新动画能和屏幕刷新对齐。页面在后台时，它还会自动暂停。

```js
function slideBox(duration = 600) {
  const start = performance.now()

  function frame(now) {
    // 用经过的时间算进度，而不是数帧数：掉帧时动画也不会变慢
    const progress = Math.min(Math.max((now - start) / duration, 0), 1)
    box.style.transform = `translateX(${progress * 300}px)`
    if (progress < 1) requestAnimationFrame(frame)
  }

  requestAnimationFrame(frame)
}
```

用 `setInterval` 做动画，回调时机和屏幕刷新对不齐，容易抖动和掉帧。

## 卡顿时先找长任务

页面卡了，先开 DevTools 的 Performance 面板。点录制，复现卡顿操作，停止录制。

在 Main 轨道里找右上角带红色三角的灰色块，那就是长任务。点开它，看下方的调用树（Bottom-Up 或 Call Tree），耗时最多的函数就是要优化的目标。

线上可以用 `PerformanceObserver` 监听 `longtask`，把长任务上报。这样能知道真实用户卡在了哪里。

## 最后

事件循环不是背出来的，是推出来的。记不住宏任务、微任务的分类，就在脑子里跑一遍那个循环：做完手上这道菜，处理完便签，再看要不要摆盘。

所有让主线程停不下来的代码，用户都会感觉到。区别只在于是卡 50ms 还是卡 5 秒。写交互密集的页面时，这个上限就是你的边界。

## 想接着看

- [异步流程与 Promise](/web/JavaScript/async)：Promise 的状态和错误传递
- [性能与加载体验](/web/frontend/performance)：长任务如何影响交互指标
- [动画与过渡](/web/css/animation)：哪些 CSS 属性做动画不会卡
