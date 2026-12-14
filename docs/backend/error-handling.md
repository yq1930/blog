---
title: 错误处理与请求追踪
description: 报错别把堆栈丢给用户。讲清错误怎么分类、日志怎么记、怎么用请求 ID 从一次失败追到根因。
---

# 错误处理与请求追踪

周五下午，一个下单接口开始报 500。前端只弹「系统繁忙」，用户把截图发进群里。

你打开日志，一屏都是 `Error: something went wrong`。没有用户 ID，没有参数，同一秒还有几百条记录。翻了半小时，不知道是哪一次请求。

还有一种更常见：接口出错时把数据库报错原样返回给了前端。表名、SQL、服务器路径，全都露在外面。

错误处理要解决的就是三件事：错误怎么分类、对外说什么、日志里留什么。

## 错误信息给两种人看

去医院看病，病人拿到的是结论和下一步：需要复查、按时吃药。完整的化验单和医生的判断，都留在病历里。

错误信息也一样，它有两类读者。

调用方要的是稳定的错误码、能看懂的话、能做的下一步，还有一个请求 ID。调用方可能是前端、App 或第三方。

开发者要的是完整的病历：堆栈、请求参数、用户是谁、上下游调了哪些服务。

两边靠**请求 ID** 对上。用户报出这个编号，你就能翻到这次请求的全部记录。

## 先按责任给错误分类

同样是失败，责任方不同，返回的东西也不一样。

| 类型 | 例子 | HTTP 状态码 | 返回给调用方什么 |
| --- | --- | --- | --- |
| 输入问题 | 缺少必填字段、格式错误 | 400 / 422 | 具体哪个字段、怎么改 |
| 身份问题 | 未登录、登录过期 | 401 | 需要重新登录 |
| 权限问题 | 无权执行这个操作 | 403 | 没有权限 |
| 资源状态 | 不存在、已被修改、重复创建 | 404 / 409 | 资源当前的状态，是否需要刷新 |
| 限流 | 请求过于频繁 | 429 | 多久后可以重试 |
| 依赖故障 | 数据库、第三方超时 | 502 / 503 / 504 | 稍后重试 |
| 程序缺陷 | 未处理的异常、代码 bug | 500 | 只给请求 ID，不给细节 |

前五类是**预期内**的错误，是业务正常的一部分。记一条日志就够了。

后两类是**预期外**的错误，需要告警和修复。分清楚这一点，日志和告警才不会被「用户又输错了密码」淹没。

## 错误返回体，全站只长一个样

成功时调用方拿到的数据由具体接口定。失败时，全站应该长得一样。

```json
{
  "code": "ORDER_ALREADY_PAID",
  "message": "订单已支付，请勿重复操作",
  "fields": {},
  "requestId": "req_7f3a9c2e"
}
```

`code` 是给程序判断的稳定标识，用英文常量。别让前端拿 `message` 做判断。文案改一个字，判断逻辑就断了。

`message` 给用户看。`fields` 放表单字段级的错误。`requestId` 用来查日志。

转换错误的地方只留一个：全局错误中间件。业务代码只管抛出有类型的错误。

```js
class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

// 业务代码里
if (order.status === 'paid') {
  throw new AppError(409, 'ORDER_ALREADY_PAID', '订单已支付，请勿重复操作')
}

// 注册在所有路由之后的错误处理中间件
// req.log 和 req.id 由日志中间件（如 pino-http）提供，请求 ID 由入口统一生成
app.use((err, req, res, next) => {
  if (err instanceof AppError) {
    // 预期内的错误：记一条简短日志即可
    req.log.info({ code: err.code }, 'business error')
    return res.status(err.status).json({
      code: err.code,
      message: err.message,
      fields: err.fields ?? {},
      requestId: req.id
    })
  }

  // 预期外的错误：完整记录，对外只给请求 ID
  req.log.error({ err }, 'unhandled error')
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: '服务暂时出现问题，请稍后重试',
    requestId: req.id
  })
})
```

注意中间件里的两条分支。预期内的错误，记一条 info 日志，原样返回 `code`、`message`、`fields`。

预期外的错误，堆栈完整写进日志，对外只留一句固定的提示和一个请求 ID。

## 堆栈和数据库报错，不要返回给用户

很多人开发时为了调试方便，直接把 `err.message` 和 `err.stack` 返回给前端，上线时忘了删。

框架也有类似问题。生产环境误开调试模式，错误页会带上 SQL、目录结构和依赖版本。

攻击者拿到这些，就能描出你的数据库结构，为下一步攻击做准备。

预期外的错误，对外只返回固定提示和请求 ID。详细信息只写日志。上线前检查一遍框架配置，确认调试模式是关的。

## 前端报错，怎么在日志里找到那一次请求

用户截图说「提交失败」。你按时间搜日志，同一秒上百条，分不清哪条是他的。

办法是让同一个请求 ID 走完整个调用链：

```text
前端 ──X-Request-Id: req_7f3a──► 网关 ──► 订单服务 ──► 库存服务
                                   │          │            │
                     所有日志都带上 requestId=req_7f3a，响应头和错误体也返回它
```

具体四步：

1. 入口处：请求头里带了 ID 就沿用，没带就生成一个。
2. 每条日志都带上它。
3. 调下游时，通过请求头把它传下去。
4. 响应头和错误体里返回它。前端把「错误编号」显示出来，用户反馈时会带上。

Node.js 里可以用 `AsyncLocalStorage` 存当前请求的上下文。这样在很深的函数里也能拿到请求 ID，不用一层层传参：

```js
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

export const requestContext = new AsyncLocalStorage()

app.use((req, res, next) => {
  const requestId = req.get('X-Request-Id') ?? randomUUID()
  res.set('X-Request-Id', requestId)
  requestContext.run({ requestId }, next) // 之后这次请求里的任何代码都能读取
})

export function currentRequestId() {
  return requestContext.getStore()?.requestId
}
```

## 日志只有一句 error，等于没记

日志里大量 `Error: something went wrong`。没有用户、没有参数、没有堆栈，根本无从查起。

用结构化日志（JSON 格式），每条带上足够的上下文：

```js
logger.error({
  requestId,
  userId: actor.id,
  orderId,
  action: 'order.pay',
  err // 包含 message 和 stack
}, '支付失败')
```

密码、token、身份证号、银行卡号，要么不记，要么脱敏后再记。

## 下游抖一下，重试就把它压垮了

支付服务抖动了几秒。所有调用方立刻开始重试，每个请求重试 3 次，请求量瞬间变成 4 倍。

它本来很快能恢复，结果被这波重试彻底压垮，故障拖了半小时。这叫**重试风暴**。

三个约束能挡住大部分事故：

- 限制重试次数，间隔逐次拉长（指数退避），再加随机抖动。别让所有调用方同一秒一起重试。
- 只重试幂等的操作，或者带上幂等键。否则可能重复扣款。
- 下游持续失败时先别调了，快速失败（熔断），给它恢复的时间。

```js
async function withRetry(fn, { retries = 3, baseDelay = 200 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= retries || !isRetryable(err)) throw err
      const delay = baseDelay * 2 ** attempt * (0.5 + Math.random()) // 指数退避 + 随机抖动
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}
```

`isRetryable` 只对超时、网络错误、503 这类暂时性失败返回 true。400、401、409 重试也不会成功，直接失败。

## 后台任务失败了，没人知道

每晚的对账任务连续失败一周，直到财务发现数据对不上才有人注意。

错误只写进了日志，没有告警，也没人记录任务状态。

后台任务至少要记三件事。每次执行是成功、失败还是重试中；超过重试次数的进「死信」列表，等人来处理；关键任务失败直接发告警。

## 出问题的时候，先看这几处

- 先要请求 ID：从用户截图、前端上报或响应头里拿，搜它，按时间看完整过程。
- 再看错误分布：按 `code` 统计数量和趋势。某个错误码突然涨，多半和刚上线的发布有关。
- 分开看预期内和预期外：参数错误猛增，可能是前端改出了 bug；500 增加，说明服务端或依赖有问题。
- 最后看下游：调用耗时和失败率是多少，自己的重试有没有放大问题。

## 想接着看

- [错误处理与异常](/web/JavaScript/error-handling)：前端如何展示和上报错误
- [日志、指标与可观测性](/engineering/observability)：日志之外的排查手段
- [并发与限流](/backend/concurrency)：熔断与限流
