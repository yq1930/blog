---
title: SSR 与 Nuxt 入门
description: 服务器先把 HTML 画好，浏览器再接上事件，这叫注水。这篇讲 SSR、SSG、SPA 怎么选，以及常见故障怎么查。
---

# SSR 与 Nuxt 入门

第一次接 SSR，几乎都会撞上这几件事。

服务器一启动就报 `window is not defined`。控制台刷 `Hydration mismatch` 警告。页面上的发布时间，服务器渲染出来是 02:00，到浏览器里一闪变成 10:00。同一个接口，服务器请求过一次，浏览器又请求了一次。

最吓人的一种：用户 A 的页面上，出现了用户 B 的名字。

SSR 让首屏更快、对搜索引擎更友好，代价是构建、部署、调试都变复杂。上面这些坑，根子基本都在「同一份代码要在两个地方跑」。

## 先把 HTML 画出来，再接通水电

SSR 分两段：

```text
① 服务器：收到请求 → 运行 Vue 应用、获取数据 → 生成完整的 HTML → 返回给浏览器
② 浏览器：立刻显示这份 HTML（用户已经能看到内容）
          → 下载 JS → Vue 在已有的 DOM 上绑定事件、建立响应式（注水 hydration）→ 页面可以交互
```

像看房。服务器先给你一张装修好的照片，你马上知道房子什么样。施工队随后进场，把水电接通，房子才能住。注水（hydration）就是接水电：HTML 先摆在那，JS 到了再给 DOM 绑事件、建响应式。

前提是施工队手上的图纸和照片一致。浏览器渲染的结构和服务器给的 HTML 对不上，Vue 就报「注水不匹配」。严重时它会丢掉服务器结果，重新渲染一遍。SSR 的坑，一大半来自这里。

## SPA、SSR、SSG 怎么选

三种渲染方式，差别就在 HTML 在哪生成、什么时候生成。

| 方式 | HTML 在哪生成 | 首屏 | SEO | 适合 |
| --- | --- | --- | --- | --- |
| SPA | 浏览器里由 JS 生成 | 要等 JS | 差 | 后台管理、要登录的工具 |
| SSR | 服务器，每次请求现做 | 快 | 好 | 内容常变又要被搜：电商、资讯 |
| SSG | 构建时先生成 | 最快 | 好 | 内容不常变：博客、文档、官网 |

几个问题就能定下来。页面需要被搜索引擎收录，或者要有正确的分享卡片吗？不需要，SPA 最省事。内容多久变一次？构建时就能确定的用 SSG，每次请求都可能不同的用 SSR。团队养得起一个长期跑的 Node 服务吗？SSR 不能像 SPA 那样扔到静态托管上。

纯静态内容站，比如这个博客，用 VitePress 更省心。真需要在同一个项目里混用 SSR、SSG 和 SPA，Nuxt 才有价值。

## 服务器上没有 window

本地 SPA 跑得好好的，一接 SSR，服务器启动或渲染就报 `ReferenceError: window is not defined`，也可能是 `document`、`localStorage`。

原因很直接：同一份组件代码，会在 Node.js 里跑一遍。Node 里没有浏览器的 `window`、`document`、`localStorage`。`setup` 顶层的代码、`created` 钩子，在服务器上都会执行。

把访问浏览器 API 的代码挪进 `onMounted`：

```js
import { onMounted } from 'vue'

// ❌ setup 顶层，服务器上也会执行
const width = window.innerWidth

// ✅ onMounted 只在浏览器里执行
onMounted(() => {
  width.value = window.innerWidth
})
```

第三方库如果在被 import 的那一刻就摸 `window`，放 `onMounted` 也没用，因为 import 在文件开头就跑了。这时得在浏览器端动态导入：

```js
onMounted(async () => {
  const { default: Editor } = await import('some-browser-only-editor')
  editor = new Editor(el.value)
})
```

Nuxt 里还可以用 `import.meta.client` 判断当前环境。用 `<ClientOnly>` 包住只在浏览器渲染的部分。带 `.client.js` 后缀的插件，只在浏览器加载。

## 注水对不上，时间差了 8 小时

控制台警告 `Hydration text content mismatch`。页面上的「发布时间」刚打开显示 02:00，一闪变成 10:00。

两边渲染出的内容不一样，常见有三种情况。

- 服务器跑在 UTC，浏览器在北京时间（UTC+8），同一个时间戳格式化出来差 8 小时。
- 渲染时用了 `Date.now()`、`Math.random()`，两边结果不同。
- 渲染时读了 `localStorage` 里的值，服务器上没有。

修法是让两边算出来的东西一样。格式化时间时明确指定时区：

```js
const formatted = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'medium',
  timeStyle: 'short'
}).format(new Date(article.publishedAt))
```

随机值、当前时间这类东西，让服务器生成一次，随数据一起传给浏览器复用。依赖浏览器环境的内容，比如「根据本地存储显示的个性化内容」，用 `<ClientOnly>` 包起来，只在浏览器渲染。

## 同一个接口请求了两次

Network 面板里，页面加载时又请求了一次文章接口。文章内容明明已经在服务器返回的 HTML 里了。

因为你在 `setup` 里直接用了 `fetch` 或 `$fetch`。这段代码服务器执行一次，浏览器注水时又执行一次。

Nuxt 里用 `useFetch` 或 `useAsyncData`。它们在服务器上取完数据，会把结果序列化进 HTML；浏览器注水时直接复用，不再重复请求：

```vue
<script setup>
const route = useRoute()
const { data: article, error } = await useFetch(`/api/articles/${route.params.id}`)
</script>
```

SSR 真正快，前提是数据在服务器上就取好、和 HTML 一起返回。服务器只渲染一个空骨架、数据还在浏览器里请求，那和 SPA 比没啥优势。

## 用户 A 看到用户 B 的名字

线上偶发：某个用户打开页面，右上角是另一个人的昵称。

因为服务器上同一个 Node 进程同时处理很多用户的请求。把用户信息存在模块顶层的变量里：

```js
// ❌ 模块顶层：服务器上所有请求共享这一个变量
export const currentUser = ref(null)
```

A 的请求刚把 `currentUser` 设成 A，B 的请求又改成 B，A 的页面渲染时读到的是 B。浏览器里这么写没事，一个浏览器只有一个用户；到了服务器，这就是数据泄露。

所以，所有和请求相关的状态，都必须按请求隔离。Nuxt 里用 `useState('current-user', () => null)` 代替模块顶层的 `ref`，它在每个请求里都是独立的。Pinia 在 Nuxt 里会为每个请求创建新实例，按 store 用就行。自己搭 SSR，每个请求都要新建应用实例、router 和 store。

审查的时候，专门找「写在函数外面的可变状态」。

## 一个项目里，三种渲染可以混着用

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  ssr: true, // 默认开启；设为 false 则整个项目变成 SPA
  routeRules: {
    '/': { prerender: true },          // 首页构建时预渲染（SSG）
    '/blog/**': { prerender: true },   // 博客文章预渲染
    '/admin/**': { ssr: false }        // 后台只在浏览器渲染（SPA）
  }
})
```

`routeRules` 按路由决定渲染方式，前面那三种模式就能放进同一个项目。

## 最后：SSR 不是免费的

首屏快、SEO 好，都是真收益。代价也很实在。你要养一个长期运行的 Node 服务，监控内存和进程。构建、部署、调试都比静态站复杂。任何浏览器 API、任何请求级状态，都得小心处理。

内容不常变、也没有登录态的内容站，SSG 往往就够了。真需要 SSR，再上 Nuxt；一个项目要混多种渲染模式，它的价值才明显。上线前确认服务器的 Node 版本、内存和进程守护方案，别让渲染服务自己先挂。

## 出问题先看这几处

- 看服务器返回的 HTML：右键「查看网页源代码」。内容在源码里，说明服务端渲染生效了；只有空容器，说明数据或组件没在服务器上渲染。
- 注水警告：开发环境控制台会指到具体元素和内容。对照两边可能不同的东西找：时间、随机数、本地存储、屏幕尺寸。
- `window is not defined`：看堆栈来自哪个文件。来自 `node_modules` 里的库，就是导入时摸了浏览器 API，改成浏览器端动态导入。
- 数据串号：服务器日志里打每个请求的请求 ID 和用户 ID，查模块级的可变状态。
- 重复请求：Network 面板对比浏览器发出的请求和服务器已取过的数据。

## 想接着看

- [前端与 SEO](/web/frontend/seo)：为什么搜索引擎需要服务器渲染的 HTML。
- [Pinia 状态管理](/web/vue/pinia)：SSR 下 store 的隔离。
- [从 VuePress 到 VitePress](/web/vue/vuepress)：静态生成的另一种选择。
