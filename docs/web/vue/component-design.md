---
title: 组件设计与状态边界
description: 组件好不好维护，看能否一句话说清输入输出。这篇讲清 props 单向流动、列表 key 怎么选、组件为什么不该发请求。
---

# 组件设计与状态边界

下午你在改一个成员列表页。子组件里有个输入框，你想先把名字改成“新名字”，等点保存再生效。结果列表里那一行已经变了，点取消也回不去。

还有一次，列表删掉第一行，下面几行输入框里的备注全串了位。

再有一次，你写了个用户卡片，内部按 `userId` 去请求详情。放进一个二十人的列表，页面一打开，二十个请求一起发了出去。

一个组件好不好维护，就看能不能一句话说清：它接收什么、展示什么、把什么事交给外面。说不清的组件，往往一边排版一边发请求一边管校验，改哪儿都心虚。

## 数据往下流，事件往上报

Vue 里组件之间的数据是单向流动的：

```text
父组件
  │ props（数据向下传）       ▲ emit（事件向上报）
  ▼                          │
子组件 ───────────────────────┘
```

父组件把数据通过 props 交给子组件，子组件遇到事情用 emit 把事件报上去，由父组件决定怎么改数据。可以想成上级把资料交给下属，下属遇到情况汇报，但不会直接在上级的原件上涂改。

这样做的好处是，数据只有一处能改。出了问题，去父组件里找那段修改代码就够了，不用在一堆子组件里翻。

```vue
<!-- MemberItem.vue -->
<script setup>
defineProps({
  member: { type: Object, required: true },
  disabled: Boolean
})
const emit = defineEmits(['select'])
</script>

<template>
  <button type="button" :disabled="disabled" @click="emit('select', member.id)">
    {{ member.name }}
  </button>
</template>
```

事件名要写“发生了什么”，比如 `select`、`save`、`cancel`。别写“父组件打算怎么处理”，比如 `updateListAndCloseDialog`。

## 子组件别直接改 props，要改走 v-model

控制台有时会给你一行警告：`Attempting to mutate prop "value". Props are readonly.` 这个还算客气。更危险的是另一种：没有任何警告，父组件的数据已经被改了。

比如编辑弹窗里改了用户名，你还没点保存，列表里的名字已经变了；点取消，名字也回不去了。

```js
const props = defineProps({ user: Object })
props.user.name = '新名字' // ❌ 不会报警告，但直接改掉了父组件的对象
```

原因是 Vue 只拦着你给 props 本身重新赋值，比如 `props.user = ...`。但对象是按引用传的，改它的属性，改的就是父组件那个对象。

要编辑，就复制一份当本地草稿，保存时通过事件交给父组件：

```js
const props = defineProps({ user: Object })
const emit = defineEmits(['save'])

const draft = ref({ ...props.user }) // 本地副本，随便改

function onSave() {
  emit('save', { ...draft.value }) // 由父组件决定是否、如何更新
}
```

输入框、开关这类组件，确实需要子组件改值、父组件同步。Vue 3.4 起可以用 `defineModel`，它帮你把“接 prop + 触发 update 事件”这套活干了：

```vue
<!-- QuantityInput.vue -->
<script setup>
const count = defineModel({ type: Number, default: 1 })
</script>

<template>
  <button type="button" @click="count--">-</button>
  <span>{{ count }}</span>
  <button type="button" @click="count++">+</button>
</template>
```

```vue
<!-- 父组件 -->
<QuantityInput v-model="quantity" />
```

给 `count` 赋值时，实际上是向父组件发出 `update:modelValue` 事件，数据还是只有父组件能改。

## 列表删了一项，输入框为什么串位

一个可编辑列表，每行一个输入框。删掉第一行，原来第二行输入的内容跑到了第一行，最后一行空了。

```vue
<li v-for="(item, index) in items" :key="index"> <!-- ❌ -->
  {{ item.title }}
  <input placeholder="备注" />
</li>
```

`key` 是 Vue 认“这是哪一个元素”的身份证。删掉第一项后，原来第二项的下标从 1 变成了 0。Vue 一看 key 为 0 的元素还在，就复用了原来第一行的 DOM 和状态，连输入框里没绑到数据的内容也一起端过来。结果文字更新了，输入框里的内容却错了位。

```text
删除前：key=0 苹果 [备注A]   key=1 香蕉 [备注B]   key=2 橙子 [备注C]
删除苹果后，按下标复用：
        key=0 香蕉 [备注A]   key=1 橙子 [备注B]   （key=2 被删除）
```

用数据自己稳定、唯一的 ID 当 key 就行：

```vue
<li v-for="item in items" :key="item.id">
```

列表会增删、排序、过滤，就别用下标当 key。数据真没有 ID，就在拿到数据那一刻给每一项生成一个，比如 `crypto.randomUUID()`。

## 可复用的组件别自己发请求，状态也得想全

组件把“展示”和“拿数据”绑在一起，就不好复用了。放进列表就一人发一个请求；换个页面想展示现成的数据，又拦不住它发请求。

按职责拆开：

```text
pages/TeamPage.vue          页面：读取路由参数，组织整个流程
composables/useTeam.js      获取和管理数据：加载、刷新、错误状态
components/MemberCard.vue   只负责展示：接收 member，发出事件
api/team.js                 描述后端接口
```

展示组件只通过 props 拿数据。谁用它，谁负责准备数据。这样它在哪个页面都能用，测试时传一个对象进去就行。

光把数据拿出去还不够，组件那几种样子也得想全。

接口慢的时候页面一片空白。接口出错时列表区域什么都没有。数据为空时，表头孤零零挂着。这三种情况，用户都不知道发生了什么。

把加载、空数据、失败都当成组件的正常状态，用 props 或插槽明确接进来：

```vue
<MemberList
  :items="members"
  :loading="loading"
  :error="error"
  @retry="loadMembers"
>
  <template #empty>还没有成员，点击右上角邀请</template>
</MemberList>
```

一个完整的列表组件，至少要能显示四种样子：加载中、有数据、空、失败可重试。写完把这四种状态在页面上各摆一遍。

## props 一层层往下传

主题配置要从页面传给孙子的孙子，中间四层组件都得声明这个 prop，自己却根本不用。改个名字要改五个文件。

跨多层共享的环境信息，比如主题、当前用户、表单上下文，用 `provide` / `inject`。多处读写的业务状态，用组合式函数或 Pinia。也可以回头看看组件结构，用插槽让父组件直接渲染深层内容，中间组件就不用转手。

不过 `provide` / `inject` 会让依赖关系变得不显眼，只适合环境类的数据，别拿它替代所有 props。

## 状态放在哪

| 状态 | 放在哪里 |
| --- | --- |
| 输入框是否聚焦、下拉是否展开 | 组件自己内部 |
| 弹窗是否打开 | 控制弹窗的父组件 |
| 几个兄弟组件要协作的数据 | 它们最近的共同父组件 |
| 页面的列表数据 | 页面或页面使用的组合式函数 |
| 当前登录用户、全局设置 | 全局 store |

原则是放在离使用者最近的、能覆盖所有使用者的那一层。放得太高，改一点就影响一大片；放得太低，兄弟组件又拿不到。

这套分法不用背。组件还小、状态还没乱的时候，先顺手放着，真觉得绕了再往上抽。

## 出问题的时候，先看这几处

装上 Vue Devtools，在组件树里选中组件，能看到它收到的 props、本地状态、触发过的事件。这是查组件问题的第一件工具。

数据被莫名改了，在父组件里用 `watch(() => data, ..., { deep: true })` 打个断点，看调用栈是哪个组件改的。开发环境里也可以把传给子组件的对象用 `readonly()` 包一层，谁改谁报错。

列表显示错位，先看 `v-for` 的 key。请求数量不对劲，Network 面板按接口筛一下，看次数是不是和组件实例数对得上。控制台里 Vue 的警告别忽略，尤其是改 props、缺 key、未声明的事件。

## 想接着看

- [组合式函数与逻辑复用](/web/vue/composables)：把数据获取逻辑抽出来
- [前端状态管理](/web/frontend/state-management)：状态的主人是谁
- [Vue 组件测试](/web/vue/testing)：职责清晰的组件更容易测试
