---
title: 路由与页面状态
description: 地址栏是一个能刷新、能分享的状态容器。这篇讲清参数怎么放、组件复用怎么修，以及返回和刷新该回到哪里。
---

# 路由与页面状态

用户在列表里翻到第 3 页，点进一个详情，再点返回。列表回到了第一页顶部，他只好重新往下翻。

后台系统里还有另一种：从菜单点进「报表」一切正常，在报表页按 F5，直接变成 404。

地址栏不只是用来跳页面的。它是一个用户可以刷新、复制、收藏、前进后退的状态容器。路由设计得好，分享出去的链接打开就是对方看到的样子；设计得不好，就是上面这些事。

## URL 决定渲染哪个组件，但不一定重新创建它

Vue Router 做的事可以简化成一句：根据当前 URL 找到匹配的路由记录，把对应组件渲染到 `<router-view>` 里。

```text
/users/1  ──匹配──► { path: '/users/:id', component: UserDetail }  ──► 渲染 UserDetail
/users/2  ──匹配──► 同一条路由记录、同一个组件                      ──► 复用已有的 UserDetail 实例
```

关键在第二行。从 `/users/1` 到 `/users/2`，匹配到的是同一个组件。Vue 会复用已经存在的实例，只更新 `route.params`，不会重新创建组件。

这个优化省了性能，也成了很多路由 bug 的根源。

## 什么状态该放进 URL

| 状态 | 放在哪里 | 例子 |
| --- | --- | --- |
| 正在看的是哪个资源 | 路径参数 | `/members/42` |
| 筛选、排序、分页、当前标签页 | 查询参数 | `?status=active&page=2` |
| 输入框聚焦、下拉展开、未提交的草稿 | 组件内部 | — |

判断标准很简单：用户刷新后希望它还在，或者你分享给别人时希望对方看到同样的内容，就放进 URL。

### 参数都是字符串，先转换再校验

URL 里的参数全是字符串，而且用户能随手改。读的时候先转类型、给默认值、限范围：

```js
function parsePage(value) {
  const page = Number(value)
  return Number.isInteger(page) && page > 0 ? page : 1
}

const page = computed(() => parsePage(route.query.page))
const status = computed(() =>
  ['active', 'archived'].includes(route.query.status) ? route.query.status : 'active'
)
```

不然 `?page=abc` 会让接口收到 `NaN`，`?page=99999` 会去请求一个不存在的页。

## 换了参数，页面还显示上一个人的资料

URL 从 `/user/1` 变成 `/user/2`，页面上还是用户 1 的资料，刷新后才正常。最容易出现在详情页里点「相关用户」「上一篇」这类链接的时候。

```js
onMounted(() => {
  loadUser(route.params.id) // ❌ 只在第一次挂载时执行
})
```

原因就是上面说的组件复用。组件没被重新创建，`onMounted` 不会再来一次。

改成监听参数变化，参数变了就重新加载：

```js
watch(
  () => route.params.id,
  (id) => loadUser(id),
  { immediate: true } // 第一次也立即执行，代替 onMounted
)
```

也可以给 `<router-view>` 加 `:key="$route.fullPath"`，让参数变化时强制重建组件。这种做法简单，但整个组件会销毁重建，里面的子组件状态也一起没了，只适合比较轻的详情页。

结论：凡是依赖路由参数加载数据的组件，你都可以用 `watch` 参数来写，别指望 `onMounted`。

## 守卫一写，页面就开始无限跳转

加完「未登录跳去登录页」的守卫，页面卡住，控制台刷出一堆重定向警告，浏览器提示页面无响应。

```js
router.beforeEach((to) => {
  if (!isLoggedIn()) return '/login' // ❌ 去登录页时，也会被重定向到登录页
})
```

原因：跳到 `/login` 本身也是一次导航，也会经过 `beforeEach`。用户没登录，又被送去 `/login`，就这样转圈。

修法是明确哪些页面不用登录：

```js
router.beforeEach((to) => {
  if (to.meta.public) return true // 登录页、注册页等在路由 meta 里标记为 public
  if (!isLoggedIn()) {
    return { path: '/login', query: { redirect: to.fullPath } } // 登录后跳回原页面
  }
})
```

## 刷新一下，后台页面变 404

后台菜单和路由是按用户权限动态添加的。从首页点进「报表」正常，但在报表页按 F5，显示 404。

刷新时应用重新启动，第一次导航立刻开始匹配 `/reports`。动态路由要等「获取用户权限」的请求回来才 `addRoute`，这一刻还没加上，只能落到 404。

修法是在守卫里先确保动态路由加载完，再重新导航一次：

```js
let routesReady = false

router.beforeEach(async (to) => {
  if (to.meta.public || routesReady) return true

  const menus = await fetchUserMenus()
  buildRoutes(menus).forEach((route) => router.addRoute(route))
  routesReady = true

  return to.fullPath // 路由表已更新，重新匹配一次当前地址
})
```

两个收尾。404 兜底路由（`/:pathMatch(.*)*`）要放在动态路由之后，或者保证它的优先级最低。退出登录时记得重置 `routesReady` 并移除动态路由，否则换个账号会残留上一个人的菜单。

## 返回时，列表位置和页码都丢了

用户在列表翻到第 3 页、滚到中间，点进详情再返回。列表回到第一页顶部，得重新找。

原因是页码只存在组件内部变量里。返回时列表组件被重新创建，状态全部重置，浏览器也不知道该滚回哪里。

两个动作：

1. **页码和筛选放进 URL 查询参数**。返回时自然就恢复了，见上面「什么状态该放进 URL」。
2. **恢复滚动位置**：

```js
const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition // 浏览器前进后退时，回到之前的位置
    return { top: 0 }                       // 新打开的页面，从顶部开始
  }
})
```

如果列表数据要重新请求，请求回来前页面高度不够，滚动恢复会失效。这种情况可以用 `<keep-alive>` 缓存列表组件，或者在数据加载完再手动滚。

还有一个连带问题：在列表页切了五次筛选条件，想回上一个页面，结果要按五次返回。因为每次切换都用了 `router.push`，浏览器历史里多了一条。

分清意图就好：

- 进入新页面（打开详情、进入下一步）：`router.push`。
- 在同一个页面里调整状态（筛选、排序、翻页、纠正非法参数）：`router.replace`，不新增历史记录。

```js
function setStatus(nextStatus) {
  router.replace({ query: { ...route.query, status: nextStatus, page: 1 } })
}
```

## 快速切换，看到上一个页面的数据

从用户 1 迅速切到用户 2，页面先显示用户 2，过一会儿又变回用户 1 的资料。

用户 1 的请求比用户 2 晚返回，把正确结果覆盖了。这是竞态。

修法有两种：参数变化时取消上一次请求，或者只认最新一次请求的结果。`watch` 回调里可以注册清理函数：

```js
watch(
  () => route.params.id,
  async (id, _oldId, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort()) // 参数再次变化或组件卸载时，取消这次请求
    user.value = await getUser(id, { signal: controller.signal })
  },
  { immediate: true }
)
```

请求被取消时会抛一个取消错误。记得在调用处识别并忽略它，别弹给用户。

## 排查时先看这几处

1. 先打开 Vue Devtools 的路由面板，看你当前匹配到的路由、参数和查询参数。
2. 在守卫里打日志：`router.beforeEach((to, from) => console.log(from.fullPath, '→', to.fullPath))`。重定向循环、意外跳转一眼就看出来。
3. 路由「不存在」时，在控制台执行 `router.getRoutes()`，看此刻路由表里到底有什么。
4. 数据没刷新：在组件里加 `onMounted(() => console.log('mounted'))`，切换参数时看它有没有再打印。
5. 刷新后 404：先分清是前端没匹配上（显示应用内的 404 组件），还是服务器没配回退。后者见 [前端与 SEO](/web/frontend/seo) 里的服务器配置。

## 想接着看

- [前端状态管理](/web/frontend/state-management)：URL 也是一种状态。
- [异步流程与 Promise](/web/JavaScript/async)：竞态的原理。
- [Vue 性能优化](/web/vue/performance)：`keep-alive` 的用法和代价。
