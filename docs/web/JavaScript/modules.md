---
title: JavaScript 模块化演进
description: import 和 require 报错各有来由。这篇理清两套模块规则、循环依赖、动态导入和 tree-shaking。
---

# JavaScript 模块化演进

你把一个老脚本从 `require` 改成 ES Module，跑起来第一句就报错：`Cannot use import statement outside a module`。

换到浏览器里，可能撞上 `require is not defined in ES module scope`，或者 `The requested module does not provide an export named 'default'`。还有一种更安静的情况：只用了一个函数，打包体积多出几百 KB。

这些报错和业务代码没关系，答案都在模块系统本身。今天新代码只写 ES Module，可 `node_modules` 里还躺着一堆 CommonJS，两套规则得同时懂。

## 从全局变量到模块，中间走了好几代

早年的脚本都写在全局作用域里，像几个人合租，共用一个冰箱。你放一瓶叫 `utils` 的牛奶，别人放一瓶叫 `utils` 的果汁，后放的把先放的盖掉。谁依赖谁全看 `<script>` 标签的顺序，顺序一乱就报 `xxx is not defined`。

模块化就是给每个人一间独立公寓。每个文件有自己的作用域，要给别人用的明确导出，要用别人的明确导入。

中间出现过好几代方案。IIFE 用函数作用域把私有变量关起来，依赖顺序还是靠人排。CommonJS 是 Node.js 的标准，`require` 和 `module.exports` 读起来很清楚，但它同步加载，不适合浏览器直接用。AMD 用 `define` 做异步加载，写法繁琐，基本退场了。UMD 运行时判断环境，一份代码兼容多处，代价是臃肿，只有老库还在用。最后是 ES Module，进了语言标准，浏览器和 Node 都支持。

## CommonJS 运行时取值，ES Module 提前画图

两套规则最核心的差别只有一句：`require` 是运行到那一行才去拿，`import` 在代码执行前就确定了依赖关系。

```js
// math.cjs
let count = 0
function inc() { count += 1 }
module.exports = { count, inc }

// main.cjs
const math = require('./math.cjs')
math.inc()
console.log(math.count) // 0 —— 导出时 count 的值被复制进了对象
```

这段 CommonJS 里，`module.exports` 导出的是当时那个对象。`count` 后来加到了 1，导出对象里的 `count` 还是 0，快照不会变。

ES Module 不一样，`import` / `export` 必须写在顶层，路径必须是固定字符串。工具不用运行代码，就能画出完整的依赖图。导入的是活的绑定，导出方改了值，导入方能看到最新的（详见 [ES6 一文](/web/JavaScript/ES6)）。

| 对比 | CommonJS | ES Module |
| --- | --- | --- |
| 语法 | `require()` / `module.exports` | `import` / `export` |
| 依赖何时确定 | 运行时 | 代码执行前（静态） |
| 导入的值 | 导出对象（基本类型值是当时的快照） | 活的绑定（只读） |
| 能否条件导入 | 能，`if (x) require('a')` | 静态 `import` 不能；用 `import()` |
| tree-shaking | 基本做不到 | 支持 |
| 文件内的 `this` | `module.exports` | `undefined` |

“静态”这一点是 ES Module 最大的价值。打包工具能据此删掉没用到的代码，编辑器能据此做跳转和重构。

## import 和 require 混着写，先看文件归哪套规则

报错最常见的原因，是文件属于哪套规则没对上。

Node.js 先看扩展名：`.mjs` 是 ES Module，`.cjs` 是 CommonJS。扩展名是 `.js` 时，往上找最近的 `package.json`。有 `"type": "module"` 就当 ES Module，没有就当 CommonJS。

所以 CommonJS 文件里写 `import`，或者 ES Module 文件里写 `require`，都会报错。浏览器同理，`<script>` 没有 `type="module"` 就不能写 `import`。

修法是统一一套规则。新项目在 `package.json` 里写 `"type": "module"`，全部用 `import`。真要加载一个只能 `require` 的文件，用 `createRequire`：

```js
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const legacy = require('./legacy-config.cjs')
```

看到这类报错，第一步先查文件扩展名和 `package.json` 的 `type` 字段。你手里这个文件归哪套规则，看这两处就够了。

## 默认导出和具名导出，别拿错

报 `does not provide an export named 'default'`，或者打印出来是 `{ default: ƒ }`，基本都是导出和导入的写法没对应。

```js
// format.js 用的是具名导出
export function formatMoney(cents) { /* ... */ }

// 使用方
import formatMoney from './format.js'    // ❌ 想要默认导出，但它没有
import { formatMoney } from './format.js' // ✅ 具名导出要用花括号
```

`export default` 和 `export function` 是两种导出方式，导入时必须对应。从 CommonJS 包导入时更容易乱。`module.exports = fn` 一般被当作默认导出，它上面的属性能不能具名导入，还要看运行环境和打包工具的兼容处理。

修法是先看对方怎么导出。打开包的入口文件或类型声明，再选对应的导入写法。拿不准就 `import * as mod from 'x'`，打印一下看结构。

自己写模块，优先用具名导出。名字固定，写错了编辑器立刻提示。默认导出可以随便起名，同一个东西在不同文件里叫不同名字，搜索和重构都麻烦。

## 循环依赖，拿到的是还没初始化的值

报 `Cannot access 'config' before initialization`，或者 CommonJS 里拿到的导出是 `undefined`，改一下 `import` 顺序报错又消失了，多半是循环依赖。

```js
// a.js
import { b } from './b.js'
export const config = { name: 'a' }
export function useB() { return b() }

// b.js
import { config } from './a.js'
export const prefix = config.name // ❌ 顶层立即使用 a 的导出
export function b() { return 1 }
```

从 `a.js` 开始加载，`a` 先去加载 `b`，`b` 又要导入 `a`。这时 `a` 还没执行完，`export const config` 还没初始化。

ES Module 里 `const` 有暂时性死区，访问直接报 `ReferenceError`。CommonJS 里拿到的是还没填完的导出对象，属性是 `undefined`。

修法有两种。把两边都要用的东西抽到第三个更底层的模块，让依赖变成单向。实在拆不开，就把使用推迟到函数内部，调用时两个模块都已经加载完。

模块依赖最好像楼层一样单向：上层依赖下层，下层不反向依赖上层。出现循环依赖，通常说明某个模块职责太杂。

## 依赖图在构建时确定，才谈得上拆包和删代码

静态 `import` 会把依赖打包进同一份代码。富文本编辑器、图表库这类很大、又不是首屏必需的模块，可以用 `import()` 在需要时再加载：

```js
async function openEditor() {
  const { Editor } = await import('./Editor.js') // 打包工具会把它拆成单独的文件
  return new Editor()
}
```

但 `import()` 的路径写成纯变量，上线后就会报 `Failed to fetch dynamically imported module`：

```js
const page = await import(pageName) // ❌ 打包工具不知道可能是哪些文件
```

原因在于，打包工具要在构建时决定把哪些文件拆成独立的块。路径完全由变量决定时，它不知道可能是哪些文件，这些文件就没被打进产物。

修法是让路径的可能范围在构建时可见。固定目录前缀和扩展名，或者列一张映射表：

```js
const pages = {
  editor: () => import('./pages/Editor.js'),
  report: () => import('./pages/Report.js')
}
const page = await pages[pageName]()
```

发布新版本后，用户浏览器里的旧页面去加载已被删除的旧文件，也会报同样的错。这属于部署问题，处理办法见 [懒加载与发布恢复](/practice/notes-release-recovery)。

tree-shaking 也靠这份静态依赖图。你只用了 lodash 的一个 `debounce`，体积却多了约 70KB，通常是整个库被导入了：

```js
import _ from 'lodash'               // ❌ 导入整个 CommonJS 版本
import { debounce } from 'lodash-es' // ✅ ES Module 版本，可以只打包用到的函数
```

CommonJS 版本导出的是运行时对象，打包工具没法判断你用了哪部分，只能整个留下。

反过来也有删过头的。给组件库加上 `"sideEffects": false` 之后样式全没了，是因为 `import './button.css'` 正是靠副作用往页面插入样式的。声明说没被使用的导入可以删，它就被删掉了。

有副作用的文件要单独列出来：

```json
{
  "sideEffects": ["*.css", "./src/polyfills.js"]
}
```

体积优化也有前提。先在构建产物里看到真实占比，再决定动哪里。老项目同时用着两套模块系统，先统一规则、补测试，再谈 tree-shaking。

## 出问题先看这几处

- 语法类报错：先看文件扩展名、`package.json` 的 `type`、`<script>` 有没有 `type="module"`。
- 导入的东西不对：`import * as mod from 'x'` 打印一下，看清真实的导出结构。
- 疑似循环依赖：用 `madge --circular src/` 列出所有循环。报错里的变量名通常就在循环链上。
- 体积异常：用 `rollup-plugin-visualizer` 生成体积图，看是哪个依赖占了大头、有没有被整体引入。

## 想接着看

- [ES6：作用域、模块与数据处理](/web/JavaScript/ES6)：导入为什么是只读的活绑定
- [构建工具选型](/web/frontend/build-tools)：Vite 为什么能利用浏览器原生模块
- [前端工程化地图](/engineering/toolchain)：模块、打包和发布在整个工程里的位置
