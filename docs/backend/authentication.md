---
title: 认证、授权与会话
description: 登录只是第一步。这篇讲清认证、会话、授权三件事，让用户看不到别人的订单，退出后旧 token 真的失效。
---

# 认证、授权与会话

有人把 URL 里的 `userId=1` 改成 `2`，就看到了别人的全部订单。

前端把“删除用户”按钮藏了起来。普通用户打开开发者工具的 Network 面板，照着发了一次请求，删成功了。

用户发现账号被盗，赶紧退出登录、改了密码。可之前被偷走的 token，接下来好几天还能正常调接口。

还有更隐蔽的：管理员把某人的权限撤了，他接下来几个小时还能导出财务报表。

这四个问题，看着是四件事，根子上是三个词没分清：认证、会话、授权。

## 先用酒店把三个词分清

住一次酒店，这三件事就都演了一遍。

**认证**（Authentication）回答“你是谁”。前台核对身份证。系统里就是校验账号密码、短信验证码、第三方登录。

**会话**（Session）回答“你怎么一直证明是你”。前台给你一张房卡，之后刷卡进门就行，不用每次都掏身份证。系统里就是 Cookie 里的会话 ID，或者 token。

**授权**（Authorization）回答“你能做什么”。房卡只能开你的房间和健身房，开不了别人的房间。系统里就是判断这个身份，能不能对这个资源做这个操作。

关键在最后一句：每一道门都要刷卡。登录成功只说明你是这家酒店的客人，不代表你能进任何房间。每个读、改、删的操作，都要重新判断一次。

## 会话放服务端，还是放进 token 里

有两种常见做法。

服务端会话：客户端只存一个随机 ID，数据在服务端，内存、Redis、数据库都行。好处是能立刻撤销，删掉服务端那条记录就完事。代价是多台服务器要共享这份存储。

另一种是 token，比如 JWT。JWT 就是一段签过名的字符串，用户信息写在里面。服务端一般不存，只验签名就知道是不是自己发的。好处是天然支持多机、跨域。麻烦在撤销，得额外设计。

没有绝对的好坏。要随时踢人下线、权限经常变，服务端会话更省事。多服务、跨域调用，token 更方便，但撤销和过期要自己补上。

## 为什么改个数字，就看到了别人的订单

问题出在这段代码：

```js
// ❌ userId 来自请求参数，客户端可以随意修改
app.get('/orders', async (req, res) => {
  const orders = await db.query('SELECT * FROM orders WHERE user_id = ?', [req.query.userId])
  res.json(orders)
})
```

`userId` 从请求参数里拿，客户端想填多少填多少。等于让用户自己说“我是谁”。攻击者写个脚本，从 1 遍历到 100000，全部用户的数据就被拖走了。

身份只能来自服务端验证过的会话或 token。查单个资源时，还要顺手检查归属：

```js
// ✅ 身份来自已验证的会话
app.get('/orders', async (req, res) => {
  const orders = await db.query('SELECT * FROM orders WHERE user_id = ?', [req.user.id])
  res.json(orders)
})

// ✅ 按 ID 查询单个资源时，同时校验归属
app.get('/orders/:id', async (req, res) => {
  const order = await orderRepo.findById(req.params.id)
  if (!order || order.userId !== req.user.id) {
    return res.status(404).json({ code: 'NOT_FOUND' }) // 不让对方知道这个订单是否存在
  }
  res.json(order)
})
```

这类漏洞有个名字：IDOR，不安全的直接对象引用。它不报错、不告警，往往等数据泄露了才发现，而且它本身就是数据泄露。

怎么防再犯？准备两个测试账号，用 A 的登录态挨个访问 B 的订单、地址、文件、消息。所有接口都该拒绝。把这一组检查写进自动化测试，比写十条规范有用。

## 为什么前端藏了按钮，用户照样能删

按钮藏了，接口还在。任何人打开开发者工具，都能照着手动发请求。

前端的一切都可以被用户改掉、绕过，接口才是真正的边界。

所以前端隐藏按钮只是为了体验，服务端必须对每个接口独立判断。规则建议收进集中的策略函数，避免每个接口各写一版、慢慢长歪：

```js
const policies = {
  'article:update': (actor, article) => actor.role === 'admin' || article.authorId === actor.id,
  'user:delete': (actor) => actor.role === 'admin'
}

function authorize(actor, action, resource) {
  if (!policies[action]?.(actor, resource)) {
    throw new ForbiddenError(`无权执行 ${action}`)
  }
}

// 在业务服务里使用
async function updateArticle(actor, id, changes) {
  const article = await articleRepo.findById(id)
  authorize(actor, 'article:update', article)
  return articleRepo.update(id, changes)
}
```

注意这里判断的是“这个身份能不能对这个资源做这个操作”，不是“这个身份是什么角色”。前者才挡得住越权。

## 为什么退出登录、撤了权限，旧 token 还能用

两个现象，同一个原因。

用户改完密码，旧 token 还能用。员工被移出“财务”角色，几小时后还能导报表。因为服务端用的是纯 JWT，不存 token 状态：只验签名和过期时间，不查任何存储。只要没过期，它就有效。有效期设了 30 天，被盗的 token 就能用 30 天。

角色也一样。登录时角色被写进 token，后面权限变了，token 里还是旧角色。

几个办法叠着用：

- access token 有效期设短，比如 15 分钟。再用一个存在服务端、可以撤销的 refresh token 去换新的。
- 退出登录、修改密码、禁用账号时，撤销这个人的 refresh token。
- 要立刻生效，就在用户记录上放一个 token 版本号，签发时写进 token，验证时比对。改密码就把版本号加一，旧 token 全部作废。
- 敏感操作，比如导出数据、修改金额、管理用户，执行时从数据库读最新权限，别信 token 里带的角色。

代价是每次敏感操作多一次查询。跟“权限撤了没生效”比，这笔账值得。

## 密码怎么存，凭据放哪儿

拖库这件事，结果取决于密码怎么存。

明文存，或者只做 MD5、SHA1，基本等于没存。这类是“快”哈希，每秒能算几十亿次，配上常见密码字典，很快就能反推出来。反推出来还会被拿去别的站“撞库”。

密码要用专门为它设计的算法：故意很慢，自带随机盐。比如 Argon2、bcrypt、scrypt：

```js
import bcrypt from 'bcrypt'

const hash = await bcrypt.hash(plainPassword, 12)      // 注册时：12 是计算成本
const ok = await bcrypt.compare(inputPassword, hash)   // 登录时：比对
```

还有几件顺手的事：

- 密码、验证码、token 永远不写日志。
- 登录失败别区分“用户不存在”和“密码错误”。
- 登录接口做频率限制。

最后是凭据存在浏览器哪里。

放 `localStorage`，页面一旦有 XSS 漏洞，脚本就能直接读走 token。要用就得严防 XSS，见 [浏览器与 DOM 操作](/web/JavaScript/browser)。

放 Cookie 并加 `HttpOnly`，JS 读不到，XSS 偷不走。但浏览器会自动带上它，所以要防 CSRF。再设置 `Secure`、`SameSite=Lax/Strict`，敏感操作加 CSRF 校验。

网页应用推荐后者。小程序、App 没有 Cookie 机制，用平台提供的安全存储。

## 出问题先看这几处

- 越权：拿两个账号互相访问对方的资源 ID，所有接口都该被拒。
- 日志：敏感操作记清“谁、什么时候、对哪个资源、做了什么、结果如何”。
- 会话：退出、改密、禁用之后，旧凭据是不是立刻失效；有效期是不是过长。
- 密码字段：看用户表里是不是 bcrypt、Argon2 的哈希，日志里有没有 token 和密码。

## 想接着看

- [Axios 请求层](/web/vue/axios)：401 之后怎么刷新 token。
- [错误处理与请求追踪](/backend/error-handling)：401 和 403 分别代表什么。
- [PHP 严重漏洞处置与升级](/practice/php-critical-vulnerability-response)：真出了安全事件怎么应急。
