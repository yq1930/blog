---
title: Vue 性能优化
description: 打一个字卡一下、几万条数据拖慢页面、图表一悬停就报错。这篇讲 Vue 的更新范围、响应式成本和该做的清理。
---

# Vue 性能优化

你的搜索页有一千行的表格。用户在输入框里每打一个字，页面都要顿一下。

接口返回三万条记录，存进 `ref`，切换页面、排序都肉眼可见地变慢。

还有些问题更隐蔽。应用开久了越来越卡，内存一路涨。ECharts 图表能画出来，鼠标一移上去却报错。

Vue 的响应式已经帮你做了大量优化，大部分页面不需要手动处理。真出问题，通常是更新范围太大、追踪的数据太多，或者该清理的没清理。

## Vue 什么时候会重新渲染你

渲染一个组件时，Vue 会记下这次读了哪些响应式数据，相当于组件订阅了它们。之后其中一个数据变了，Vue 就通知整个组件重新渲染。

```text
渲染 SearchPage 时读取了：keyword、rows（1000 行）
                     ↓ 订阅
keyword 变化（每输入一个字）→ SearchPage 整个重新渲染，包括 1000 行表格
```

两个结论：

- 更新的单位是组件。组件里任何一个被读过的数据变了，整个模板都要重新执行一遍。组件越大，每次更新越贵。
- 响应式是有成本的。`ref` 和 `reactive` 会把对象深层包成代理，数据量大时，包装和访问都变慢。

后面这些优化，说白了都在做两件事：缩小要重新渲染的范围，减少需要追踪的数据量。

## 卡了先量，别凭感觉

- Vue Devtools 的时间线面板：看执行一次操作时，哪些组件重新渲染了、各渲染多少次。
- 开发环境打开 `app.config.performance = true`：组件初始化和更新的耗时会出现在 Performance 面板的 Timings 里。
- Chrome Performance 面板：录一次卡顿的操作，找到最长的那个任务。
- 内存持续上涨时用 Memory 面板：拍两次堆快照，搜 `Detached`，找已经移除却还被引用的 DOM。

没有测量就动手，你可能优化了一个本来就不慢的地方。

## 让一次更新只影响一小块

### 输入框和一千行表格写在同一个组件里

两者写在同一个组件里，每输入一个字，`keyword` 变化，整个组件连同表格一起重新渲染。

修法是把表格拆成单独的子组件。子组件只在自己的 props 变化时才更新：

```vue
<!-- SearchPage.vue -->
<template>
  <input v-model="keyword" placeholder="输入关键字" />
  <!-- filteredRows 只在 debouncedKeyword 变化时才重新计算 -->
  <ResultTable :rows="filteredRows" />
</template>
```

再配合防抖，让表格在用户停止输入 300ms 后才更新：

```js
const keyword = ref('')
const debouncedKeyword = ref('')
watch(keyword, debounce((value) => (debouncedKeyword.value = value), 300))

const filteredRows = computed(() =>
  rows.value.filter((row) => row.name.includes(debouncedKeyword.value))
)
```

频繁变化的小状态（输入、悬停、拖拽位置）和昂贵的大块渲染（长列表、图表）别放在同一个组件里。

### v-if 和 v-show 别用反

`v-if` 隐藏时会销毁组件、移除 DOM，再次显示要重新创建。`v-show` 只是 `display: none`，切回来很快。

所以，很少切换、或者初始就不显示的重组件用 `v-if`；频繁切换的内容用 `v-show`。

用反的代价很直接。标签页用 `v-if` 做，每次切换都转圈重新加载。十个复杂弹窗用 `v-show` 藏着，打开页面时它们全被创建，首屏跟着变慢。

### 模板里别写昂贵计算

`v-for` 里调用一个昂贵的函数，每次渲染、每一行都会重新算一遍。把它提成 `computed`，只在依赖变化时才算。

## 数据特别大时，别让响应式管全部

### 三万条记录塞进 `ref`，切页面就卡

`ref` 和 `reactive` 是深层响应式的：访问数组中每个对象、对象中每个属性，Vue 都会创建代理并追踪依赖。三万条记录、每条十几个字段，追踪开销就很可观了。

而这些数据往往只用来展示，从来不会逐字段修改。这种场景换成 `shallowRef`，它只追踪 `.value` 的整体替换：

```js
import { shallowRef } from 'vue'

const records = shallowRef([])
records.value = await api.fetchRecords() // ✅ 整体替换会触发更新

records.value.push(newRecord)            // ❌ 不会触发更新
records.value = [...records.value, newRecord] // ✅ 需要整体替换
```

| API | 适合 |
| --- | --- |
| `ref` / `reactive` | 普通业务数据，需要修改具体字段 |
| `shallowRef` / `shallowReactive` | 大数据、只整体替换的数据 |
| `markRaw` | 永远不需要响应式的对象 |

### ECharts、地图实例放进 `ref` 就出错

图表能画出来，鼠标一移上去却报 `Cannot read properties of undefined (reading 'type')`。地图 SDK 的实例存进 `reactive` 后，操作变得很慢。

这些第三方实例有自己复杂的内部结构和更新机制。Vue 把它们深层包成代理后，库内部拿到的是代理对象。依赖对象身份比较（`===`）的逻辑就会出错，每次访问内部属性也要过一层代理，性能跟着下降。

你要做的就是让它们不进响应式。用 `markRaw` 标记，或者放在 `shallowRef` 里：

```js
import { ref, shallowRef, markRaw, onMounted, onBeforeUnmount } from 'vue'
import * as echarts from 'echarts'

const chartEl = ref(null)
const chart = shallowRef(null)

onMounted(() => {
  chart.value = markRaw(echarts.init(chartEl.value))
})

onBeforeUnmount(() => {
  chart.value?.dispose() // 释放图表占用的资源
})
```

## 列表、缓存和卸载后的清理

### 两千行一次全渲染

表格一次渲染两千行，打开要好几秒，滚动也不流畅。屏幕上一时间只能看到二三十行，没必要把两千行都变成 DOM。

按你的场景选：后台表格用分页，用户按页查。聊天记录、日志要连续滚动，用虚拟滚动。信息流总量不确定，用滚动加载。

虚拟滚动只渲染可视区域内的行，滚动时复用这些 DOM 节点、替换内容。`vue-virtual-scroller`、`@tanstack/vue-virtual` 都是成熟的库，组件库的表格一般也自带虚拟滚动模式。它通常要求每行高度固定，或者可以预估。

### `keep-alive` 缓存了太多页面

为了返回时保留状态，给整个 `<router-view>` 包上 `<keep-alive>`。用久了内存越来越高，离开的页面里定时器还在发请求。

被缓存的组件不会销毁，数据、DOM、定时器都留在内存里。不加限制，访问过的每个页面都会被缓存下来。

```vue
<router-view v-slot="{ Component }">
  <keep-alive :include="['OrderList', 'ProductList']" :max="5">
    <component :is="Component" />
  </keep-alive>
</router-view>
```

- 用 `include` 只缓存确实要保留状态的页面，注意匹配的是组件 `name`；
- 用 `max` 限制缓存数量；
- 被缓存的页面在 `onDeactivated` 里暂停定时器和轮询，在 `onActivated` 里恢复。

### 组件卸载了，定时器和监听器还在跑

在几个页面之间来回切换后，页面越来越卡。Network 面板里，已经离开的页面的轮询请求还在发。

组件销毁时没清理 `setInterval`、`window.addEventListener`、WebSocket 订阅，它们就会一直运行。它们还通过闭包持有组件的数据，垃圾回收也回收不掉。

每一个「开启」都配一个「关闭」：

```js
let timer = null
onMounted(() => {
  timer = setInterval(refresh, 10_000)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('resize', onResize)
})
```

更好的做法是把「开启 + 清理」封装进组合式函数，使用方想忘都忘不了，见 [组合式函数与逻辑复用](/web/vue/composables)。

### 顺手能做的几件事

富文本编辑器、图表、地图这类大组件，用 `defineAsyncComponent(() => import('./HeavyEditor.vue'))`，用到时再加载。

只渲染一次、之后不再变的静态内容用 `v-once`。大列表里只想让某一行在特定值变化时重渲染，用 `v-memo="[item.id, item.selected]"`。

这两个指令都只对已经确认的瓶颈用，不要默认到处加。

## 出问题先看这几处

- 操作后看到和它无关的大组件也在更新：更新范围太大，先拆组件。
- 打开页面就慢、滚动也慢：DOM 太多，先看列表有没有分页或虚拟滚动。
- 内存一直涨：拍两次堆快照对比，搜 `Detached`，顺着引用链找没清理的定时器、监听器。
- 第三方库报奇怪的内部错误：先检查它的实例是不是被放进了深层响应式。

## 想接着看

- [性能与加载体验](/web/frontend/performance)：页面级的性能指标
- [闭包与作用域](/web/JavaScript/closure)：内存泄漏的原理和排查
- [组件设计与状态边界](/web/vue/component-design)：组件拆分的原则
