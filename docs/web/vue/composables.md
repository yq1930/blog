---
title: 组合式函数与逻辑复用
description: 把状态和行为抽成 useXxx 函数，坑不少：await 后钩子失效、组件间共享状态、props 改了也不更新。
---

# 组合式函数与逻辑复用

页面上要显示实时数据。你在一个组合式函数里 await 了配置，再注册监听器，代码看着很顺。

切几次页面，控制台开始警告，同一个事件处理函数被执行了好几遍。

另一个页面更奇怪：它的筛选条件，和刚才那个页面同步了。

## 它就是个普通函数

组合式函数（composable）是 Vue 3 复用逻辑的标准做法：把一组相关的状态和行为装进一个 useXxx 函数，多个组件一起用。

以 use 开头不是语法强制，是社区约定。文件名和函数名保持一致，搜索的时候能对得上。

它替掉了 mixin 的一堆老毛病。两个 mixin 有同名属性会悄悄覆盖，模板里用了 loading 却不知道从哪来，也没法传参。组合式函数没这些问题，因为变量就在函数作用域里，解构出来一眼看清来源。

本质上它没有任何魔法，就是在 setup 里被调用的普通函数：

```js
// useCounter.js
import { ref, computed } from 'vue'

export function useCounter(initial = 0) {
  const count = ref(initial)           // 1. 声明状态
  const double = computed(() => count.value * 2)

  function inc() { count.value++ }     // 2. 定义行为
  function reset() { count.value = initial }

  return { count, double, inc, reset } // 3. 返回需要用的东西
}
```

组件里这样用：

```vue
<script setup>
import { useCounter } from './useCounter'
const { count, double, inc } = useCounter(10)
</script>

<template>
  <button type="button" @click="inc">{{ count }}（两倍：{{ double }}）</button>
</template>
```

返回的是 ref、computed 和普通函数，组件解构出来就能用。响应式不会因为解构丢掉，这一点不用担心。

## 钩子靠「点名」找组件，await 之后就散会了

onMounted、onUnmounted 这些钩子，凭什么知道该注册到哪个组件上？

Vue 执行组件的 setup 时，会把「当前组件实例」记在一个全局变量里。setup 同步跑完，这个变量就清空。钩子被调用时，它去看这个变量，把回调挂到当前组件上。

可以想成开会点名。只有在点名的那几分钟里喊「到」，才算出席。setup 同步执行的这段时间就是点名时间。await 之后，会已经散了。

这个限制不是 bug，是设计取舍。钩子必须能找到一个归属的组件，否则它不知道该挂到哪。

所以下面这种写法，卸载时不会有人摘监听器：

```js
export async function useLiveData() {
  const config = await fetchConfig() // ❌ 在注册钩子之前 await 了
  const handler = () => refresh(config)
  window.addEventListener('focus', handler)
  onUnmounted(() => window.removeEventListener('focus', handler)) // 此时已经不在“点名时间”
}
```

控制台会警告 onUnmounted is called when there is no active component instance，然后每进一次页面就多挂一个监听器。

修法不难：钩子、watch 这类要绑定组件的调用，全放在第一个 await 之前。异步部分只负责更新数据：

```js
export function useLiveData() {
  const config = ref(null)
  const handler = () => config.value && refresh(config.value)

  onMounted(() => window.addEventListener('focus', handler))
  onUnmounted(() => window.removeEventListener('focus', handler))

  fetchConfig().then((value) => {
    config.value = value // 异步部分只负责更新数据
  })

  return { config }
}
```

组合式函数本身写成同步函数，返回响应式状态。异步结果通过更新 ref 体现，别让调用方 await 它。

## ref 写在函数外，就变成全局的

两个页面都用了 useFilter()。页面 A 选了「已完成」，打开页面 B，筛选条件也是「已完成」。

```js
const status = ref('all') // ❌ 写在函数外面：整个应用只有这一份

export function useFilter() {
  return { status }
}
```

模块顶层的代码只在第一次 import 时执行一次。写在函数外的 ref 只有一份，谁调用 useFilter() 拿到的都是它。

判断标准很简单：这份状态要跟着组件生，还是要跨组件活？前者放函数里，后者才考虑全局。

要每个组件独立，就把 ref 写进函数里：

```js
export function useFilter() {
  const status = ref('all') // 每次调用都创建新的
  return { status }
}
```

反过来，你就是要全局共享——比如当前登录用户——写在外面也可以，但要清楚后果。业务状态更推荐 Pinia，它带开发者工具，服务端渲染时也不会在用户请求之间串数据。

## 传值和 .value，两处常见的响应式断链

第一处，把 props.userId 直接传进去。父组件切了用户，里面没反应：

```js
const props = defineProps({ userId: String })
const { user } = useUser(props.userId) // ❌ 传进去的是此刻的一个字符串
```

props.userId 在被读取的那一刻，就成了普通字符串。组合式函数拿到的只是快照，和 props 的联系断了。

这类问题最难查，因为第一次渲染完全正常，只有参数变了以后才不对。

传 getter 或 ref，里面用 toValue()（Vue 3.3+）统一读，再用 watch 跟着变：

```js
// useUser.js
import { ref, watch, toValue } from 'vue'

export function useUser(userId) {
  // userId 可以是普通值、ref 或 getter 函数
  const user = ref(null)

  watch(
    () => toValue(userId),
    async (id) => {
      user.value = id ? await api.getUser(id) : null
    },
    { immediate: true }
  )

  return { user }
}
```

```js
// 组件里：传入 getter，保持和 props 的联系
const { user } = useUser(() => props.userId)
```

第二处，返回 .value：

```js
// ❌ 返回的是数字，不再响应
export function useFirst() {
  const list = ref([1, 2, 3])
  return { first: list.value[0] }
}

// ✅ 返回 computed，保持和源数据的联系
export function useFirst() {
  const list = ref([1, 2, 3])
  const first = computed(() => list.value[0])
  return { list, first }
}
```

数字返回出去，就不再响应式了。想保持响应，返回 ref 或 computed 本身，别返回它们的 .value。

## 参数变得快，旧请求会盖掉新结果

快速切用户 1、用户 2，最后页面显示的却是用户 1。因为用户 1 的请求回得晚，盖掉了后面的正确结果。

竞态不只出现在手动切换的时候。搜索框每敲一个字发一次请求，同样会撞上。

watch 回调的第三个参数可以注册清理函数，参数再变、或者组件卸载时执行：

```js
watch(
  () => toValue(userId),
  async (id, _oldId, onCleanup) => {
    let cancelled = false
    onCleanup(() => {
      cancelled = true // 这次结果作废
    })
    const data = id ? await api.getUser(id) : null
    if (!cancelled) user.value = data
  },
  { immediate: true }
)
```

请求库支持取消时，在清理函数里直接调 controller.abort() 更好，连网络请求都省了。

## 把依赖当参数传，测试才好替

组合式函数里直接 import 具体的接口模块，测试时很难换掉。把依赖当参数传进来，测试传假数据就行：

```js
export function useList(fetcher) {
  const items = ref([])
  const loading = ref(false)

  async function load() {
    loading.value = true
    try {
      items.value = await fetcher()
    } finally {
      loading.value = false
    }
  }

  return { items, loading, load }
}

// 组件里
const { items, load } = useList(() => api.listMembers({ status: 'active' }))
```

## 什么时候值得抽

值得抽的情况不多，主要两类。同一组「状态 + 行为」在两个以上组件里重复出现。另一种是逻辑能独立存在，输入输出清楚，比如分页、表单提交、窗口尺寸、倒计时。

不必抽的情况也很明确。只有一个组件用、逻辑简单，直接写在 script setup 里更好读；跨很多页面共享、需要调试追踪的业务状态，用 Pinia。

组合式函数不是越多越好。为了复用，把三行代码抽成一个函数，只会让后来的人多点两次跳转。等第二处真的出现时再抽，通常来得及。

抽出来的东西还得能单独测。如果写测试比不抽还费劲，说明边界没找对，回去再看一眼输入输出。

## 想接着看

- [闭包与作用域](/web/JavaScript/closure)：组合式函数里的状态为什么能「记住」
- [Pinia 状态管理](/web/vue/pinia)：需要全局共享时的选择
- [Vue 组件测试](/web/vue/testing)：如何测试组合式函数
