---
title: Vue 2 多端项目怎么管：请求、路由与 UI 库的实用拆分
description: 一个 PC 后台加两个 H5，三代请求写法并存、路由几千行。这篇讲请求怎么分三层、路由怎么按业务拆、UI 库怎么划边界。
---

# Vue 2 多端项目怎么管：请求、路由与 UI 库的实用拆分

三套工程都在线上跑：一个 PC 后台、一个普通 H5、一个微信里的 H5。都是 Vue 2，都攒了几年业务代码。

最现实的问题不是要不要升级 Vue 3。是新接口写在哪一层。几千行的路由文件，新页面怎么继续加。Element UI、Vant、cube-ui 都在，你手上的页面到底该用哪个。旧页面不能停更，新写法又怎么慢慢落地。

下面的代码都简化脱敏过。页面、路由、接口、域名、凭据、用户数据和内部常量都换掉了，不对应任何真实项目。

## 老房子换水管，不是每根都得砸墙

一栋住了三代人的老房子，每次装修叠一层水管：最早的铁管、中间的铝塑管、最近的 PPR 管。全换掉得砸墙，风险太大。

稳妥的做法是，新装的水龙头一律接新总管。旧管先留着，在入户处装个转接头接到同一根总管。以后哪次局部装修，顺手换掉一段。

三套前端就是这样的老房子：

- PC 后台：Vue 2 + Element UI，表格、弹窗、批量操作多。
- 移动 H5 A：cube-ui + Vant，跑在微信或企业容器里。
- 移动 H5 B：Vant + cube-ui，面向普通用户。

长期项目都会经历几次技术选择。早期页面直接用 XMLHttpRequest，再挂到 Vue.prototype 上。中期引入 Axios，在拦截器里处理会话和错误。后期才有按业务拆开的 src/api/** 模块。路由有的按模块拆了，有的还挤在一个大文件里。UI 库因为历史页面和 PC、移动端混用，一层层叠上来。

关键不是批评旧写法。是给新代码定一个唯一的方向：

```text
Vue 页面
   │ 调用 listRecords(params)
   ▼
业务 API 模块（只写业务动作与路径）
   │ 调用 request(config)
   ▼
统一请求客户端（会话、编码、超时、错误）
   │
   ▼
后端接口

旧页面 ──> 兼容适配器 ──> 同一个统一请求客户端
```

两个原则。新页面不直接调 Axios，也不自己拼会话参数。旧页面先保留调用方式，底层逐步接到同一个客户端。

## 请求代码分三层，各管一件事

三层不用一次建好，先把职责分开。

### 总水管：统一客户端

这层只管基础地址、超时、会话、数据编码、响应判断和错误分类。它不该知道「保存记录」「提交审批」这种业务名词。

```js
// src/utils/request.js
// 代码已简化脱敏
import axios from "axios";

const client = axios.create({
  baseURL: process.env.API_BASE_URL,
  timeout: 15000
});

function readSessionId() {
  try {
    return sessionStorage.getItem("session_id") || "";
  } catch (error) {
    return "";
  }
}

function encodeScalarForm(data) {
  return Object.keys(data || {}).map(key => {
    const value = data[key];
    if (value !== null && typeof value === "object") {
      throw new TypeError("表单编码只接受标量，结构化数据请使用 JSON");
    }
    return encodeURIComponent(key) + "=" + encodeURIComponent(value == null ? "" : value);
  }).join("&");
}

client.interceptors.request.use(config => {
  const sessionId = readSessionId();
  if (sessionId) config.headers["X-Session-Id"] = sessionId;

  if (config.payloadType === "form") {
    config.headers["Content-Type"] = "application/x-www-form-urlencoded";
    config.data = encodeScalarForm(config.data);
  }
  return config;
});
```

readSessionId 为什么包 try/catch？因为有些 WebView 或隐私模式下，读 sessionStorage 本身就会抛异常。

响应拦截器只做两件事。成功时拆出统一数据，失败时整理成同一种错误。错误对象带几个标记：kind 区分 session、business、http、network，code 是业务码或 HTTP 码，retryable 表示能不能重试。页面只看这几个标记，不用管底层是 401 还是 500。

### 转接头：旧页面适配器

老代码里到处是这种调用：`this.$legacyApi(path, method, data, success, fail)`。

一次改完几百个页面，风险太高。稳妥做法是保留调用签名，适配器内部转调统一客户端。get、head、delete 把数据放 params，其他方法放 data。旧代码里那个 legacyJsonPost 伪方法，映射成 post 加 JSON 编码。成功时调 onSuccess，失败时调 onFail，然后让 Promise 正常结束。旧页面忽略返回值，也不会冒出未处理的拒绝。

```js
// src/plugins/legacy-api.js
// 代码已简化脱敏
import request from "@/utils/request";

export default {
  install(Vue) {
    Vue.prototype.$legacyApi = function(
      url,
      method,
      data,
      onSuccess = () => {},
      onFail = () => {}
    ) {
      const requestedMethod = method || "get";
      const normalizedMethod = requestedMethod === "legacyJsonPost" ? "post" : requestedMethod.toLowerCase();
      const options = {
        url,
        method: normalizedMethod,
        payloadType: requestedMethod === "legacyJsonPost" ? "json" : "form"
      };
      if (["get", "head", "delete"].indexOf(normalizedMethod) >= 0) {
        options.params = data;
      } else {
        options.data = data;
      }
      return request(options).then(
        value => {
          onSuccess(value);
          return value;
        },
        error => {
          onFail(error);
          return undefined;
        }
      );
    };
  }
};
```

### 业务模块：只写业务动作

统一客户端管「怎么发请求」。业务模块管「这个页面需要哪些接口、参数长什么样、结果里的字段怎么叫」。

```js
// src/api/record.js
// 代码已简化脱敏
import request from "@/utils/request";

export function listRecords(params) {
  return request({
    url: "/records",
    method: "get",
    params
  });
}

export function saveRecord(input) {
  return request({
    url: "/records/save",
    method: "post",
    data: input,
    payloadType: "json"
  });
}
```

页面只管 loading、数据行和业务错误。它不关心会话、编码、重试，也不拿后端原始响应拼 UI。

### 请求层常见的三个坑

**拦截器别既跳登录又弹提示。** 会话过期时，一个页面同时发 10 个请求，每个都返 401。拦截器既跳登录又弹 10 个提示，用户看到一屏「登录已过期」，还可能被连续重定向几次。

正确做法是分层配合。请求层只做分类，把 401 和业务码 SESSION_EXPIRED 都归成 kind: 'session'。会话协调器只处理一次，跳登录或刷新会话。业务提示由页面按自己的语境决定，有些 401 其实可以静默重试。

**别把所有 POST 都转成表单。** 早期后端拿 form-urlencoded，于是拦截器把 POST 统一转表单。后来新接口要传嵌套对象，后端根本收不到。有人开始发明 legacyJsonPost、legacyJsonPut 这种伪方法，调用表越来越长。

修法是显式声明编码。接口配置里加 payloadType: 'json' 或 'form'，表单编码只接受标量，对象直接抛错。别让「猜后端要什么」变成团队默契。

**兼容层别变成新的标准。** 兼容适配器上线两年后，新页面还在写 $legacyApi。原因很简单，复制旧代码更快。

规则要写进评审：兼容层只允许旧文件用，新文件必须走 src/api。每季度数一次 $legacyApi 的调用数，看着它下降，直到归零。

## 路由按业务域拆，第一次只搬文件

先把路由器当目录用。src/router/index.js 只负责合并，common.js 放登录、404、首页这些稳定页面，modules/ 下每个业务域一个文件。业务模块自己维护自己的页面：

```js
// src/router/modules/records.js
// 代码已简化脱敏
export default [
  {
    path: "/records",
    name: "record-list",
    component: () => import("@/pages/records/list.vue"),
    meta: { auth: true, title: "记录", cache: true }
  },
  {
    path: "/records/:id",
    name: "record-detail",
    component: () => import("@/pages/records/detail.vue"),
    meta: { auth: true, title: "记录详情", cache: false }
  }
];
```

入口只负责合并：routes: [...common, ...account, ...records, ...reports]。滚动行为、路由守卫也统一放入口。

meta 字段要少而固定。title 是页面标题，auth 表示要不要登录，permission 放稳定的权限码，cache 表示进不进 keep-alive，depth 是 H5 前进后退动画的层级。别拿 permission 存角色中文名，也别拿 cache 代替刷新规则，更别用 depth 判断能不能访问。

如果 PC 的路由由服务端菜单决定，服务端只返回稳定的 routeKey。前端用白名单注册表把 routeKey 映射到组件。绝不能拿服务端返回的字符串直接拼 import 路径。

### 拆路由时顺手改了 name

路由拆完上线，部分页面缓存失效、面包屑显示错、有的跳转直接报错。原因是 keep-alive、面包屑、权限和 router.push({ name }) 都可能依赖路由名。

第一次拆分只搬文件。路径、名称、meta、懒加载方式、菜单和权限关系全不动。改业务行为是另一件事，别混在一起做。

## UI 库先划边界，再谈复用

几个库共存，不等于每个页面都能随便混。先定一张规则表：

| 场景 | 主库 | 允许的补充 |
| --- | --- | --- |
| PC 后台 | Element UI | 高级表格、富文本、图表 |
| 移动 H5 | Vant 或 cube-ui，二选一 | 存量的特殊滚动、选择器 |
| 反馈能力 | 自写薄适配器 | 底层调本端主库 |

Toast、Confirm、Loading 可以做一层薄适配，页面只依赖统一函数。剩下的边界用几条硬规则兜住。PC 页面不用移动端表单和弹层，H5 不用 PC 的栅格和大尺寸对话框。新页面只选一个主组件库。图表、视频、富文本按页面懒加载。main.js 不再无条件全局注册低频组件。

### 一个页面混了三套弹窗

同一个页面里，Element 的确认框、Vant 的弹出层、cube-ui 的提示都有。样式不统一还是小事，麻烦的是关闭语义不同、返回的 Promise 结果不同、遮罩层级互相盖。

修法是一个页面只留一套主要交互体系，统一走薄适配器。存量页面按业务域慢慢换，不要求一次清完。

### 别为复用把 PC 和 H5 做成一个组件

想少写代码，让一个列表组件同时适配 PC 表格和手机列表。结果组件里全是 if (isMobile)，两边都不好用。PC 的批量表格操作和手机列表不是同一种交互。

该复用 API、校验和数据转换，不是视图。

## 从今天起，只约束新代码

不用等大重构。你可以先盘点现状。请求入口有哪些，哪些页面直接用了 Axios 或 XHR，哪些路由是同步导入的。再看 main.js 全局注册了什么，每个 UI 库被哪些页面用到。

盘点完，从今天起执行三条规则。新接口必须进 `src/api/<业务域>.js`。新页面必须进对应的路由模块。新页面只能用本终端的主 UI 库。只约束新增代码，债务就停止增长。

然后统一请求结果。成功只返回业务数据，失败一律 reject 一个 Error。别混用 response、response.data 和 resolve({ success: false }) 三种写法。

接入兼容适配器时，先挑两个低风险页面验证，再按业务域逐个迁移。路由也一次只搬一个业务域，对外的标识不变。UI 边界先禁止新的混用，再处理存量。删全局组件前，用 rg 全局搜一遍，确认没有隐式使用。

即使暂时不升级 Vue 3，项目也会越来越好维护。请求层统一协议，API 模块表达业务，路由按业务域拆分，每个终端、每个新页面都选定一个主 UI 库。

## 出问题先看这几处

- 请求不对：在 Network 里看 Content-Type 和请求体编码，再在拦截器打断点，看错误分到了哪一类。
- 提示重复、跳转重复：在弹框和跳转函数里打断点，看调用栈是从哪几个请求来的。
- 拆路由后页面异常：对比拆前拆后的 router.options.routes，确认路径、名称、meta 没变。
- 包体积变大：用打包分析工具看每个 UI 库的体积，以及被哪些页面引用。

## 想接着看

- [老系统怎么逐步换掉技术债](/practice/legacy-modernization-roadmap)
- [多端共享接口时，先定契约](/practice/cross-client-api-contract)
- [移动 H5 的可靠性细节](/practice/mobile-h5-reliability)
