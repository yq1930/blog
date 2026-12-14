---
title: VitePress 内容能力
description: Frontmatter、侧边栏、搜索、提示容器、代码块，还有在 Markdown 里写 Vue 组件，不装插件也能用。
---

# VitePress 内容能力

新同事入职第三天，想查接口错误码怎么处理。翻了三个页面，最后还是在搜索框里才找到。

还有一种：你点进一篇文档，侧边栏不高亮，也不知道自己在哪一页。

这些问题多半不是插件不够，是内容组织没做好。VitePress 自带的能力已经覆盖了大部分需求：页面信息、导航和侧边栏、本地搜索、提示框、代码块增强、在 Markdown 里用 Vue 组件。

下面按你改文档时最常用的顺序走一遍，顺带说几个容易卡住的地方。

## 先让每一页说清楚自己是什么

每篇 Markdown 顶部的 YAML 区块，用来设置这一页的信息：

```md
---
title: Axios 请求层
description: 把请求配置、登录态和错误处理收进一个请求层。
outline: [2, 3]
---
```

- `title`：浏览器标签页标题，也是搜索结果里的标题；
- `description`：搜索引擎摘要和分享卡片的描述，写「读者能解决什么问题」，别重复标题；
- `outline`：右侧目录显示哪几级标题。

## 导航和侧边栏，让读者知道自己在哪

顶部导航放少量一级入口。侧边栏放当前主题下的连续阅读路径：

```js
// docs/.vitepress/config.mjs
export default defineConfig({
  themeConfig: {
    nav: [
      { text: '前端', link: '/web/JavaScript/ES6' },
      { text: '后端', link: '/backend/overview' }
    ],
    sidebar: {
      '/web/vue/': [
        {
          text: 'Vue 与站点',
          items: [
            { text: 'Axios 请求层', link: '/web/vue/axios' },
            { text: '路由与页面状态', link: '/web/vue/router' }
          ]
        }
      ]
    }
  }
})
```

`sidebar` 的键是路径前缀：访问 `/web/vue/` 开头的页面时，显示这一组侧边栏。

### 侧边栏不高亮，或者整个消失

点进文章后，当前文章在侧边栏里没有高亮；有时侧边栏整个不见了。

多半是你写的 `link` 和页面实际地址对不上：多写了 `.md` 后缀、大小写不一致、开头少了 `/`。侧边栏消失，通常是页面路径不匹配任何一个 `sidebar` 前缀。

把你写的 `link` 统一成以 `/` 开头、不带后缀、和文件路径完全一致的形式。比如文件 `docs/web/vue/axios.md` 对应 `/web/vue/axios`。

## 搜索、提示容器和代码块

### 本地搜索：内容写好，比调参有用

```js
export default defineConfig({
  themeConfig: {
    search: { provider: 'local' }
  }
})
```

内置的本地搜索在构建时生成索引，不需要外部服务。

搜索效果主要取决于内容。标题写清楚、段落开头直接回答问题，比调搜索配置有效得多。文章很多时索引会变大，构建时可能提示「chunk 超过 500KB」，这是索引体积的正常表现，可以按需调整阈值。

### 提示容器：让重点跳出来

```md
::: tip 小提示
一般性的建议。
:::

::: warning 注意
容易出错的地方。
:::

::: danger 危险
可能造成数据丢失或安全问题的操作。
:::

::: details 点击展开
默认折叠的补充内容，适合放进阶说明。
:::
```

渲染出来就是下面这样：

::: warning 注意
容器适合放真正需要强调的内容。一页里到处都是提示框，读者反而不知道该看哪里。
:::

### 代码块能做的事

**高亮指定行**：在语言名后面写行号，比如 `js{2,4-5}`，第 2 行和第 4～5 行会被高亮。

```js{2}
const http = axios.create({
  timeout: 15_000, // 这一行被高亮了
  baseURL: import.meta.env.VITE_API_BASE_URL
})
```

**标出增删的行**：行尾加 `// [!code ++]` 或 `// [!code --]`，渲染成绿色新增或红色删除，适合写「修改前后」的对比。同理，`// [!code focus]` 聚焦某一行，`// [!code error]` 和 `// [!code warning]` 标出错误和警告。

**代码组**：同一段代码的不同写法放在一组标签页里：

````md
::: code-group

```sh [npm]
npm install -D vitepress
```

```sh [pnpm]
pnpm add -D vitepress
```

:::
````

**从文件引入代码**：单独一行写 `<<< @/snippets/useCounter.js`（`@` 指向文档根目录），构建时会把那个文件的内容插进来。示例代码放在真实文件里，可以单独运行和测试，避免文章里的代码看起来对、实际跑不通。

## 在 Markdown 里直接用 Vue 组件

每篇 Markdown 都会被编译成 Vue 组件，所以可以直接写组件，做可交互的示例：

```md
<script setup>
import Counter from '../components/Counter.vue'
</script>

下面是一个可以点击的计数器：

<Counter :initial="3" />
```

### 本地正常，构建时报 window is not defined

`docs:dev` 时组件一切正常，`docs:build` 报 `window is not defined` 或 `document is not defined`。

开发时页面只在浏览器里渲染。构建时 VitePress 要在 Node.js 里预渲染每个页面，组件里直接访问浏览器 API 的代码会在服务器上执行。原理和 [SSR 与 Nuxt 入门](/web/vue/ssr) 里讲的一样。

修法分三种。浏览器 API 放进 `onMounted`。依赖浏览器环境的第三方库，在 `onMounted` 里动态导入。整个组件只能在浏览器渲染时，用内置的 `ClientOnly` 包起来。

### 正文里的花括号和尖括号被当成模板

正文里的双花括号会被当成 Vue 插值，尖括号会被当成组件或 HTML 标签。代码相关的内容都用反引号或代码块包起来，详见 [从 VuePress 到 VitePress](/web/vue/vuepress)。

## 改样式和扩展主题

要改品牌色、字体，先覆盖默认主题提供的 CSS 变量：

```js
// docs/.vitepress/theme/index.ts
import DefaultTheme from 'vitepress/theme'
import './custom.css'

export default {
  extends: DefaultTheme
}
```

```css
/* docs/.vitepress/theme/custom.css */
:root {
  --vp-c-brand-1: #167f84;
  --vp-font-family-base: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
}
```

改动更大时，比如本站首页完全自定义，就提供自己的 `Layout` 组件。首页用自定义组件，其他页面仍用默认主题的布局。

```vue
<!-- docs/.vitepress/theme/Layout.vue -->
<script setup>
import DefaultTheme from 'vitepress/theme'
import { useData } from 'vitepress'
import Home from './Home.vue'

const { frontmatter } = useData()
</script>

<template>
  <Home v-if="frontmatter.layout === 'home'" />
  <component :is="DefaultTheme.Layout" v-else />
</template>
```

你改样式时，同时检查正文、侧边栏、移动端和键盘焦点样式。别为了好看牺牲长文阅读体验。

### 什么时候才需要插件

- 用配置、Markdown 写法或 CSS 能解决的，不装插件；
- 确实要装，先看维护状态、支持的 VitePress 版本、对构建时间的影响；
- 插件配置集中放在 `.vitepress` 目录里，别散到每篇文章中。

## 出问题先看这几处

- 侧边栏或导航异常：对比 `config` 里的 `link` 和文件实际路径，注意大小写和后缀。
- 构建报错、开发正常：多半是组件预渲染时访问了浏览器 API，或者正文里有被当成模板的花括号、标签。看报错里的文件名，定位到具体文章。
- 样式不生效：在 DevTools 里看默认主题的变量名，确认覆盖的是对的 CSS 变量。
- 提交前你在本地跑一次 `npm run docs:build`，死链和模板错误都会在这里暴露。

## 想接着看

- [从 VuePress 到 VitePress](/web/vue/vuepress)：迁移步骤和部署
- [SSR 与 Nuxt 入门](/web/vue/ssr)：为什么构建时会报 `window is not defined`
- [CSS 变量与主题系统](/web/css/design-tokens)：主题定制的原理
