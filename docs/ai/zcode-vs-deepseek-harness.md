---
title: ZCode 与 DeepSeek Harness：工作台、运行时与 Agent 工程
description: ZCode 像整车，Harness 像可换零件的动力平台。这篇对比两者的执行链路、会话恢复、插件与权限边界。
---

# ZCode 与 DeepSeek Harness：工作台、运行时与 Agent 工程

你打算做一个自己的 Agent 产品，翻出两个开源项目读源码。

读了两周，笔记里攒下一堆结论。比如收到 ACK 就是任务完成，会话能恢复就能重放操作。再加个只读工具，整个 Agent 就只读。

每一条都是错的。这些误读带进自己的产品，就是真实的 bug 和安全问题。

这篇基于官方仓库做静态分析，核对日期为 2026-10-23。ZCode 看的是提交 [3c5b227](https://github.com/zai-org/ZCode/tree/3c5b227649371507ddc4eb46ac5133afe6db1cab)（根包版本 3.16.2），Harness 看的是提交 [687f282](https://github.com/deepseek-ai/deepseek-harness/tree/687f282e8625c6b8d11ff58211a90524be2e4317)（版本 0.2.1-rc.2）。

两个版本号分属不同的分发体系，不能比成熟度。这次没有安装、运行这两个项目，也没有调用模型。所以没有速度、成本或成功率的实测排名。

开发预览、发行功能和平台支持范围，以各自的快照和后续官方说明为准。

## 一个是整车，一个是可换零件的平台

先打个比方。

ZCode 像一辆整车。桌面端、Web 端、服务端、共享界面、命令行和运行时，都在同一个仓库里。读它，可以沿着“操作怎样变成任务、结果怎样回到界面”追完整条产品链路。[ZCode 仓库说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/README.md#仓库结构)

Harness 像一个可以换零件的动力平台。它用 Cordis 把模型适配、工具注册、会话日志和默认的 Agent 循环组织成插件。再用 profile 和 bundle 拼出 Web、headless、SDK、ACP 等入口。读它时，重点看“一项能力由谁定义、由谁提供、被哪些工具使用”。[Harness 架构说明](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/architecture.md)

两者都包含模型调用、工具、会话和界面。不是“一个只有界面、一个只有循环”的关系。

## 一次任务在 ZCode 里怎么走完

以桌面工作台为例，主链路可以简化成：

```text
用户输入与界面草稿
  → UI 服务接口
  → 窗口作用域的 Host Process
  → 工作区对应的 zcode app-server --stdio
  → Agent、模型与工具执行
  → CLI 会话投影
  → snapshot / delta
  → 界面呈现
```

界面不启动也不管理 Agent 子进程，更不直接解析 stdio 数据帧。桌面 Host 管协议连接和进程。一个窗口可以承载多个工作区，每个工作区对应自己的聊天 CLI 进程；远端工作区交给 Remote Host。[当前集成说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/zcode-agent-app-integration.md#进程与服务边界)

这种拆分最值得学的，是每种状态都有明确的主人。

会话正文、阶段、队列、待处理的交互和用量，归 CLI 的权威投影。草稿、滚动位置、焦点、面板展开，归客户端。置顶、归档、分组这些列表组织状态，归宿主索引。[状态所有权](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/zcode-agent-app-integration.md#状态所有权)

状态归属不清，断线恢复时就难判断哪个才是真的。

对做业务产品的启发：界面可以乐观地显示“正在发送”。但它不能自己宣布“模型已启动”“工具已完成”“数据已保存”。最终状态要等执行方确认，再回到界面。

## 收到 ACK，不代表任务做完了

ZCode 当前的 V4 协议把写意图和读视图分开：

- 客户端发送 command（写意图），执行侧裁决后返回 ACK；
- 会话内容通过 topic 的 snapshot（快照）和 delta（增量）同步，也就是读视图；
- 命令带有稳定的 `commandId`，部分操作还要求版本基线，重试时复用原来的标识；
- 客户端按序号连续应用增量。发现缺口时重新订阅，获取一个可以收敛的完整视图。

完整的协议和命令定义见[当前协议](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/zcode-protocol.md#v4-写路径)、[命令 schema](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/packages/shared/src/zcode-protocol-v4/command.ts)。

有两个地方容易误读。

第一，ACK 不等于任务完成。`accepted` 只表示命令被接受了。最终展示以权威会话投影为准，不能一收到 ACK 就显示“文件修改成功”。

第二，恢复记录不等于恢复执行。协议文档把“输入登记”和“持久执行队列”分得很清。CLI 重启后，尚未开始执行的已接收输入会变为丢弃状态。要由用户确认是否重新发送。会话恢复也不会让外部服务或工作区自动回到历史时刻。[协议队列语义](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/docs/zcode-protocol.md#队列语义)、[CLI 会话说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/docs/usage/06-sessions.md)

还有一层：协议层面的命令去重，不能代替业务层面的事务。工具对外建文档、提交订单时，幂等和结果查询得业务自己提供。

## Harness 把同一个闭环拆成可替换零件

```text
profile / bundle 决定插件组合
  → 模型适配、工具、会话和执行策略就绪
  → Agent 组装上下文并调用模型
  → 工具请求进入校验与策略管线
  → 执行工具，记录结果
  → 继续模型请求或结束任务
```

Cordis 提供依赖注入、类型化事件和作用域生命周期。工具、模型适配器、会话持久化都可以单独扩展，注册随插件作用域一起释放。

要换文件访问、模型提供方或工具策略的产品，值得研究这种设计。[插件与能力边界](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/architecture.md#capability-seams)

它还把执行中的实时事件和已经提交的会话事实分开。流式片段用于界面即时显示。完整的消息或失败的尝试，要结算之后才写入会话日志，再由日志投影出模型的历史。进程在结算前突然中断时，不保证每个临时片段都已经持久化。[会话日志与实时流](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/architecture.md#session-log)

执行事实先有明确归属，再派生出界面和模型上下文。但不能推成“日志恢复后，所有工具动作都能自动重做”。

## 扩展工具和扩展界面，是两件事

两个项目都支持“插件”，但这个词覆盖的层次不一样。

ZCode 的普通插件可以分发技能、自定义命令、Hook 和 MCP 服务。UI Plugin 再往上加可交互的页面。页面通过 MCP Apps 与宿主通信，业务数据由插件服务管理。当前官方说明把交互面板的范围限定在 Desktop 本地工作区。Web、手机和远端工作区只保留普通的工具记录。[插件指南](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/docs/usage/10-plugins.md)、[UI Plugin 能力与平台边界](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/UI_PLUGIN.md)

插件名相同，不代表交互界面在所有地方都可用。

Harness 那边，工具定义把“模型传入的参数”“规范的返回值”和“给模型看的呈现”分开。它还提供执行前策略、最终拒绝 guard 和执行包装等扩展点。宿主工具和客户端展示各有自己的契约。给工具加一个返回值，不等于已经接入了业务页面。[工具执行管线](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/subsystems/tools.md)

比如开发“检索笔记”：鉴权、范围和结果结构先放在业务服务里，再包装成工具。检索进度、引用卡片、预览对比和保存按钮，要在实际的客户端里实现。模型工具、页面接口、业务保存接口，各有各的调用方。

## 权限看入口，数据看请求链

最需要比较的不是“弹几次确认框”，而是谁执行、谁授权、数据发给谁。

ZCode 的权限默认值随入口变化。非交互的 `--prompt` 没指定模式时采用 `yolo`，常规工具操作可能不提示。交互工具、独立的 Plan 状态和 Hook 等各有自己的规则。`plan` 也不是操作系统级别的只读沙箱。[CLI 权限说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/docs/usage/05-permissions.md)、[非交互默认模式源码](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/apps/zcode-cli/packages/cli/src/run.ts#L573)

Harness 的权限取决于完整的插件组合、执行策略和底层提供方。自己新增一个只读工具，不代表 profile 中原有的文件修改和命令执行能力也被关闭。官方明确把当前版本标为开发预览。不能仅依赖它的沙箱或审批机制处理不可信的任务。[Harness 安全说明](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/SAFETY.md)

几个边界值得逐个核对。

执行位置可能是本地窗口、Web 服务、SSH 主机或容器，账号和文件权限各不相同。界面在本地运行、会话保存在本地，不代表模型请求只在本地处理。安装、连接、启动、执行工具是不同阶段，审批范围不能混为一谈。会话和诊断日志可能包含代码、提示词和工具结果，访问权限和保留期限要明确。

ZCode 的 `NOTICE.md` 还写了官方模型网关转发、本地日志、远端环境同步配置和凭据这些行为。数据最终流向哪里，要沿着实际的请求链判断。它开源的 Computer Use 包是不可用的占位实现。不能把官方产品演示的能力当成开源构建已经提供的功能。[ZCode 执行、数据与发行边界](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/NOTICE.md)

许可方面，ZCode 第一方代码采用 Apache-2.0，Harness 采用 MIT。依赖、原生组件和资源仍需分别核对对应的声明。[ZCode 许可说明](https://github.com/zai-org/ZCode/blob/3c5b227649371507ddc4eb46ac5133afe6db1cab/NOTICE.md#四第三方许可与版权声明)、[Harness LICENSE](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/LICENSE)

## 读源码最容易带错的几个判断

| 容易误读成 | 实际上 | 带进自己产品的后果 |
| --- | --- | --- |
| 收到 ACK = 完成 | ACK 只表示命令被接受 | 界面显示已完成，实际失败或还在跑 |
| 会话能恢复 = 能重放 | 未执行的输入会被丢弃 | 重启后自动重放，造成重复提交 |
| 只读工具 = 整个 Agent 只读 | profile 原有的写入能力还在 | 以为安全，实际能改文件、执行命令 |
| `plan` = 只读沙箱 | 不是操作系统级隔离 | 在不可信任务上放松了警惕 |

退出码 0 也只说明进程正常结束。产物对不对，还得自己核对。

## 要做笔记 Agent，可以分开借鉴

以下是结合源码边界的工程建议。

向 ZCode 借客户端和运行时的分工。让服务端成为任务状态的权威，前端只维护输入、视图和待确认的动作。任务、工具调用和用户的采纳操作分别建标识。断线重连时获取能恢复的状态，别让前端根据聊天文字猜任务有没有完成。

向 Harness 借受限的能力组合，把搜索和读取拆成两个工具。用户身份、知识库范围和预算由可信的任务上下文提供，模型只填必要参数。需要更换模型或检索实现时，尽量保持业务契约稳定，客户端就少改。

保存交给笔记系统。Agent 返回带来源版本的候选稿，用户预览后选择插入或另存。保存时检查目标版本、权限和格式。来源资料过期、目标被并发修改、保存结果不确定，是三种不同情况。会话恢复和工具循环都绕不过这些业务边界。

```text
选定资料范围
  → search_notes / read_note
  → 带来源的候选稿
  → 用户预览并选择采纳方式
  → 业务保存检查版本，适配层补齐操作去重
  → 确认这次提交结果
```

持久去重要靠适配层补齐，不能从协议推断业务写入已经幂等。

如果是在已有 Vue 产品上加这个能力，可以先做受限工具和候选稿适配。再接自己的预览和保存页面，不必一开始就复制整个编程工作台。详细案例见 [AI Agent 开发实战：检索笔记、预览采纳与保存](/ai/agent-development#实战案例-把知识库笔记整理成发布复盘)。

## 想比较实际效果，先把条件固定

源码分析能说明架构和边界，但回答不了“在你的任务上哪个更快、更省、更可靠”。

要做选型结论，就用同一组脱敏任务。固定模型、工具权限、资料、版本和预算，记录这几类证据：

- 完成质量：答案和来源、代码差异、业务约束和实际产物。
- 执行成本：模型请求次数、工具调用次数、总耗时、实际用量。
- 失败处理：无结果、工具被拒绝、取消、超时、断线恢复。
- 副作用与一致性：越界请求是否被拒、重复请求是否重写、重连后状态能否收敛。

不同入口、权限模式和插件组合要分别记录。先验证固定任务的完整过程。再决定你要的是完整工作台、可组合的运行时，还是一条更简单的“检索 + 生成”流水线。

## 想接着看

- [AI Agent 开发实战](/ai/agent-development)：基于 Harness 的完整开发流程
- [Agent 架构与工具调用](/ai/agent-architecture)：通用的循环与工具契约
- [LLM 应用安全](/ai/security)：权限与数据边界
