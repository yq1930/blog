---
title: ES6：作用域、模块与数据处理
description: 变量能活在哪、缺字段怎么兜底、数组怎么转换、模块之间怎么共享。四个地方看住，能少踩一大半语法坑。
---

# ES6：作用域、模块与数据处理

接口今天少返回了一个字段，页面上直接显示 `null`，用户截图来问。你顺手加了个默认值，第二天库存为 0 的商品全显示成「有货」。

两个 bug，一个来自 `null` 没兜住，一个来自 `||` 把 `0` 当成了空值。

ES6（ES2015）之后的语法很多，日常踩的坑集中在四个地方：变量活在哪、缺字段怎么兜底、数组怎么转换、模块之间怎么共享。下面几节，都是平时真会碰到的写法。

## 变量的活动范围

一对花括号 `{}` 可以想成一个房间。`let` 和 `const` 只在这个房间里有效，这叫块级作用域。`var` 不认花括号，只认函数这道门，叫函数作用域。

```js
if (true) {
  var a = 1
  let b = 2
}
console.log(a) // 1 —— var 穿过了 if 的花括号
console.log(b) // ReferenceError: b is not defined
```

所以 `var` 在 `if` 里声明，外面照样能用；`let` 出了这层括号就没了。

| 声明方式 | 作用域 | 能否重新赋值 | 声明前访问 |
| --- | --- | --- | --- |
| `const` | 块级 | 否 | 报错 |
| `let` | 块级 | 是 | 报错 |
| `var` | 函数级 | 是 | 得到 `undefined` |

「声明前访问会报错」的那段区域，叫暂时性死区（TDZ）：变量其实已经存在，只是还没执行到声明那一行，不许碰。

```js
console.log(price) // undefined —— 不报错，bug 被悄悄藏起来
var price = 100

console.log(total) // ReferenceError: Cannot access 'total' before initialization
let total = 100
```

`var` 让错误的执行顺序看起来能跑，`let` 和 `const` 让它当场暴露。新代码里不用再写 `var`。

## const 锁的是绑定，不是对象

用 `const` 声明了一份默认配置，某个页面改了它的属性，其他页面的行为也跟着变了。

因为 `const` 锁的是「变量指向哪个对象」，不是对象里面的内容。

```js
const config = { theme: 'light' }
config.theme = 'dark' // 允许：改的是对象内部
config = {}           // TypeError: Assignment to constant variable.
```

需要只读就冻结它，需要修改就先复制一份：

```js
const DEFAULTS = Object.freeze({ theme: 'light' }) // 只冻结第一层
const pageConfig = { ...DEFAULTS, theme: 'dark' }    // 改副本，不动原对象
```

默认用 `const`。多处共享的对象，一律当只读看，要改先复制。

## 解构默认值挡不住 null

解构就是按形状取值，一次拿多个字段，顺便给缺失的字段一个默认值。

```js
function formatProfile({ name = '匿名用户', role = 'reader' } = {}) {
  return `${name} · ${role}`
}

formatProfile({ name: '小林' }) // '小林 · reader'
formatProfile()                // '匿名用户 · reader'，最后的 = {} 防止不传参时报错
```

接口某天返回 `{ name: null }`，页面直接显示「null」，或者下一步 `name.trim()` 报 `Cannot read properties of null`。

因为解构默认值只在值严格等于 `undefined` 时生效。`null` 的意思是「字段在，值为空」，不会触发默认值。

```js
const { name = '匿名用户' } = { name: null }
console.log(name) // null，而不是 '匿名用户'
```

对可能为 `null` 的字段，用空值合并运算符 `??`。左边是 `null` 或 `undefined` 时，才取右边：

```js
const name = res.name ?? '匿名用户'
```

别图省事写 `||`。`||` 会把 `0`、`''`、`false` 都当成没值，库存为 0 时就被替换成默认值。

三者的区别记一句：解构默认值只认 `undefined`；`??` 认 `null` 和 `undefined`；`||` 连 `0`、空串、`false` 都不放过。

外部数据（接口、本地存储、URL 参数）一律用 `??` 兜底。数字和布尔字段，绝不用 `||`。

## 数组方法：写想要什么，别写怎么循环

`filter`、`map`、`reduce` 像流水线上的工位：每个工位只做一件事，不改原材料，把产出的新数组交给下一个。

```text
订单列表 ──filter(已支付)──► 已支付订单 ──map(取金额)──► [88, 56] ──reduce(求和)──► 144
```

```js
const orders = [
  { amount: 88, paid: true },
  { amount: 120, paid: false },
  { amount: 56, paid: true }
]

const paidTotal = orders
  .filter((order) => order.paid)
  .map((order) => order.amount)
  .reduce((sum, amount) => sum + amount, 0)

console.log(paidTotal) // 144
```

这几个方法怎么选：

- `map`：一项换一项，长度不变；
- `filter`：只留满足条件的项；
- `find`：找第一个匹配项，找不到返回 `undefined`；
- `some` / `every`：返回布尔值，判断是否存在、是否全部满足；
- `reduce`：能把数组揉成任意值，求和、分组、转对象。

`reduce` 不给初始值，空数组会直接崩。线上的表现是：本地测都正常，某个还没有订单的用户打开页面白屏，控制台一行 `TypeError: Reduce of empty array with no initial value`。

不传初始值时，`reduce` 拿第一项当初始值。数组为空，没有第一项，只能报错。这种 bug 只在数据为空时出现，开发阶段很难碰到。

```js
const bad = items.reduce((sum, n) => sum + n)     // ❌ 空数组时报错
const good = items.reduce((sum, n) => sum + n, 0) // ✅ 空数组时得到 0
```

所以永远传初始值。

`sort` 更阴。`[10, 9, 1].sort()` 得到 `[1, 10, 9]`，因为不传比较函数时，它把元素转成字符串逐字比较。它还会原地改数组，所有引用这个数组的地方都跟着变。

数字排序传比较函数，排序前先复制：

```js
const sorted = [...scores].sort((a, b) => a - b) // 升序，不影响 scores
// 运行环境支持 ES2023 时，也可以用不修改原数组的 toSorted
const sorted2 = scores.toSorted((a, b) => a - b)
```

::: details 同类经典坑：`['1', '2', '3'].map(parseInt)` 为什么得到 `[1, NaN, NaN]`
`map` 会给回调传三个参数：元素、下标、数组。`parseInt` 的第二个参数恰好是进制，于是实际执行的是 `parseInt('1', 0)`、`parseInt('2', 1)`、`parseInt('3', 2)`：进制 1 不合法，二进制里也没有 `3`。修复方法是写清楚参数：`list.map((s) => Number(s))`。教训：**把现成函数直接传给数组方法前，先确认它的参数含义。**
:::

## ES Module 导入的是窗口，不是复印件

`import` 拿到的不是导出值的拷贝，而是一扇能看到原变量的窗口，也就是 live binding（活的绑定）。导出方改了值，导入方马上能看到；但导入方不能透过窗口改它。

```js
// counter.js
export let count = 0
export function increment() {
  count += 1
}

// main.js
import { count, increment } from './counter.js'

increment()
console.log(count) // 1 —— 看到的是最新值
count = 5          // TypeError: Assignment to constant variable.
```

想在 `main.js` 里重置计数，写 `count = 0`，报 `Assignment to constant variable`，可 `counter.js` 里明明用的是 `let`。

因为所有导入的绑定，在导入方看来都是只读的，不管导出方用 `let` 还是 `const`。

让拥有数据的模块提供修改函数，比如 `export function reset() { count = 0 }`。一个模块只导出它负责的能力，共享状态的修改入口只留一个。

## Proxy 是个门卫

`Proxy` 可以拦截对象的读、写、删除。Vue 3 的响应式就是靠它：你给数据赋值，门卫顺手通知界面更新。

```js
function watch(target, onChange) {
  return new Proxy(target, {
    set(object, key, value, receiver) {
      const previous = Reflect.get(object, key, receiver)
      const ok = Reflect.set(object, key, value, receiver)
      if (previous !== value) onChange(key, value, previous)
      return ok
    }
  })
}

const raw = { count: 0 }
const state = watch(raw, (key, value) => console.log(`${key} → ${value}`))

state.count += 1 // 打印 count → 1
raw.count += 1   // 什么也不打印：绕过了门卫
```

最后一行是真实会踩的坑：只有经过代理对象的操作才会被拦截。在 Vue 3 里，如果你把 `reactive()` 之前的原始对象存起来再改，界面不会更新。

业务代码一般不用自己写 `Proxy`，但知道这一点，能看懂框架里「更新失灵」是怎么回事。

## 遇到值不对，先问三个问题

- 它此刻在哪个作用域：DevTools 的 Sources 面板打断点，看右侧 Scope 里是哪一层的同名变量。
- 它是 `undefined` 还是 `null`：用 `console.log(value === null, value === undefined)` 区分，两者兜底方式不同。
- 有没有别人改了共享对象：开发环境给共享对象 `Object.freeze` 一下。ES Module 默认走严格模式，再赋值会抛 `TypeError`，调用栈里就是「谁改的」。

## 想接着看

- [闭包与作用域](/web/JavaScript/closure)：块级作用域在循环和回调里的表现。
- [异步流程与 Promise](/web/JavaScript/async)：数组方法遇到 `async` 时的坑。
- [模块化演进](/web/JavaScript/modules)：从 IIFE 到 ES Module 的来龙去脉。
