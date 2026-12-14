---
title: 构建工具选型
description: 构建工具把开发代码变成浏览器能用的代码。子路径白屏、密钥泄露、缓存旧页面、CI 找不到文件，都从这层来。
---

# 构建工具选型

周五下午发布新版本。部署完打开 `https://example.com/admin/`，页面一片空白。控制台一排 404，请求地址是 `https://example.com/assets/index.js`，少了 `/admin/` 前缀。

本地开发明明一切正常。你在本地跑 `vite build` 也没报错，产物就在 `dist` 里。

这类问题几乎都出在同一层：构建工具把开发用的代码加工成浏览器能用的代码。加工过程中有些假设，本地不暴露，一上线就暴露。

这篇按顺序讲：它到底做了什么，开发和生产差在哪，工具怎么选，以及几个常见的翻车点。

## 你写的代码，浏览器不能直接跑

代码里有 TypeScript、Vue 单文件组件、Sass，还有成百上千个小模块。浏览器不能高效地直接跑这些。

构建工具要做六件事。转译：把 TypeScript、JSX、`.vue` 和新语法变成浏览器能跑的 JS。打包：把小模块合成少量文件，减少请求。拆分：按路由和按需切块，首屏只加载要用的。优化：压缩代码，删掉没引用的部分。处理资源：图片、字体、CSS 的引用和输出。加文件指纹：输出 `index.3f9a1c.js` 这种带内容哈希的名字，方便长期缓存。

这些事在开发时大多不做，生产构建时才全做一遍。

## 开发和生产是两套流程

以 Vite 为例。开发时不打包，浏览器请求哪个模块，就现场转译哪个，靠浏览器原生的 ES Module 加载。改一个文件只重新处理这一个文件，所以启动和热更新都快。

生产构建要完整打包、拆分、压缩、加哈希，产出一套静态文件。

打个比方：开发像餐厅现点现做，你点哪道做哪道；生产像中央厨房提前做好、分装好的套餐。食材一样，流程完全不同。

很多“开发好好的，上线就坏”的问题，根源都在这个差别上。发布前在本地跑一次 `vite build && vite preview`，能提前截住大部分。

## 选哪个工具

| 工具 | 特点 | 适合 |
| --- | --- | --- |
| **Vite** | 开发服务器启动快、配置简单；生产构建使用 Rollup 系打包器（新版本逐步切换到 Rust 编写的 Rolldown） | 新的应用项目，Vue / React 都适用 |
| **Webpack** | 生态最成熟，插件最多，配置灵活但复杂 | 已有的 Webpack 项目、需要特殊插件的大型应用 |
| **Rollup** | 产物干净，支持输出多种模块格式 | 开发 npm 包、组件库、SDK |
| **esbuild / Rspack 等** | 用 Go、Rust 编写，速度很快 | 作为其他工具的底层，或替换 Webpack 加速构建 |

多数项目用框架脚手架生成的默认配置就够了。如果你在维护几百行构建配置，先停下来想想：是工具选错了，还是在解决一个本不该存在的问题。

不要为了“用新工具”迁移。从 Webpack 换到 Vite，收益是开发速度，成本是插件替换、配置改写和回归测试。收益明显大于成本再动。

## 部署到子路径，资源全 404

应用部署在 `https://example.com/admin/` 下。打开白屏，Network 面板里请求的是 `https://example.com/assets/index.js`，全部 404。

构建工具默认假设应用在网站根路径 `/`，生成的资源地址都是 `/assets/...`，不会自动带上 `/admin/`。

配好基础路径，路由用同一个前缀：

```js
// vite.config.js
export default defineConfig({
  base: '/admin/'
})
```

```js
// router
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL), // 与 base 保持一致
  routes
})
```

`public` 目录里的资源也一样。引用时拼上 `import.meta.env.BASE_URL`，别写死以 `/` 开头的路径。

## 环境变量：取不到，或者漏进了前端

在 Vite 项目里写 `process.env.API_URL`，浏览器报 `process is not defined`。改成 `import.meta.env.API_URL`，拿到的是 `undefined`。

因为 `process.env` 是 Node.js 的东西，浏览器里没有。Vite 用 `import.meta.env` 暴露变量，而且只暴露 `VITE_` 开头的，防止服务器的变量被顺手带进前端。

```text
# .env.production
VITE_API_BASE=https://api.example.com
```

```js
const baseURL = import.meta.env.VITE_API_BASE
```

另一种翻车更麻烦：安全扫描发现前端 JS 文件里有第三方服务的密钥。

原因是有个密钥写了 `VITE_` 开头的变量。构建时这些变量会被直接替换成字符串写进 JS，任何人打开开发者工具都能看到。

前端代码里不能放任何密钥。要用密钥的服务，让前端请求自己的后端，后端带上密钥去调第三方。已经泄露的密钥要立刻作废、重新生成。

## 发布完，用户还在看旧页面

发布后部分用户还是旧界面。有人点某个菜单报错，刷新一下又好了。

这是旧的 `index.html` 被缓存了。旧 HTML 引用旧 JS 文件：服务器上旧文件还在，用户就停在旧版本；旧文件已经删了，懒加载某个页面时就 404。

给文件分两种缓存策略。`index.html` 用 `Cache-Control: no-cache`，每次都向服务器确认，它是入口，必须及时拿到新版本。带哈希的 `assets/*.js`、`*.css` 用 `Cache-Control: max-age=31536000, immutable`，内容变了文件名就变，可以放心长期缓存。

发布时把上一个版本的资源保留一段时间，还开着旧页面的用户也能继续加载。懒加载失败后的自动恢复，见 [懒加载与发布恢复](/practice/notes-release-recovery)。

## Mac 上能构建，CI 找不到模块

本地开发和构建都正常。推上去之后，Linux 上的 CI 构建失败：`Could not resolve "./components/UserCard.vue"`。

文件实际叫 `userCard.vue`，导入写的是 `UserCard.vue`。macOS 和 Windows 的文件系统默认不区分大小写，本地能找到；Linux 区分，就找不到。

还有一种情况：在 Mac 上把 `usercard.vue` 改成 `UserCard.vue`，Git 默认没记录这次改名，仓库里还是旧名字。

改法就三条：统一命名规范，用编辑器的导入自动补全，不手写路径。改大小写时用 `git mv usercard.vue UserCard.vue`。让 CI 在 Linux 上构建，尽早暴露。

## 一个 vendor 包，让缓存全废

每次发布，用户都要重新下载 1MB 的 `vendor.js`，哪怕只改了一行业务代码。

所有第三方依赖合成了一个文件。依赖稍有变化，哪怕只是升了个小工具包，整个文件哈希就变，缓存全部失效。

按变化频率拆。很少动的框架核心单独一块，长期缓存；大但只在部分页面用的库，跟着页面懒加载：

```js
// vite.config.js
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          framework: ['vue', 'vue-router', 'pinia'] // 很少变化，单独缓存
        }
      }
    }
  }
})
```

拆得太碎也不行，请求数会变多。用体积分析工具看清构成再决定。

## 出问题先看这几处

先在本地复现生产环境：`vite build && vite preview`，Webpack 项目就构建后用静态服务器打开 `dist`。大部分“只在线上出问题”的情况能在这步复现。

再看 Network 面板的 404：请求地址错在哪，是少了路径前缀，还是请求了旧文件名。

开发环境出现奇怪的依赖报错，尤其是刚升级或安装依赖后，先删 `node_modules/.vite`，或者用 `vite --force` 启动，强制重新预构建。

体积问题用 `rollup-plugin-visualizer` 之类的工具生成报告，先处理最大的几块。

CI 失败而本地成功，对比 Node 版本、包管理器版本、锁文件有没有提交，以及文件名大小写。

## 说到底，选型没那么要紧

大多数团队的构建问题不在“选错工具”。部署路径没配对，密钥漏进了前端，缓存策略没分开，CI 和本地的环境也不一致，这些才是大头。

这些地方配好，Vite 还是 Webpack 都没有本质差别。工具生态会一直变，把基础配置和发布流程弄稳，比追新更划算。

## 想接着看

- [模块化演进](/web/JavaScript/modules)：tree-shaking 和动态导入的原理。
- [环境与配置管理](/engineering/environment)：多环境配置怎么管理。
- [持续集成与发布](/engineering/ci-delivery)：把构建检查放进流水线。
