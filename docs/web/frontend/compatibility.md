---
title: 浏览器兼容性
description: 兼容问题分语法、API、CSS 三类，处理方式完全不同。讲清老设备白屏、依赖没转译、Safari 日期解析这些坑。
---

# 浏览器兼容性

上线第二天，客服转来几条反馈：部分 iPhone 打开网站一片空白。你用自己的电脑和手机都试了，正常。

错误监控里只有一条 `SyntaxError: Invalid regular expression: invalid group specifier name`，全部来自 iOS 16.3 及以下的 Safari。

兼容问题最吓人的形态就是这样：一部分用户打开整个页面空白，你在自己机器上复现不了。排查下来，原因常常很小：一个正则表达式、一个依赖包里的新语法、一种日期字符串的写法。

先分清三类兼容问题，再看几个真实的白屏和报错。

## 三类问题，三种处理方式

| 类型 | 例子 | 后果 | 处理方法 |
| --- | --- | --- | --- |
| **语法** | `?.`、`??`、正则后行断言 `(?<=…)`、类私有字段 `#x` | 整个 JS 文件解析失败，一行都不会执行 | **转译**：构建时用 Babel、esbuild 改写成老语法 |
| **API** | `Array.prototype.at`、`structuredClone`、`Promise.withResolvers` | 只有调用到它时才报错 | **polyfill**：提前补上缺失的函数 |
| **CSS** | `:has()`、`@container`、`dvh` | 这条规则被忽略，样式退化 | **回退**：先写老写法，再用新写法覆盖，或用 `@supports` |

打个比方。语法不兼容，像整本书是用读者不认识的文字写的，**一页都读不了**。API 不兼容，像书里有个生词，**读到那一页才卡住**。CSS 不兼容，像插图印得不清楚，**书照样能读，只是不好看**。

所以语法问题最危险。一个依赖包里的一处新语法，就能让整个应用在老浏览器上白屏。而且语法问题**不能靠 polyfill 解决**，只能在构建时转译。

## 先定目标浏览器

兼容到什么程度，要用数据决定。看访问统计里各浏览器、各系统版本的占比，再结合业务，比如面向政企客户的系统可能要照顾老版本内核。

用 `.browserslistrc` 声明一次，Babel、Autoprefixer、PostCSS 等工具都会读取它：

```text
# .browserslistrc
> 0.5%
last 2 versions
not dead
iOS >= 14
```

在项目目录运行 `npx browserslist`，能看到这份配置实际覆盖了哪些浏览器和版本。

Vite 项目还要注意 `build.target`，它决定打包产物使用的语法版本。Vite 默认只面向较新的浏览器。需要支持旧浏览器时，用官方的 `@vitejs/plugin-legacy`。它会额外生成一份转译过的旧版代码，并按需加载 polyfill。

## 语法问题：老 iPhone 上整站白屏

### 一个正则惹的祸

某次需求里新写了一个格式化金额的正则，用到了**后行断言** `(?<=...)`：

```js
const re = /(?<=\d)(?=(\d{3})+$)/g // 在数字中间插入千分位
```

Safari 直到 16.4 才支持后行断言。旧版本 Safari 在**解析阶段**就报语法错误，它所在的整个 JS 文件都无法执行。这个文件又被打包进了主文件，于是整站白屏。

这类正则语法，通用的转译工具也无法改写。改成不用后行断言的版本：

```js
function formatThousands(value) {
  const [int, dec] = String(value).split('.')
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return dec ? `${withCommas}.${dec}` : withCommas
}
```

或者直接用浏览器内置的 `Intl.NumberFormat`：`new Intl.NumberFormat('zh-CN').format(1234567.89)`。

怎么避免再犯？三个习惯：

- 错误监控按浏览器和系统版本分组，新出现的 `SyntaxError` 要立刻关注。
- 在 ESLint 里用 `eslint-plugin-compat` 或 `es-x` 等插件，按 browserslist 检查新语法和新 API。
- 发布前用目标范围内最老的 iOS 版本真机或云真机过一遍主流程。

### 依赖包里的新语法没被转译

项目已经配了 Babel，自己写的代码都转成了老语法。但老浏览器上依然报 `SyntaxError: Unexpected token '?'`，指向的代码来自 `node_modules` 里的某个包。

因为很多构建配置为了加快速度，**默认不转译 `node_modules`**，它们假设第三方包发布时已经是兼容代码。可越来越多的包直接发布 ES2020 以上的新语法。

处理办法：

- Vite：用 `build.target` 或 `@vitejs/plugin-legacy` 处理最终产物。它们作用于打包后的全部代码，包括依赖。
- Webpack + Babel：把有问题的包加入转译范围（`include` 或 `transpileDependencies`）。
- 也可以换一个兼容性更好的替代包，或者锁到兼容的旧版本。

## API 不兼容：同样的日期，Safari 说 Invalid Date

订单页的倒计时在电脑 Chrome 里正常，部分 iPhone 上显示 `NaN:NaN:NaN`。

```js
new Date('2026-10-23 12:00:00') // Chrome：正常；部分版本的 Safari：Invalid Date
```

JavaScript 标准只规定了 ISO 格式（`2026-10-23T12:00:00`）必须能解析，其他格式由浏览器自行决定。“日期和时间之间用空格”这种常见的后端输出格式，旧版 Safari 就不认。

修法有两种：

```js
// 方案一：转成标准格式（注意：不带时区时按本地时间解析）
new Date('2026-10-23 12:00:00'.replace(' ', 'T'))

// 方案二：用日期库按明确的格式解析
dayjs('2026-10-23 12:00:00', 'YYYY-MM-DD HH:mm:ss')
```

更好的办法是从源头统一：前后端约定日期都用 ISO 8601 格式，并带上时区（如 `2026-10-23T12:00:00+08:00`），或者直接传时间戳。

## 特性检测、polyfill 和 CSS 回退

猜浏览器不可靠。UA 可以伪造，也会随版本变化。直接检测能力存不存在：

```js
// ❌ 根据 UA 猜浏览器：UA 可以伪造，也会随版本变化
if (navigator.userAgent.includes('Safari')) { /* ... */ }

// ✅ 直接检测能力是否存在
if ('IntersectionObserver' in window) {
  setupLazyLoad()
} else {
  loadAllImages() // 回退方案：全部直接加载
}
```

CSS 里用 `@supports`：

```css
.cards {
  display: flex;      /* 老浏览器：至少能排成一行并换行 */
  flex-wrap: wrap;
}

@supports (display: grid) {
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  }
}
```

更简单的回退方式，是利用“CSS 不认识的声明会被忽略”。先写老写法，再写新写法，比如 `height: 100vh; height: 100dvh;`。

polyfill 是给老浏览器补上缺失 API 的代码。全量引入会让所有用户都多下载几十 KB 用不到的代码，包括用最新浏览器的用户。

推荐让工具按 browserslist 和实际用到的 API 自动注入：

```json
{
  "presets": [
    ["@babel/preset-env", { "useBuiltIns": "usage", "corejs": 3 }]
  ]
}
```

两个注意点。polyfill 必须在业务代码之前执行，否则业务代码运行时它还没生效。`usage` 模式只分析被 Babel 处理过的文件，没转译的依赖包里用到的 API 不会被补上，和前面依赖包的问题是同一个原理。

CSS 前缀交给 Autoprefixer 根据 browserslist 自动添加，不要手写 `-webkit-`。项目里几年前手写的前缀可以清理掉。

兼容到什么程度，本质是一笔账。已经停止维护的浏览器（比如 IE 11）、占比极低又不在关键路径上的环境、兼容成本远高于收益的情况，都可以不兼容。

决定不管的时候，给这些用户一个明确提示，比如“请升级浏览器”。别让他们只看到白屏。

## 出问题先看这几处

- 白屏先看控制台第一条错误。`SyntaxError` 是语法问题，看是哪个文件、哪个语法；`xxx is not a function` / `xxx is not defined` 多半是 API 缺失。
- 在错误监控里按浏览器版本分组，找出受影响的范围，比如“只有 iOS 15 以下”，再去查对应特性的支持情况。
- 用真实环境复现。老版本 iOS 很难在模拟器里覆盖全，可以用云真机服务，或者保留几台旧设备。
- 检查构建产物。在打包后的文件里搜索可疑语法（如 `?.`、`??`），确认转译真的生效了。

## 想接着看

- [正则表达式实战](/web/JavaScript/regex)：哪些正则写法有兼容和性能风险
- [构建工具选型](/web/frontend/build-tools)：转译和打包的分工
- [前端调试技巧](/web/frontend/debugging)：线上问题如何定位
