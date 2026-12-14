---
title: 原生微信小程序怎么拆：App、Page、请求、登录与分包
description: 小程序变大后，请求、登录、刷新、授权会一起出问题。这篇讲清 App、Page 和请求、登录各自该管什么。
---

# 原生微信小程序怎么拆：App、Page、请求、登录与分包

小程序刚起步时很好写。`app.js` 里放几个公共变量，页面里直接 `wx.request`，要登录就调一次 `wx.login`。

业务一多，问题会一起冒出来。某天会话过期，页面同时发了五个请求，登录框弹了三次。用户取消一次，后面几个请求还挂着。

TabBar 切回来还是旧数据。授权点了“拒绝”，loading 一直转，按钮也一直是灰的。

这些不是小程序特有的毛病，是没人规定过“谁该干什么”。下面按 App、Page、Component、request、session 分一遍。

::: info 关于示例
下面的代码来自几套本地小程序的整理，已做简化脱敏。页面、路由、接口、域名、凭据、用户数据和品牌名都换过了。
:::

## 每个角色只干一件事

先确认你手上是哪种项目。有 `app.js`、`app.json`、`pages/`，用 `App()`、`Page()`、`Component()` 的，是原生小程序。有 `src/pages.json`、Vue 3、`@dcloudio/uni-app` 的，是 uni-app。

两者只共享接口约定，生命周期和构建写法不通用，别混着套。

原生小程序里，几个角色分工像一家餐厅：

- `App` 是店长，只管开店准备：设备信息、版本更新、装配公共模块。
- `Page` 是一个包间，管路由参数、页面状态和自己的生命周期。
- `Component` 是服务员，管属性和内部交互，有事向包间报告，不直接改别人的数据。
- `request` 是传菜通道，管超时、响应归一和网络错误。
- `session` 是前台会员登记，只管会话和登录，而且只登记一次。

```text
App 启动并装配 runtime
          │
          ▼
Page / Component ──> service（业务动作）
                          │
                          ▼
                    request（网络）
                          │ 发现会话失效
                          ▼
                    session（只登录一次）
                          │
                          └──> request 最多重试一次
```

每个角色只做自己的事。服务员不会跑去改包间的菜单，传菜通道也不会决定客人坐哪。

`App` 只负责启动。它在 `onLaunch` 里取设备信息、算导航栏和安全区高度、装配 `runtime`；`onShow` 里恢复上一次的场景。这些是启动准备，和具体页面无关。

`runtime` 是自己拆出来的公共模块目录，放启动、网络、登录这类跨页面的东西，别和页面状态混在一起。

设备信息、导航栏高度这类值可以放 `globalData`。但 Promise、回调队列、定时器和请求状态，全部丢进 `runtime`，不要塞 `globalData`。

**一个常见翻车点：在文件顶层调 `getApp()`。** 模块加载时 App 可能还没初始化完，拿到的是空对象，报 `Cannot read property 'globalData' of undefined`。改成在函数里或生命周期里再取。

## 所有请求走同一条通道

你在每个页面里各写一套 `wx.request`、各弹各的错误框，是第二个失控点。统一入口要收三件事：状态码判断、错误归一、登录失效后的重试。

先记住：`wx.request` 的 `success` 只表示“收到了响应”，401、500 也会进 `success`。真正的成功要同时看状态码和业务结果：

```js
// runtime/request.js
// 代码已简化脱敏
function handleResponse(result, options, retryCount, session, snapshot, send) {
  const body = result.data || {};
  const detail = body.error || {};
  const httpOk = result.statusCode >= 200 && result.statusCode < 300;
  if (httpOk && body.ok) return body.data;

  const method = (options.method || "GET").toUpperCase();
  const canReplay = method === "GET" || method === "HEAD" || options.idempotencyKey;
  const expired = result.statusCode === 401 || detail.code === "SESSION_EXPIRED";
  if (expired && retryCount === 0) {
    return session.ensure(snapshot).then(() => {
      if (canReplay) return send(options, 1);
      const error = new Error("登录已恢复，请重新提交");
      error.code = "RETRY_REQUIRED";
      error.kind = "session";
      error.retryable = false;
      throw error;
    });
  }

  const error = new Error(detail.message || "请求失败");
  error.code = expired
    ? "SESSION_EXPIRED"
    : detail.code || (httpOk ? "BUSINESS_ERROR" : "HTTP_" + result.statusCode);
  error.status = result.statusCode;
  error.retryable = Boolean(detail.retryable);
  error.kind = expired ? "session" : (httpOk ? "business" : "http");
  throw error;
}
```

底层只负责调 `wx.request`，把 Promise 包好，header 里带上会话和幂等键，超时 15 秒。收到响应后交给上面那个函数：

```js
// 同一文件
function createRequest({ wx, session }) {
  function send(options, retryCount) {
    const snapshot = session.snapshot();
    const idempotencyHeader = options.idempotencyKey
      ? { "Idempotency-Key": options.idempotencyKey }
      : {};
    return new Promise((resolve, reject) => wx.request({
      url: options.url,
      method: options.method || "GET",
      data: options.data || {},
      timeout: 15000,
      header: Object.assign({}, options.header || {}, session.header(), idempotencyHeader),
      success: resolve,
      fail: reject
    })).then(
      result => handleResponse(result, options, retryCount, session, snapshot, send),
      error => {
        error.kind = "network";
        error.code = error.code || "NETWORK_ERROR";
        throw error;
      }
    );
  }
  return options => send(options, 0);
}
module.exports = { createRequest };
```

两条规则不能破。一是最多重试一次，否则登录一直失败会无限递归。二是只有查询请求，或者带了幂等键的写请求，才自动重发。普通写请求在登录恢复后提示用户“请重新提交”，别自动重试造出两份数据。

登录也是这条通道的一部分。会话一过期，页面上的五个请求可能同时发现。每个都去调 `wx.login`，用户就被反复要求授权。后端还会收到多个换取会话的请求，最后存下来的是哪一个说不清。

先给 `wx.login` 包一层。拿到 code 失败就 reject，成功再去后端换 sessionId：

```js
// runtime/session.js
// 代码已简化脱敏
function requestLogin(wx, exchangeCode) {
  return new Promise((resolve, reject) => wx.login({
    success: result => {
      if (!result.code) return reject(new Error("NO_LOGIN_CODE"));
      Promise.resolve().then(() => exchangeCode(result.code)).then(resolve, reject);
    },
    fail: reject
  }));
}
```

再缓存正在进行的登录任务，让等待者复用同一个 Promise。成功和失败都要把缓存清掉：

```js
// 同一文件
function createSession({ wx, exchangeCode }) {
  let sessionId = wx.getStorageSync("session_id") || "";
  let loginFlight = null;
  let revision = 0;
  function login() {
    if (loginFlight) return loginFlight;
    const request = requestLogin(wx, exchangeCode);
    const save = request.then(result => {
      wx.setStorageSync("session_id", result.sessionId);
      sessionId = result.sessionId;
      revision += 1;
      return result;
    });
    loginFlight = save.then(
      result => {
        loginFlight = null;
        return result;
      },
      error => {
        loginFlight = null;
        throw error;
      }
    );
    return loginFlight;
  }
  return {
    ensure: snapshot => snapshot.revision === revision ? login() : Promise.resolve(),
    snapshot: () => ({ revision }),
    header: () => (sessionId ? { "X-Session-Id": sessionId } : {})
  };
}
module.exports = { createSession };
```

`revision` 的作用：请求发出后，会话可能已经被别的请求刷新过。版本号变了，就不用再登录，直接拿新会话重试。

真实项目里还有“未注册”“要补资料”“用户取消”三种结果。它们不能都当成登录成功，要分别返回明确状态，并保证所有等待者最终都能结束等待。

## 页面回来要刷新，关掉要收尾

TabBar 页面切走通常不销毁。从登录页 `navigateBack` 回来，也不会再触发 `onLoad`。只在 `onLoad` 里加载数据，这两种情况都不会刷新。

下面的写法每次 `onShow` 都刷新，并用同一个 Promise 合并同时到达的刷新：

```js
// pages/records/list.js
// 代码已简化脱敏
const recordService = require("../../services/record");
Page({
  data: { state: "loading", rows: [] },
  onLoad(options) {
    this.categoryId = String(options.categoryId || "");
    this.refreshFlight = null;
    this.destroyed = false;
  },
  onShow() { this.refresh().catch(() => {}); },

  refresh() {
    if (this.refreshFlight) return this.refreshFlight;
    const task = Promise.resolve().then(
      () => recordService.list(this.categoryId)
    ).then(
      rows => {
        if (!this.destroyed) this.setData({ state: "ready", rows });
        return rows;
      },
      error => {
        if (!this.destroyed) this.setData({ state: "error" });
        throw error;
      }
    );
    const ownFlight = task.then(
      rows => { if (this.refreshFlight === ownFlight) this.refreshFlight = null; return rows; },
      error => { if (this.refreshFlight === ownFlight) this.refreshFlight = null; throw error; }
    );
    this.refreshFlight = ownFlight;
    return ownFlight;
  },
  onUnload() {
    this.destroyed = true;
  }
});
```

列表页请求很重的话，你可以改成只在收到“数据已变更”标记时刷新。

**页面关掉以后，回调不要再 `setData`。** 控制台会报警告，偶尔还会让数据错乱。上面的代码用 `destroyed` 标记丢弃迟到的结果，也可以用请求编号或可取消的任务。

生命周期的分工记一句话：`onLoad` 固定参数，`onShow` 核对会话和外部结果，`onHide` 暂停轮询，`onUnload` 清资源。

组件这边只做一件事：属性输入，事件输出。组件只发 `change`，由页面决定是请求、跳转还是保存。这样它才能被多个页面复用，也能单独测试。

## 授权：四种结果，一种都不能漏

页面请求定位，用户点了“拒绝”，页面一直转圈，按钮一直是禁用。原因很简单：代码只处理了“同意”，拒绝、系统定位关闭、接口调用失败都没有让等待结束。

用户资料、手机号这类敏感能力，要由按钮点击触发。别一启动就弹一个没有上下文的授权弹窗。

定位还要告诉用户“为什么此刻需要它”。拒绝之后，给“继续使用”或者“去设置页开启”的路径。

判断逻辑大概四步。先查 `getSetting`。没询问过或者已同意，调 `getLocation`。已经拒绝，解释用途，由用户决定要不要 `openSetting`。系统定位关着，就提示去系统设置，同时返回“没有位置”。

不管同意、拒绝、系统定位关闭还是 API 失败，调用者都要拿到一个结果。关掉 loading、释放提交锁、允许再次尝试，不能让等待队列挂在那里。

## 分包：给首屏减重

主包只留首页、登录、TabBar、公共组件和 runtime。低频又相对独立的业务放进分包：

```json
{
  "pages": ["pages/home/index", "pages/account/index"],
  "subPackages": [
    {
      "root": "packages/reports",
      "pages": ["pages/list/index", "pages/detail/index"]
    }
  ]
}
```

分包不是把目录搬过去就完事，还要守几条：

- 主包不能引用只存在于分包里的组件和代码。
- 分包可以依赖主包，是单向的。别为了分包把公共工具复制一份。
- TabBar 页面必须留在主包。
- 每个分包入口单独测冷启动，直接从分享链接打开分包页。
- 大图片优先放 CDN，别靠分包掩盖资源体积。

如果你现在就动手，建议按这个顺序。先拆 `request` 和 `session`，原来的调用结果保持不变，选一个低风险列表页接入，验证成功、失败、过期重试。再整理生命周期和组件通信，把直接改页面、直接跳业务路由的代码改成 `triggerEvent`。最后做分包，一次迁一个低频业务，构建后检查依赖方向，真机测首次进入。

发布前还有三件事。配置里别留真实密钥、凭据或调试地址。错误日志别上传手机号、会话值和授权原始数据。关键路径至少在一台 iOS 和一台 Android 真机上走完。

说到底，App 管启动，Page 管页面，Component 管交互，request 管网络，session 管登录，分包管首屏成本。拆成稳定的小模块，比另造一个大框架更实用。

## 出问题先看这几处

- 登录相关：在 `wx.login` 和换取会话的接口处打日志，数一次页面打开调了几次。
- 数据不刷新：在 `onLoad`、`onShow` 里打日志，确认返回页面时到底触发了哪个生命周期。
- 卡在 loading：列出所有结束路径（成功、失败、拒绝、取消、超时），确认每一条都能关掉 loading。
- 分包问题：用开发者工具的代码依赖分析，看主包有没有引用分包文件。再用分包页面的路径做一次冷启动。

## 想接着看

- [移动 H5 会话与恢复](/practice/mobile-h5-reliability)：同样的 single-flight 思路。
- [动态导航与规则缓存](/practice/runtime-navigation-rules)：小程序的动态跳转改造。
- [跨端 API 契约](/practice/cross-client-api-contract)：小程序和其他端共用的接口约定。
