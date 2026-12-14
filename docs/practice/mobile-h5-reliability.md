---
title: 移动 H5 不再“偶尔失灵”：会话、页面恢复与提交锁
description: 微信里偶尔连跳两次登录、返回后还是旧数据、点一次生成两条记录。症结是几个异步操作同时跑，没人规定谁负责。
---

# 移动 H5 不再“偶尔失灵”：会话、页面恢复与提交锁

早上九点，运营在微信里点开一张报名页，转了两秒，直接跳到登录页；登录完回来，页面还是空的。技术同学翻日志，同一秒里五个接口都返回了 401。

这不是玄学。五个请求同时发现会话过期，然后各自决定跳一次登录。同类问题还有几个。列表页去授权，回来还是旧数据。用户只点了一次提交，后台多了两条记录。请求失败以后，按钮一直停在“提交中”。

它们都不是随机故障。根因是多个异步操作同时在跑，却没人规定谁负责、什么时候结束、能执行几次。

下面三个小改造把这类问题按住：会话 single-flight、页面恢复、提交锁。single-flight 的意思是同一时间只允许一个任务在跑，后面的人复用它的结果。代码来自两个长期运行的 Vue 2 移动 H5 项目，已简化脱敏：页面、路由、接口、域名、凭据和用户数据都换掉了。

## 门锁坏了，派一个人去找物业

宿舍门锁坏了，五个人同时发现，各自去找物业、各自换锁，场面会很乱。合理的做法是让第一个人去，其他人等他回来，共用同一把新钥匙。

这就是 single-flight。同一时间只跑一个任务，后来的调用直接复用第一个任务的结果，也就是同一个 Promise。

还有个细节：锁换完，旧钥匙就作废了。要是有人举着旧钥匙回来说“锁坏了”，不用再跑一趟物业。代码里用一个版本号 revision 表示现在是第几把锁。

```text
进入或恢复页面
      │
      ▼
ensureSession()
      │ 已有恢复任务？── 是 ──> 复用同一个 Promise
      │ 否
      ▼
核对服务端会话 ── 失效 ──> expireOnce() ──> 只跳一次登录
      │ 有效
      ▼
refreshPage() ──> 用户提交 ──> withSubmitLock() ──> 成功或失败都解锁
```

案例工程用 Vue 2 和 Vue Router，跑在普通浏览器、微信 WebView 或企业容器里。代码里已经有些正确的方向。路由 meta 标记页面缓不缓存，缓存页用 activated、deactivated 启停定时器。请求封装统一带会话标识，公共的 $withSubmitLock 复用进行中的任务。

遗留问题也很典型。登录跳转散落在多个请求回调里。URL、Cookie 和路由参数都可能提供会话值。有的写操作只锁了按钮，没锁住真正的异步任务；成功回调解锁了，网络失败那条分支忘了解锁。

所以治理别从重写页面开始，先把三条公共规则统一。

## 会话恢复只跑一次

登录过期后打开首页，页面同时发五个请求。五个都收到会话失效，各自跳登录。用户看到页面闪好几次，有时在登录页之间循环。

别让每个页面自己判断 Cookie、自己请求当前用户、自己跳登录。把这些收进一个会话协调器：

```js
// src/session/coordinator.js
// 代码已简化脱敏
let currentUser = null;
let restoreFlight = null;
let expireFlight = null;
let revision = 0;

export const sessionSnapshot = () => ({ revision });

export function ensureSession(api) {
  if (currentUser) return Promise.resolve(currentUser);
  if (!restoreFlight) {
    const startedRevision = revision;
    const task = Promise.resolve().then(() => api.getCurrentUser()).then(user => {
      if (startedRevision !== revision) throw new Error("SESSION_CHANGED");
      currentUser = user;
      return user;
    });
    const ownFlight = task.then(
      result => {
        if (restoreFlight === ownFlight) restoreFlight = null;
        return result;
      },
      error => {
        if (restoreFlight === ownFlight) restoreFlight = null;
        throw error;
      }
    );
    restoreFlight = ownFlight;
  }
  return restoreFlight;
}
```

失效处理单独放，只清一次会话，并挡住迟到的旧响应：

```js
// 同一文件

export function expireOnce(snapshot, auth) {
  if (snapshot.revision !== revision) return expireFlight || Promise.resolve();
  if (expireFlight) return expireFlight;
  revision += 1;
  currentUser = null;
  restoreFlight = null;
  const task = Promise.resolve().then(() => auth.goToLogin());
  expireFlight = task.then(
    result => { expireFlight = null; return result; },
    error => { expireFlight = null; throw error; }
  );
  return expireFlight;
}
```

为什么还要 revision？假设一个旧请求晚回来，也报告会话失效。第一个响应已经清完会话、跳完登录；后来这个发现版本号不对，就不会再跳一次。

如果登录方式是整页 OAuth 授权，goToLogin() 要保存同源的回跳路径，再用 location.replace()。别拿任意外部 URL 当回跳目标，否则会被用来做钓鱼跳转。

请求拦截器别在每个响应里弹框、跳转，只构造 kind: "session" 的错误交给 expireOnce()。还有个容易漏的细节：失败时也要清空 flight，否则失败的 Promise 被一直缓存，之后的重试只会拿到同一个失败。

### 授权回来，还提示未登录

2026-10-23 复核近期提交的改动时发现，一个扫码入口把公众号 H5 和另一种宿主入口的会话来源混用了。

用户扫码进入页面，完成公众号授权回来，Cookie 里已经有可用的会话。代码却又从 URL 回填了一个会话值，走进了不适用的身份转换路径。于是页面仍然提示未登录。

修法是明确这个入口用 Cookie 的规则。空值和字符串形式的无效值要统一清理，比如 "null"、"undefined"，再写入本地会话存储。

经验是按入口的来源选择身份协议，而不是看到任意一个 sid 就覆盖当前凭据。这些处理只管格式和来源，凭据是否真实有效仍由服务端判断。业务路由的来源规则也要和统一请求层一起维护，免得一个页面修好了，隔壁还按旧规则跑。

## 回到页面时，重新核对事实

列表页点“去授权”，授权完成回来，列表还是授权前的样子。或者切到后台半小时再回来，数据早过期了。

原因在生命周期。created 只在组件创建时跑一次。被 keep-alive 缓存的页面再次显示时，通常只触发 activated。从微信授权页、系统选择器或浏览器后台回来，还可能只触发 pageshow 或 visibilitychange。只在 created 里加载数据，这几种情况都不会刷新。

让这些入口都调同一个、可以合并的 resume()：

```js
// 页面内工具，代码已简化脱敏
function resumePage(page) {
  if (page.refreshFlight) return page.refreshFlight;
  const task = Promise.resolve().then(() => page.loadRows());
  page.refreshFlight = task.then(
    rows => {
      page.rows = rows;
      page.error = "";
      page.refreshFlight = null;
    },
    error => {
      page.error = error.message;
      page.refreshFlight = null;
    }
  );
  return page.refreshFlight;
}
```

生命周期只负责绑定和解绑事件，真正的刷新都交给同一个函数：

```js
export default {
  data: () => ({ rows: [], error: "" }),
  created() { this.refreshFlight = null; },
  mounted() {
    this.bindResumeEvents();
    this.resume();
  },
  activated() {
    this.bindResumeEvents();
    this.resume();
  },
  deactivated() { this.unbindResumeEvents(); },
  beforeDestroy() { this.unbindResumeEvents(); },
  methods: {
    bindResumeEvents() {
      window.addEventListener("pageshow", this.resume);
      document.addEventListener("visibilitychange", this.onVisibilityChange);
    },
    unbindResumeEvents() {
      window.removeEventListener("pageshow", this.resume);
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    },
    onVisibilityChange() {
      if (document.visibilityState === "visible") this.resume();
    },
    resume() { return resumePage(this); }
  }
};
```

三个入口不会请求三次，refreshFlight 把它们合并成了一次。首次进入缓存页时，mounted 和 activated 可能连着触发，也一样被合并。

恢复时也不一定全量刷新。可以只查这几件事：会话版本变没变，路由关键参数变没变。再看数据有没有过期、权限有没有拿到、跨天后日期列表要不要重建。

### 页面藏起来了，定时器还在跑

离开一个带轮询的页面，Network 面板里它的请求还在不停发。被缓存的组件不销毁，定时器自然也不停。

在 deactivated 里暂停，在 activated 里恢复，beforeDestroy 里做最终清理。上面的事件监听也按这个方式处理。

### 支付和授权的回调，只是宿主说完了

支付页回调显示成功，页面直接弹“支付成功”。实际上订单状态还没更新，用户刷新后看到“待支付”。

回调只说明宿主的流程结束了，不代表服务端的业务已经完成。页面恢复后，去查服务端的最终状态，再决定显示什么。

## 提交锁要锁住任务，不只是锁住点击

按钮加了 1.5 秒防重复点击，弱网下还是产生了重复记录。固定时长的防抖只能挡一小段时间。请求可能 5 秒才完成，键盘回车能绕过点击，代码里的调用更不受影响。

正确做法是按组件实例和业务键，存住正在执行的 Promise：

```js
// src/plugins/submit-lock.js
// 代码已简化脱敏
const STORE = "__pendingSubmits__";

export default {
  install(Vue) {
    Vue.prototype.$withSubmitLock = function(key, task) {
      if (!this[STORE]) this[STORE] = Object.create(null);
      if (this[STORE][key]) return this[STORE][key];

      const running = Promise.resolve().then(task);
      this[STORE][key] = running.then(
        result => {
          delete this[STORE][key];
          return result;
        },
        error => {
          delete this[STORE][key];
          throw error;
        }
      );
      return this[STORE][key];
    };
  }
};
```

用法是把保存逻辑整个交给这个方法。按钮的 disabled 只负责视觉反馈，真正挡住第二次执行的是这把锁。锁的 key 要表达业务动作，比如 save-record、confirm-payment；同一页面的“保存草稿”和“正式提交”用不同的 key。

别用一个全局的 ajaxing = true 表示所有请求。它分不清“加载列表”和“提交表单”，一个慢请求会锁住整个页面。

前端锁不是幂等保证。创建订单、付款这类关键写操作，后端仍要收幂等键，保证同一个键只产生一次结果。具体做法见 [事务、幂等与补偿](/practice/transactional-business-workflow)。

### 失败以后，页面什么反应都没有

在发起支付的页面点按钮，偶尔什么都没发生：没跳转，也没提示。

排查发现，页面只处理了“业务成功且返回了下一步链接”这一种情况，其他响应都没有可见的结果。

近期修复把响应分成三条路径：业务失败、成功但缺必要字段、会话失效。会话失效继续由请求层统一处理；业务失败和不完整响应由页面负责展示。这样补上了“没有提示”的分支，也避免一次失效同时跳转又弹框。

这里处理的是“进入下一步骤”，不代表支付已经完成，也不能证明第三方交易的最终状态。拿不到下一步链接时，别伪装成操作完成。

每个响应都要有展示的负责人。网络错误、业务错误、同步抛错、用户取消、组件销毁，都要走到一个结束状态。

滚动失效、图片迟到和定位阻塞是另一组时序问题，见 [H5 的数据、图片与布局就绪](/practice/h5-layout-readiness)。

## 落地时按这个顺序改

1. 画出会话来源。Cookie、URL 回调参数、内存里的用户对象，各自什么优先级，定死。URL 里的短期参数用完立刻清掉，别被复制传播。
2. 建会话协调器。先只接“读取当前用户”和“处理失效”两条路。
3. 请求层只上报会话失效，交给 expireOnce()。
4. 给缓存页补恢复规则，逐页回答几个问题。首次进入谁加载？activated 要不要刷新？从外部能力回来查什么？deactivated 停哪些定时器？多个恢复事件怎么合并？
5. 关键写操作接提交锁。优先处理创建、支付、核销、审批、上传这些不能重复的动作。
6. 补全失败分支。每条路径都要有结束状态，有用户能看到的反馈。

## 真机上怎么查

1. 这些事你自己就能做。用 [移动端适配](/web/frontend/mobile) 里的方法连 iOS / 安卓调试，或者在测试环境临时注入 vConsole。
2. Network 面板看同一时间发了几个会话相关请求，返回顺序如何。
3. 在 mounted、activated、pageshow、visibilitychange 里打日志，确认返回页面时到底触发了哪几个。
4. 弱网下连续点击提交，数一数发出了几个写请求。

## 最后

记住三句话：会话恢复只归协调器管，页面恢复只走一个 resume()，写操作的锁跟着 Promise 走。你可以先挑一个最常出问题的页面动手。

这套改造成本不在写代码，而在收拢历史遗留。散落各处的登录跳转要收回来，URL 和 Cookie 混用的会话来源要统一。只锁了按钮的写操作，得换成锁任务。改造期间新旧规则会并存，只能一批页面一批页面地换。

前端锁也换不来幂等。真要保证同一个操作只生效一次，还得靠服务端的幂等键。

## 想接着看

- [H5 数据与布局就绪](/practice/h5-layout-readiness)：另一组 H5 时序问题
- [异步流程与 Promise](/web/JavaScript/async)：single-flight 和竞态的原理
- [Axios 请求层](/web/vue/axios)：并发 401 只刷新一次 token
