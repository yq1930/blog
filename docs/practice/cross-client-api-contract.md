---
title: 跨端 API 契约：PC、H5 和小程序怎样统一
description: 同一个接口被 PC、H5、小程序调用，各端判断成功的方式却不同。讲清统一响应、登录恢复和幂等约定。
---

# 跨端 API 契约：PC、H5 和小程序怎样统一

同一个接口，三个端各写各的。

```text
PC 判断 success
H5 判断 code
小程序匹配中文错误文案
```

接口没有共同语言，任何一处改动都要逐端排查。后端把提示文案改了一句，小程序的登录跳转就失效了。

登录过期时，H5 连续弹出三个登录框；网络一慢，同一笔预约被提交了两次。这些代码来自三个 Vue 项目和几个小程序项目，删掉了真实地址、业务参数和身份信息。

## 底层可以不一样，页面看到的必须一样

不同年代、不同环境，自然形成不同的请求写法：

- PC 管理端：Axios 实例加独立的 API 模块。
- Vue 2 移动 H5：挂在 `Vue.prototype` 上的公共请求方法。
- 另一个 H5：自己封装的 `XMLHttpRequest`。
- 原生小程序：`wx.request` 外面再包一层登录和错误处理。

这就像同事分别用电话、邮件、微信找你。工具不同没关系，但「办好了」「办不了」「要补材料」的说法得一致。

```text
Axios ─────────┐
XMLHttpRequest ├──▶ 统一 ApiResult ──▶ 页面
wx.request ────┘
```

你要做的，是让页面只认 `ApiResult` 这一种形状。

## 先把响应结构定下来

成功长这样：

```json
{
  "ok": true,
  "data": {
    "id": "demo_001",
    "status": "confirmed"
  },
  "requestId": "req_demo_001"
}
```

失败长这样：

```json
{
  "ok": false,
  "error": {
    "code": "RESOURCE_CONFLICT",
    "message": "当前内容已经发生变化",
    "retryable": false
  },
  "requestId": "req_demo_002"
}
```

两个结构合起来看，一共四个字段。`ok` 表示业务成不成功，`data` 是成功时的数据，`error` 是失败详情，`requestId` 用来串日志。

`error` 里再分三个：`code` 给程序判断，`message` 给用户看，`retryable` 表示能不能自动重试。

## 别拿中文文案判断程序逻辑

后端把提示从「请重新登录」改成了「登录已过期，请重新登录」。小程序的自动跳转登录页就失效了，用户卡在页面上。

```js
if (message === '请重新登录') {
  goToLogin()
}
```

文案是给人看的，随时可能改措辞、翻译成别的语言。拿它控制程序逻辑，改一个字就断。程序判断 HTTP 401 或稳定的错误码 `error.code`，`message` 只用来展示。

## HTTP 状态码只用这几种

不用记很多，把常用的统一掉：

- 200 / 201：成功，直接展示结果。
- 400：输入格式有误，标到表单字段上。
- 401：没有有效登录态，触发一次登录恢复。
- 403：登录了但没权限，展示无权限提示。
- 404：当前范围找不到资源，给空态或返回列表。
- 409：数据被别人改过，刷新后让用户确认。
- 429：请求太快，等一会儿再试。
- 5xx：没拿到成功响应，写操作结果可能未知。先查询再决定要不要重试。

状态码描述通用结果，业务错误码描述具体原因。两者不冲突。

## 请求层只留一个入口

PC 项目的封装可以简化成这样：

```js
const service = axios.create({
  baseURL: process.env.BASE_API,
  timeout: 15000
})

service.interceptors.request.use(config => {
  config.headers['X-Request-Id'] = createRequestId()
  config.headers.Authorization = sessionStore.authorization()
  return config
})

service.interceptors.response.use(
  response => unwrap(response),
  error => Promise.reject(normalizeError(error))
)
```

实际项目还要处理历史参数和不同环境。页面不需要知道这些，它只调业务 API。比如取消预约时带一个 `Idempotency-Key` 头，重发时才不会执行两次。

H5 和小程序只是换掉传输层。H5 用 `XMLHttpRequest`，小程序用 `wx.request`，各自包成 Promise，最后交回同样形状的 `data` 和 `ApiError`。

```js
function sendByMiniProgram(options) {
  return new Promise((resolve, reject) => {
    wx.request({
      ...options,
      success: result => Promise.resolve()
        .then(() => parseResponse(result))
        .then(resolve, reject),
      fail: error => reject(normalizeError(error))
    })
  })
}
```

注意小程序的 `success` 回调只表示「收到了响应」。HTTP 状态是 401 或 500 时，它照样进 `success`。所以判断要统一放在 `parseResponse` 里。

## 登录过期时，只恢复一次

一个页面同时发五个请求，登录恰好过期。五个请求都收到 401，各自去跳登录或刷新登录态。结果连续弹窗，来回跳转。

原因是每个请求独立处理 401，不知道别人已经在处理了。修法叫 single-flight（单飞）：同一时间只让一个登录恢复任务跑，其他请求等它的结果。

```js
let renewing = null

function renewSessionOnce() {
  if (!renewing) {
    renewing = Promise.resolve().then(
      () => sessionService.renew()
    ).then(
      value => {
        renewing = null
        return value
      },
      error => {
        renewing = null
        throw error
      }
    )
  }

  return renewing
}
```

登录恢复后，查询请求通常可以重发。写请求只有带幂等键时才能安全重发。前端通用写法见 [Axios 请求层](/web/vue/axios)。

## 按钮置灰挡不住重复提交

按钮在请求期间已经置灰，后台还是偶尔出现两条相同的预约。

置灰只能挡住当前页面的连续点击。它挡不住这几种：

- 用户刷新页面后再提交。
- 弱网下超时自动重试。
- 两台设备同时操作。
- 服务端已经成功，但响应在回来的路上丢了。用户以为失败，又点了一次。

要有两层防护。客户端先复用同一个进行中的 Promise：

```js
const pending = Object.create(null)

function submitOnce(key, task) {
  if (pending[key]) return pending[key]

  const clear = () => { delete pending[key] }
  const promise = Promise.resolve().then(task).then(
    value => {
      clear()
      return value
    },
    error => {
      clear()
      throw error
    }
  )
  pending[key] = promise
  return promise
}
```

这里用 `then(成功, 失败)` 在两个分支都清锁，是为了兼容一部分没有 `Promise.prototype.finally` 的旧 WebView。

真正可靠的是服务端。用幂等键加唯一约束兜底：

```text
同一个 Idempotency-Key + 相同请求
→ 返回第一次结果

同一个 Idempotency-Key + 不同请求
→ 返回冲突，不再次执行
```

## 金额、时间、状态、分页怎么定

金额不要用浮点数。用最小货币单位的整数，比如「分」：

```json
{ "amountMinor": 12990, "currency": "CNY" }
```

时间带上时区。时间点用带时区的 ISO 字符串：

```json
{ "createdAt": "2030-06-01T09:30:00+08:00" }
```

只有日期时用 `YYYY-MM-DD`，不要随手补零点。状态要能处理「不认识的新状态」：

```js
function statusLabel(status) {
  return STATUS_LABELS[status] || '未知状态'
}
```

未知状态不要直接当成功或处理中。提示用户刷新，并记进监控。这些约定的原理见 [API 契约与前后端联调](/engineering/api-contract)。

列表接口只选一种分页方式。页码分页返回 `items`、`page`、`pageSize`、`total`，适合普通后台列表。游标分页返回 `items`、`nextCursor`、`hasMore`，适合持续新增的消息流。

`nextCursor` 是服务端生成的不透明字符串。客户端不要解析，也不要自己拼。

## 改字段不能一次发布做完

一次发布里同时做了三件事：加新字段、把所有客户端切到新字段、删旧字段。

H5 和 PC 都正常。但小程序的新版本还在审核，旧版本的用户全部报错。改字段时，你要先假设旧版本还会活一阵子。

安全迁移分三步，不要在一次发布里做完：

```text
第一步：服务端同时支持旧字段和新字段
第二步：各客户端逐步切到新字段，并观察旧字段调用量
第三步：旧调用归零后，再删除旧字段
```

小程序审核或 H5 缓存一旦延迟，跨版本的中间状态就必须能正常工作。

每个写接口顺手留一份说明，比只列字段名有用：

```text
用途：取消一条预约
身份：需要登录，且只能操作当前业务范围内的数据
输入：资源标识、取消原因、幂等键
成功：返回最新状态
业务失败：状态不允许、权限不足、版本冲突
是否可重试：查询可重试；写入仅在幂等键不变时重试
兼容期：新旧字段同时支持到约定日期
```

## 出问题的时候，先看这几处

- 某个端判断不对：对比三个端的请求层，看各自怎么判断成功失败，有没有端在匹配文案。
- 登录循环和连续弹窗：在 Network 面板看一次 401 之后，登录恢复接口被调了几次。
- 重复数据：看两条重复记录的请求有没有带同一个幂等键。没带是客户端问题，带了还重复就是服务端约束没生效。
- 只有部分用户出错：按客户端类型和版本筛日志，确认是不是旧版本的兼容问题。

## 想接着看

- [多端系统全景图](/practice/full-stack-system-map)：一次需求会影响哪些端
- [事务、幂等与补偿](/practice/transactional-business-workflow)：服务端怎样兜底重复请求
- [移动 H5 会话与恢复](/practice/mobile-h5-reliability)：微信 H5 里的登录恢复
