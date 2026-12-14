---
title: 前端与 SEO
description: 搜索结果的标题全一样、分享卡片永远是首页、一次发布整站消失。前端这几个手误，足够让收录归零。
---

# 前端与 SEO

官网用 Vue 写完，上线两周，搜品牌名只能搜到首页。点进去一看，十几个页面的标题一模一样，都是「XX 官网」。把文章链接发到微信，卡片上永远是首页的大图和介绍。

还有一种更吓人的：改完一轮上线，第二天搜索流量归零。查了半天，生产环境的 robots.txt 里写着 `Disallow: /`。

这些问题都不在运营侧，出在前端。SEO 是搜索引擎优化，它关心三件事：能不能抓到你的内容、抓到的是不是完整的那一页、愿不愿意收录。

## 搜索引擎像一位图书管理员

搜索引擎处理一个页面，大致分四步：

```text
抓取（下载 HTML）→ 渲染（执行 JS，得到完整内容）→ 索引（理解内容、存进目录）→ 排名（按搜索词推荐）
```

先下载 HTML（抓取），执行 JS 拿到完整内容（渲染），理解内容并存进目录（索引），有人搜索时再按相关度推荐（排名）。

可以把它想成图书管理员：先把书收进来，翻开读一读，给它编目录卡片，有人来问时再推荐。

问题出在「渲染」这一步。纯客户端渲染（CSR，所有内容都由浏览器执行 JS 后生成）的单页应用，下载下来的 HTML 几乎是空的：

```html
<body>
  <div id="app"></div>
  <script src="/assets/index.js"></script>
</body>
```

它像一本只有封面、内页要现场印的书。主流搜索引擎会执行 JS，但要排队、有资源限制。社交平台的分享卡片抓取程序大多不执行 JS，看到的就是空白。所以「收录慢」和「分享卡片不对」经常一起出现。

三种渲染方式怎么选：

- CSR：浏览器执行 JS 才出内容。适合登录后才能用的后台，反正也不需要 SEO。
- SSR：服务器每次请求现拼完整 HTML。适合内容经常变、又要被搜的页面，比如电商和资讯。
- SSG：构建时就把每个页面生成成 HTML 文件。适合博客、文档、官网。

你正在看的这个博客用 VitePress 静态生成，每篇文章在构建时就是一个完整的 HTML 文件，搜索引擎下载下来就能读到全文。Vue 项目要做 SSR，可以用 Nuxt，见 [SSR 与 Nuxt 入门](/web/vue/ssr)。

## 每个页面都要有自己的名片

`<title>` 是搜索结果里那一行蓝色标题，description 是下面的摘要，`og:*` 决定分享卡片长什么样。单页应用只有一个 index.html，这些东西常被写死在里面，切换路由时没人更新。

```html
<head>
  <title>JavaScript 原型链详解 - 野塘漫水</title>
  <meta name="description" content="用“自己不会就问师傅”的方式理解原型链，并避开常见坑。" />
  <link rel="canonical" href="https://example.com/web/JavaScript/prototype" />

  <!-- 分享卡片 -->
  <meta property="og:title" content="JavaScript 原型链详解" />
  <meta property="og:description" content="理解原型链，看懂 class 背后发生了什么。" />
  <meta property="og:image" content="https://example.com/og/prototype.png" />
</head>
```

| 标签 | 作用 |
| --- | --- |
| `<title>` | 搜索结果里的标题，最重要的一项，每页唯一 |
| `description` | 搜索结果里的摘要，不直接影响排名，但影响用户是否点击 |
| `canonical` | 告诉搜索引擎“这个页面的标准地址是哪个” |
| `robots` | 是否允许收录、是否跟随页面上的链接 |
| `og:*` | 社交平台分享卡片的标题、描述和图片 |

这是「名片」。名片写错，或者人人一张，搜索引擎和分享程序就分不清你在介绍哪一页。

至少要在路由切换时更新标题：

```js
router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} - 野塘漫水` : '野塘漫水'
})
```

更完善的做法是用 @unhead/vue 这类工具统一管理每页的 head，别在组件里手写 document.title。但要注意：JS 更新的 meta，不执行 JS 的抓取程序依然看不到。既要正确的分享卡片、又要被搜索收录的页面，得靠 SSR 或 SSG 把 meta 直接写进服务器返回的 HTML。

还有一个容易忽略的重复地址问题。同一篇文章，带 `?from=weixin`、`?utm_source=newsletter` 或不带末尾斜杠，都能打开。搜索引擎把它们当成好几个页面，权重就被分散了。每个页面都声明 canonical，指向不带追踪参数的标准地址，站内链接也统一用这个地址。

## 地址里别带 #，别让 404 回 200

地址是 `https://example.com/#/article/12` 这种形式，说明用的是 hash 路由。`#` 后面的部分叫片段，不会发送给服务器。搜索引擎通常把只差片段的地址当成同一页，于是整个网站只剩一个页面。

改用 history 模式（`createWebHistory()`），地址变成 `/article/12`。代价是服务器要配合：找不到对应文件的路径都返回 index.html，否则用户刷新就 404。Nginx 里加一段：

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

另一个问题更隐蔽：不存在的页面返回了 200。单页应用对任何路径都回 index.html，状态码是 200，前端再渲染一个「页面不存在」。搜索引擎看到的是一个正常页面，内容恰好是「页面不存在」，于是收进索引。这叫软 404。

SSR 项目在数据不存在时直接返回 404 状态码。纯前端项目至少给 404 页面加 `<meta name="robots" content="noindex">`，告诉搜索引擎别收录。

## 测试环境的 noindex 别带到生产

上线后流量断崖式下跌，一查生产环境的 robots.txt 里写着 `Disallow: /`。或者反过来，测试环境的地址被收录了，里面还有没发布的内容和测试数据。

原因通常是测试环境为了不被抓，配了禁止收录，而这份配置写死在代码里，跟着发布一起上了线。

```text
# 生产环境的 robots.txt
User-agent: *
Allow: /
Disallow: /admin/
Sitemap: https://example.com/sitemap.xml
```

robots.txt 和 noindex 要按环境生成，不要写死在公共代码里。测试环境也别只靠 robots.txt，它只是君子协定，爬虫不守也没辙。加上登录或 IP 白名单更实在。发布流程里再加一步，自动检查生产环境的 robots.txt 和首页的 robots meta。

## 让搜索引擎更容易读懂

搜索引擎靠标签判断哪里是正文、什么是重点。每页一个 h1，标题按层级使用，正文放进 `<main>` 和 `<article>`。这些做法同时也让读屏软件更好用，见 [可访问性实战](/web/frontend/accessibility)。

结构化数据用 JSON-LD 写清楚「这是一篇文章、谁写的、哪天发布的」。写好了，搜索结果有机会多显示一行日期或作者：

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  "headline": "JavaScript 原型链详解",
  "datePublished": "2026-08-09",
  "author": { "@type": "Person", "name": "作者名" }
}
</script>
```

另外两件事。sitemap.xml 列出重要页面的地址和更新时间，帮搜索引擎发现新页面，静态站点生成器一般能自动生成。页面性能（LCP、INP、CLS）也是排名参考之一，慢页面跳出率还高，见 [性能与加载体验](/web/frontend/performance)。

## 上线后怎么查

1. 右键「查看网页源代码」，别用 Elements 面板。源代码里没有正文和正确的 title，就说明页面依赖 JS 渲染。
2. DevTools 里禁用 JavaScript 再刷新（Ctrl/Cmd + Shift + P → Disable JavaScript），看到的内容接近不执行 JS 的抓取程序看到的。
3. 用站长工具：Google Search Console 的「网址检查」会显示它实际抓到的 HTML 和渲染结果，国内搜索引擎也有对应平台。
4. 搜 `site:你的域名`，看收录了哪些页面，有没有测试环境、404 页面和带参数的重复地址。
5. 每次发布后检查 robots.txt、首页的 robots meta 和 canonical。

## 想接着看

- [SSR 与 Nuxt 入门](/web/vue/ssr)：服务端渲染怎么做
- [路由与页面状态](/web/vue/router)：history 模式与路由配置
- [性能与加载体验](/web/frontend/performance)：Core Web Vitals
