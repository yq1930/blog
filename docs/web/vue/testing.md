---
title: Vue 组件测试
description: 像用户一样测组件：测按下按钮后出没出结果，不测齿轮转了几圈。也讲清断言要等更新、路由怎么给、mock 停在边界。
---

# Vue 组件测试

组件里把一个方法改了名，功能一点没变，测试却红了一片。或者反过来：测试全绿，上线还是出了 bug，同一个用例有时过有时不过。

这类情况大多不是测试写得少，而是测错了东西、环境没隔离好。

下面用咖啡机打个比方，再说清 Vue 组件测试该测什么、怎么写。

## 测咖啡，不测齿轮

测试一台咖啡机，你关心的是放好豆子、按下按钮，能不能出咖啡，咖啡对不对。你不会去检查里面的齿轮转了几圈。厂家哪天把齿轮换成皮带，只要咖啡一样，测试就不该失败。

组件也一样，它对外有契约。输入是 props、插槽和用户操作；输出是渲染出的内容、发出的事件、调用的外部接口。内部用了几个 `ref`、方法叫什么名字，都是齿轮。

测试只盯契约。重构内部时测试不会无故失败；契约一旦被破坏，测试一定能发现。

| 应该测 | 不该测 |
| --- | --- |
| 给定 props 时渲染出什么 | 组件内部某个 `ref` 的值 |
| 点击、输入后界面怎么变化、发出了什么事件 | 某个内部方法有没有被调用 |
| 加载中、空数据、出错时的显示 | Vue 的响应式是否正常（那是 Vue 的事） |
| 调用接口时传的参数 | 具体的 CSS 样式 |

如果改了内部方法名，测试就挂，通常是断言写在了齿轮上：

```js
expect(wrapper.vm.handleSubmit).toHaveBeenCalled() // ❌ 测的是“齿轮”
```

换成用户能看见的行为：

```js
await wrapper.find('input').setValue('小林')
await wrapper.find('form').trigger('submit')
expect(wrapper.text()).toContain('已添加：小林') // ✅ 测的是“咖啡”
```

查找元素也按这个原则。先用用户看得到的东西，比如按钮文字、输入框标签；其次用专门给测试的 `data-testid`；尽量不用样式类名。喜欢按角色、按标签查找的，可以用 `@testing-library/vue`。它提供 `getByRole('button', { name: '提交' })`、`getByLabelText('用户名')`，写出来的用例顺带检查了可访问性。

测多少才够？覆盖率能告诉你哪些代码完全没被测到，但不能说明测得好不好。只挂载组件、不写断言的测试，也能让覆盖率上涨。

关键流程要测足：下单、支付、权限判断，各种异常分支都走一遍。纯展示的组件少测一点无妨。更值得做的是，每修一个 bug 就补一个能复现它的测试，同一个问题不会再回来。

## 第一个测试

```bash
npm i -D vitest @vue/test-utils happy-dom
```

在 `vite.config.js` 的 `test` 配置里设置 `environment: 'happy-dom'`，让测试跑在模拟的浏览器环境中。

```js
// SubmitButton.spec.js
import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import SubmitButton from './SubmitButton.vue'

describe('SubmitButton', () => {
  it('显示传入的文案', () => {
    const wrapper = mount(SubmitButton, { props: { label: '保存' } })
    expect(wrapper.text()).toContain('保存')
  })

  it('点击时发出 submit 事件', async () => {
    const wrapper = mount(SubmitButton)
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('submit')).toHaveLength(1)
  })

  it('禁用时点击不会发出事件', async () => {
    const wrapper = mount(SubmitButton, { props: { disabled: true } })
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('submit')).toBeUndefined()
  })
})
```

三个用例是同一套结构：给定输入、执行操作、检查输出。用例名用一句话描述行为。

## 断言之前，先等界面更新

点击按钮后马上断言页面上出现了某段文字，测试失败。在浏览器里手动操作，却完全正常。

Vue 的 DOM 更新是异步的。改完数据，Vue 会在下一个微任务里统一更新 DOM。没等更新完就断言，看到的还是旧 DOM。涉及接口请求时，还要等请求的 Promise 完成。

```js
import { flushPromises } from '@vue/test-utils'

it('搜索后显示结果', async () => {
  const wrapper = mount(SearchBox)
  await wrapper.find('input').setValue('vue') // await：等待 DOM 更新
  await wrapper.find('button').trigger('click')
  await flushPromises()                         // 等待所有进行中的 Promise（比如模拟的接口）完成
  expect(wrapper.text()).toContain('Vue.js')
})
```

`trigger` 和 `setValue` 返回的 Promise 会等到 DOM 更新完成，一定要 `await`。

另一类失败更直接，一挂载组件就报错：

```text
[Vue warn]: injection "Symbol(router)" not found.
[Vue warn]: Failed to resolve component: el-button
getActivePinia() was called but there was no active Pinia.
```

应用里运行时，`main.js` 已经装好了路由、Pinia 和全局组件。测试里单独挂载组件，这些都不存在。

用 `global` 选项把组件需要的环境给它：

```js
import { createTestingPinia } from '@pinia/testing'
import { createRouter, createMemoryHistory } from 'vue-router'

const router = createRouter({ history: createMemoryHistory(), routes })

const wrapper = mount(OrderPage, {
  global: {
    plugins: [router, createTestingPinia({ initialState: { user: { name: '小林' } } })],
    stubs: { ElDialog: true } // 用占位替换掉很重、与测试无关的组件
  }
})
```

`createTestingPinia` 提供一个干净的测试用 Pinia，可以设置初始状态，store 的 action 默认换成可断言的模拟函数。没开 Vitest 的 `globals` 选项时，要显式传入 `createSpy: vi.fn`。

测试输出里的 `[Vue warn]` 别忽略。它往往直接指出缺了插件，或者 props 写错了。

## mock 停在边界上

测试覆盖率很高，全部通过。上线后接口字段改了个名，页面直接坏了。

原因常是把接口模块、子组件、store 全 mock 掉了。测试实际上只在验证：我写的 mock 和我的组件配合得好。

只 mock 系统的边界：网络请求、时间、随机数、浏览器不支持的 API。子组件、组合式函数、store 逻辑，尽量用真实的。

模拟网络请求可以用 MSW，在网络层拦截。组件代码、请求层代码都按真实方式运行，只有服务器是假的：

```js
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const server = setupServer(
  http.get('/api/orders', () => HttpResponse.json([{ id: 1, title: '测试订单' }]))
)

beforeAll(() => server.listen())
afterEach(() => server.resetHandlers())
afterAll(() => server.close())
```

`mount` 和 `shallowMount` 的选择同理。默认用 `mount`；只有子组件会发请求、或者加载了重型第三方库时，才用 `shallowMount` 或 `stubs` 把它隔开。

## 时好时坏从哪里来

同一个用例，本地总是通过，CI 上偶尔失败。或者单独跑通过，全部一起跑就挂。

常见来源有四种。依赖真实时间的，比如“3 天前”“倒计时”，用 `vi.useFakeTimers()` 加 `vi.setSystemTime(new Date('2026-01-01'))` 固定时间。依赖随机数的，模拟 `Math.random`，或者把随机数生成器当成参数传进来。

测试之间共享状态也是大坑：模块级变量、`localStorage`、store。在 `beforeEach` 里重置，每个用例创建新的 Pinia。

等的时间不够，用 `setTimeout` 硬等更常见。改成 `flushPromises`，或者用假定时器精确推进时间。

```js
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-23T10:00:00+08:00'))
})

afterEach(() => {
  vi.useRealTimers()
})
```

怀疑用例互相影响时，先单独跑这个文件，再打乱顺序跑（`--sequence.shuffle`），看失败是否和顺序有关。

## 组件测试管不到的地方

组件测试能证明组件在给定输入下表现正确。它证明不了整条链路：真实接口、登录态、浏览器行为、样式。

涉及后端权限判断的点击流程，要用集成测试或端到端测试补上。只看组件测试的绿灯，容易高估覆盖范围。

## 出问题先看这几处

- 只跑一个用例：`npx vitest -t "搜索后显示结果"`，先缩小范围。
- 看测试里的 DOM 到底长什么样：`console.log(wrapper.html())`。很多“找不到元素”，一眼就明白。
- 打开图形界面调试：`npx vitest --ui`，看每个用例的执行过程和输出。

## 想接着看

- [测试分层与回归保护](/engineering/testing)：单元、集成、端到端测试怎么分工
- [组件设计与状态边界](/web/vue/component-design)：职责清晰的组件才好测
- [可访问性实战](/web/frontend/accessibility)：按角色和标签查找元素的好处
