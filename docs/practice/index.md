---
title: 真实工程实践
description: 真实项目里踩过的坑：出了什么事、查到哪、怎么修好的。Vue 3、Express、PHP/Yaf、H5、小程序都有。
---

# 真实工程实践

这个栏目不讲抽象概念。每篇都从一个真实项目里的问题开始：当时出了什么事，查到了哪里，最后怎么修好。

覆盖 Vue 3 编辑器、Express 服务端、PHP/Yaf 老系统、PC 管理后台、移动 H5、原生微信小程序，还有桌面扩展。代码保留了真实的工程写法，但生产地址、凭据、客户数据和内部业务名已经删掉。

文章会分清哪些是项目里已经做到的，哪些只是建议。

## 按问题找文章

| 你遇到的事 | 去读 |
| --- | --- |
| 一个需求不知道会影响哪些仓库和客户端 | [多端系统全景图](/practice/full-stack-system-map) |
| 三个客户端对同一个接口的成败判断不一样 | [跨端 API 契约](/practice/cross-client-api-contract) |
| 想升级老技术栈，又怕出事 | [旧系统渐进改造](/practice/legacy-modernization-roadmap) |
| 保存成功了，保存期间新输入的内容却丢了 | [编辑会话与本地草稿](/practice/notes-save-lifecycle) |
| 多个窗口互相覆盖，删掉的内容又回来了 | [快照同步与并发冲突](/practice/notes-sync-consistency) |
| 粘贴 Markdown、图片附件各种出错 | [富文本与附件生命周期](/practice/notes-rich-text-assets) |
| AI 生成的内容怎么安全采纳和保存 | [AI 编辑的可靠性边界](/practice/notes-ai-editing) |
| 发布新版本后，已打开的页面切路由报错 | [懒加载与发布恢复](/practice/notes-release-recovery) |
| Yaf 控制器和公共库越写越大 | [Yaf 多应用架构](/practice/yaf-multi-app-architecture) |
| PHP 爆严重漏洞，旧项目又不能直接升级 | [PHP 漏洞处置与升级](/practice/php-critical-vulnerability-response) |
| PHP 升级后频繁报类型错误，结果还悄悄变了 | [PHP 8 编码规范与兼容检查](/practice/php8-coding-guidelines) |
| SQL 在数据库工具里有数据，报表页却是空的 | [SQL 批处理结果契约](/practice/sql-batch-result-contract) |
| 写操作偶尔重复，或者状态对不上 | [事务、幂等与补偿](/practice/transactional-business-workflow) |
| Vue 2 路由、全局方法和 UI 库搅在一起 | [Vue 2 多端工程治理](/practice/vue2-multi-terminal-engineering) |
| 微信 H5 登录后回不来、重复弹窗 | [移动 H5 会话与恢复](/practice/mobile-h5-reliability) |
| 接口成功了，页面还滑不动、海报还缺图 | [H5 数据与布局就绪](/practice/h5-layout-readiness) |
| 打印总是多出一张空白页 | [浏览器打印分页](/practice/browser-print-pagination) |
| 小程序登录、定位和页面生命周期互相打架 | [原生小程序分层](/practice/native-mini-program-architecture) |
| 跳转规则有时效，旧页面还按旧规则执行 | [动态导航与规则缓存](/practice/runtime-navigation-rules) |
| 插件能装，但宿主的设置保存不生效 | [插件宿主与版本兼容](/practice/plugin-host-compatibility) |
| 想分享项目经验，又怕泄露公司信息 | [私有项目公开写作](/practice/public-writing-from-private-code) |

## 第一次来，这样读

在做 Vue 3 编辑器、知识库或者个人工具：从 [从编辑器到可靠保存](/practice/notes-architecture) 开始，再按上面表格里保存相关的问题往下读。

在维护多端业务系统：先花十分钟建立整体视角，按这个顺序读。

1. [一次需求到底要改哪里](/practice/full-stack-system-map)：一次改动会碰到哪些仓库和客户端。
2. [PC、H5 和小程序怎样统一 API](/practice/cross-client-api-contract)：成功、失败、登录、重复提交怎么统一。
3. [旧系统怎样一步步改](/practice/legacy-modernization-roadmap)：不停业务，也不推倒重来。

## 这些文章怎么写出来的

[私有项目怎么写成公开技术文章](/practice/public-writing-from-private-code)：怎样挑代码、重写示例、合成数据、扫构建产物。它还会讲清“现在的做法”和“推荐的做法”怎么区分。这个系列每篇都按这套方法来。

只准备读一篇的话，从 [一次需求到底要改哪里](/practice/full-stack-system-map) 开始。
