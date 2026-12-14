---
title: Pinia 状态管理
description: store 就是全应用共用一份的组合式函数。什么该放进去，以及解构丢响应式、退出登录残留、持久化版本出错怎么修。
---

# Pinia 状态管理

上线前一天，测试在群里问了一句：A 退出登录，B 在同一台设备登录，个人中心怎么还挂着 A 的头像和订单数？刷新一下又好了。

比这更常见的是另一种：登录明明成功了，页面上的名字还是“游客”。或者应用一启动就报 `getActivePinia()`。

这些都不是 API 用法的问题，是没想清楚 store 的边界。先搞清楚它到底是什么，后面几个问题都好办。

## store 就是全应用共用一份的组合式函数

如果你写过组合式函数，setup store 看起来几乎一样。区别只有一个：组合式函数每调用一次就新建一份状态，store 在整个应用里只建一次，所有组件拿到的是同一份。

可以把组件内部状态想成每个人自己的笔记本，store 则是公司的公告栏。所有人看的是同一块板子，谁改了，大家都看得到。

正因为是公告栏，放进去的东西要有节制：

| 状态 | 放在哪里 |
| --- | --- |
| 组件自己的输入值、展开状态 | 组件内部 `ref` |
| 父子组件之间传递的数据 | props + 事件 |
| 当前登录用户、权限、主题、购物车 | Pinia store |
| 列表、详情等服务端数据 | 组件 / 组合式函数，或 TanStack Query 这类缓存库 |

判断技巧：如果把某段状态从 store 搬回组件，功能完全不受影响，那它本来就不该在 store 里。

## 定义和修改，都收进一个地方

推荐 setup 写法，和 `<script setup>` 的风格一致：

```js
// stores/user.js
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { authApi } from '@/api/auth'

export const useUserStore = defineStore('user', () => {
  // state：用 ref 定义
  const profile = ref(null)
  const token = ref('')

  // getter：用 computed 定义，只做计算，不改数据
  const isLoggedIn = computed(() => Boolean(token.value))
  const displayName = computed(() => profile.value?.name ?? '游客')

  // action：普通函数，负责修改 state 和调用接口
  async function login(credentials) {
    const result = await authApi.login(credentials)
    token.value = result.token
    profile.value = result.profile
  }

  function $reset() {
    profile.value = null
    token.value = ''
  }

  return { profile, token, isLoggedIn, displayName, login, $reset }
})
```

修改 state 的逻辑尽量收进 action，别散在各个组件里直接赋值。这样“谁在什么时候改的”，看 action 就够了。

## 解构之后，页面不更新了

你是不是这样拿过数据：

```js
const user = useUserStore()
const { displayName } = user // ❌ 拿到的是此刻的一个字符串
```

登录成功后，页面上的名字还是“游客”。

store 本身是个响应式对象。直接解构，取出来的是那一瞬间的值，跟 store 的联系就断了，store 再变也不会通知这个变量。

修法是用 `storeToRefs` 解构。它把 state 和 getter 包成 ref，引用还在；action 是普通函数，直接解构没问题：

```js
import { storeToRefs } from 'pinia'

const user = useUserStore()
const { displayName, isLoggedIn } = storeToRefs(user) // ✅ 保持响应
const { login } = user                                  // action 直接解构即可
```

当然，不解构、模板里直接写 `user.displayName` 也完全可以。

## 在组件外面用 store，启动就报错

拦截器里要在请求头带 token，很多人会在文件顶部写一行 `const user = useUserStore()`。应用一启动就报错：

```text
[🍍]: "getActivePinia()" was called but there was no active Pinia.
Are you trying to use a store before calling "app.use(pinia)"?
```

```js
// api/http.js
import { useUserStore } from '@/stores/user'
const user = useUserStore() // ❌ 模块被导入时就执行了，此时 pinia 还没安装

http.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${user.token}`
  return config
})
```

`useUserStore()` 需要知道当前用的是哪个 pinia 实例。在组件里调用没问题；在普通模块顶层调用时，这行代码在文件被导入时就执行了，往往早于 `app.use(pinia)`。

修法是把调用放进函数里，用到时再取：

```js
http.interceptors.request.use((config) => {
  const user = useUserStore() // ✅ 拦截器执行时，pinia 早已安装
  if (user.token) config.headers.Authorization = `Bearer ${user.token}`
  return config
})
```

路由守卫同理，写在 `beforeEach` 的回调里，别放在 router 文件的顶层。

## 退出登录，上一个人的数据还在

A 退出，B 在同一台设备登录，个人中心会短暂显示 A 的头像和订单数量。

store 活在应用的整个生命周期里。退出登录只清了 token，购物车、消息这些 store 里的数据原封不动。

修法是退出时统一重置所有和用户相关的 store：

```js
async function logout() {
  await authApi.logout()
  useUserStore().$reset()
  useCartStore().$reset()
  useMessageStore().$reset()
  router.replace('/login')
}
```

选项式写法的 store 自带 `$reset()`，setup 写法要像上面那样自己实现一个。更省心的办法是退出后整页跳转登录页，内存里的状态会跟着清空。

## 发版之后，老用户打开白屏

新版本把 `profile.name` 改成了 `profile.nickname`，部分老用户打开页面白屏，报 `Cannot read properties of undefined`。清了浏览器缓存才好。

因为 store 的数据被持久化到了 `localStorage`。新代码启动时读回了旧结构的数据，再按新结构访问，就出错了。

两个办法：只持久化真正需要的字段，比如 token、主题，别整个 store 都存；给数据加版本号，版本不对就丢弃或迁移。

```js
const STORAGE_KEY = 'app-settings'
const VERSION = 2

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (saved?.version === VERSION) return saved.data
  } catch {
    // 数据损坏，当作没有
  }
  return { theme: 'system' } // 版本不对或读取失败，使用默认值
}
```

用 `pinia-plugin-persistedstate` 这类插件时也一样，只挑需要的字段（新版本的配置项叫 `pick`，旧版本叫 `paths`，以所用版本的文档为准）。

## 两个 store 互相引用

store A 初始化时读 store B 的数据，store B 初始化时又读 store A，页面直接卡死或报错。

原因是两个 store 在创建过程中互相等对方，成了循环。

修法很简单：用到的时候再去拿，别在初始化阶段读对方的状态：

```js
export const useCartStore = defineStore('cart', () => {
  const items = ref([])

  async function checkout() {
    const user = useUserStore() // 用到时再获取
    if (!user.isLoggedIn) throw new Error('请先登录')
    return orderApi.create({ items: items.value })
  }

  return { items, checkout }
})
```

如果两个 store 总是需要对方，多半是拆分的粒度有问题。把共享的部分抽到第三个 store 里。

## 服务端渲染，每个请求一个实例

服务器上同一个 Node 进程要处理很多用户的请求。store 一旦是全局单例，A 用户写进去的数据，B 用户的请求也能读到。

所以 Pinia 要求每个请求新建一个 pinia 实例。用 Nuxt 时框架会自动处理；自己搭 SSR 或使用第三方插件时，要确认它们支持这一点。

## 出问题先看这几处

- 打开 Vue Devtools 的 Pinia 面板，能看到每个 store 的当前状态。时间线里有每一次 action 调用和状态变化。
- 想知道是谁改了状态，挂上 `$subscribe` 和 `$onAction`，把调用栈打出来：

```js
const user = useUserStore()
user.$subscribe((mutation, state) => {
  console.trace('user store 变化', mutation.type, state) // 打印调用栈
})
user.$onAction(({ name, args }) => {
  console.log('调用 action：', name, args)
})
```

- 页面不更新，先检查是不是直接解构了 store。
- 只有老用户出问题，检查 `localStorage` 里持久化的数据结构，看和当前代码是否匹配。

## 想接着看

- [前端状态管理](/web/frontend/state-management)：状态应该放在哪里
- [组合式函数与逻辑复用](/web/vue/composables)：store 和组合式函数的区别
- [SSR 与 Nuxt 入门](/web/vue/ssr)：服务端渲染下的状态隔离
