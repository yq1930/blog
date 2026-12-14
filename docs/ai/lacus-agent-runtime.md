---
title: Lacus 源码分析与 Agent 运行时设计
description: 看 Lacus 怎么用带序号的事件、分支和插件作用域，把工具调用、取消和重启恢复分清楚。
---

# Lacus 源码分析与 Agent 运行时设计

你在终端里让 Agent 改一个模块。它调了三次工具，文件改到一半，你按了 Ctrl+C。第二天重启同一个会话，它接着往下做。

每一步都得有人负责。哪些动作算已经发生？取消要等谁？重启后哪些动作绝不能重做？

Lacus 是一个开源编码 Agent，派生自 [arcships 的开源项目](https://github.com/arcships)。

分析基于 2026-11-05 的上游快照（提交 `6407067`）。源码位置按改名为 Lacus 后的[当前仓库提交 `c79972c`](https://github.com/yq1930/lacus/tree/c79972c6761e037441c4d22b6c30ad721fb5bbb7)给出。版本是 `0.1.0-alpha.18`。范围覆盖已提交的 Rust 核心、App Server、CLI/Web 和插件。本地尚未跟踪的 macOS 桌面封装不算。

## 客户端和运行引擎是两件事

终端里输入请求的是客户端。真正管会话、调模型、执行工具的是运行时。

换成 Web 界面，也不用重写一套 Agent 循环。

几个 crate 各管一摊：

| 模块 | 负责什么 |
| --- | --- |
| `lacus-agent-types` | 可序列化的事件、消息、调用结果和身份结构 |
| `lacus-agent-runtime` | Agent、Session、分支、Timeline、分发与关闭协调 |
| `lacus-agent-capabilities` | 模型步骤、工具执行、权限、提示内容等具体能力 |
| `lacus-app-server` | 持久化、会话托管、本地 RPC、连接与产品配置 |
| `lacus-client` 与 `lacus-cli` | 客户端通信和终端交互 |
| `lacus-agent-aimux` | 模型协议适配，把不同提供方接进统一的宿主接口 |

SQLite 只是 App Server 的一种持久化实现。只嵌入核心库，不必带上终端、Web、SQLite 和账户登录。边界见[模块边界](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/docs/architecture/README.md)。

ACP 对接 Agent 客户端，MCP 接入工具服务，方向相反。所以“支持 MCP 工具”不等于“有完整的客户端协议”。

## 每个事实都有序号，慢任务不堵后面

每个分支有自己的 Timeline，就是一条按顺序记下“发生了什么”的流水账。事件带序号，状态机靠序号判断先后。它不看网络返回快慢，也不看墙上时钟。

一次工具调用会依次留下请求、开始、完成、结果几条记录。它们也是恢复的依据，调试日志替代不了。

### 分配序号和持久化发布不是一回事

`Timeline::append` 分几步走。写入锁内分配连续序号。生产方登记关联状态，事件进待发布队列。存储层存完批次，再调发布回调。Timeline 推进已发布位置，Dispatcher 才向订阅者交付。

所以 `append` 返回事件对象，只说明事件被收下了。它不等于订阅者处理完，也不能推断持久化完成，见 [Timeline 实现](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-runtime/src/core/timeline.rs)。

命名也容易骗人。`committed()` 返回最后分配的序号，含还没发布的事件。

`sequence()` 才是已发布位置。光看名字，会以为 `committed` 代表完成。

### 顺序分发不等于等慢活结束

Dispatcher 按顺序交付事实，但不等外部工作做完。模型请求和工具执行可能很慢。

处理器一直等着，后面的取消事件也会被堵住。

所以能力组件收到事件先登记异步任务再返回。完成后再把结果写回 Timeline。顺序归事实记录管，I/O 的生命周期归发起它的组件管。

取消也是这个思路。工具执行器消费中断时，记下中断状态，并取消正在执行的工作。旧请求在中断之后才到，它会先查所属工作是否已被中断，再给出“未执行”的结果，见[工具执行器](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/tool_executor.rs)。

恢复和实时消费的交接点是 `Dispatcher::consume`。重建期间先暂存新到的事实，等重建返回已覆盖的序号再交付之后的事件，见[分发与重建](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-runtime/src/core/dispatcher.rs)。

## 模型说要调工具，离执行还有段路

模型返回工具调用，只是表态“我想这么做”。到业务动作真正发生，中间还有几道手续。

`Loop` 先收起这次模型输出里的工具请求。等这次输出正常结束后，再形成工具调用批次。`ToolExecutor` 按请求找到绑定的处理器，过执行准入，然后才是调用。每个结果都关联请求和调用标识，驱动下一步模型处理，见[循环状态机](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/agent_loop.rs)。

“绑定”很关键。工具可能在模型生成期间被换掉或重载。

执行器不能按现在的同名工具执行过去的请求。它按请求标识找绑定，找不到就返回明确错误。

“调用开始”只说明请求被接受，不代表成功。工具失败也要变成可关联的结果，不能只打一行日志。

分支是另一条并行的思路。每个 branch 是同一个 Session 里的一条行为线。子分支从父分支的切点继承历史，之后各自积累事件、组装上下文和压缩。

比如主线在查故障，你可以从同一段事实里开一条线去读测试，主线继续追实现。子线想知道父线的新进展，得显式读取或发消息。它不会自动共享一份一直在变的提示词，设计见[分支设计](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/docs/design/timeline-branches.md)。

它和 Collaboration member、Fork 不同：前者是独立 Agent，后者是独立 Session。

### 分支不是文件隔离

各条线共享同一个工作区。分出一条思考线，不会自动获得独立的 Git worktree。

文件工具给每条线保留读取绑定。编辑时核对文件在读取后有没有变过。看到 `file_modified_since_read` 应该重新读、再协调，不能强行覆盖。进程内的写协调也锁不住外部程序，见[文件编辑检查](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/workspace_tools/files/edit.rs)、[写入边界](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/workspace_tools/files/write.rs)。

所以拆并行任务时，要说清楚谁负责哪些文件和区域。多开分支也会增加模型调用和协调成本。

## 重启之后，别把外部动作再做一遍

Timeline 里记了大量调度、生命周期和执行事实，模型不需要全看。上下文准备组件负责把相关历史挑出来，组织成模型消息。

插件新增的外部内容，要经已采纳的输入或工具结果才能进模型上下文。记一条内部事件，不会因此往提示词里注入文字。

上下文压缩也不等于删掉原始 Timeline，压缩会记下覆盖的历史位置、摘要和保留边界。

恢复快照是另一回事，它是读写加速。运行时用它省掉从头解释历史的工夫。

但快照要匹配解释器、历史锚点和分支祖先范围。不兼容或损坏的候选可以跳过，继续找可用位置，或者从历史重建。

压缩事实改变了模型的解释方式，快照只是读取加速。不能为了清缓存顺手删掉前者，见[上下文解释与快照](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/history.rs)。

恢复时最容易踩的坑，是重放外部动作。重新读到一个旧工具调用，不意味着要再执行一次。写文件、启动进程、调用外部服务可能已经发生过。

工具执行器重建状态时，会找出没有对应结果的历史调用批次，补上重载处理的终态。它不会直接再调处理器，见[工具重建路径](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-capabilities/src/tool_executor.rs)。

但这不构成外部系统的“恰好执行一次”保证。进程可能在外部动作成功后、结果持久化前崩掉。恢复后要按工具的业务性质查询结果，写操作仍然需要幂等和冲突处理。

关闭也有独立的所有者。运行时的 `CloseOnce` 只启动一次清理任务，调用方放弃等待不会取消清理。

这样才不会出现“窗口关了，后台资源却没人管”，见[关闭任务所有权](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-agent-runtime/src/lifecycle.rs)。

客户端断开、结束 turn、关闭分支和关闭 Session 要分开处理。断开终端连接不等于删除持久会话，结束一条分支也不该取消其他分支的工作。

## 插件放在哪一层，看它拥有什么状态

Lacus 用 rutis 管插件、依赖和服务。组件放哪一层，取决于它拥有什么状态。

进程级服务和公共资源放 Process。会话身份、会话配置和这一会话的服务放 Session。本条线的 Timeline、上下文、模型步骤和工具执行状态放 Branch。

同一个服务名在所属作用域里解析。两个分支都依赖 `timeline`，拿到的是各自分支的实例。

跨语言调用沿用这套命名语义，参数和结果都要能序列化。借用引用、内部句柄、锁内同步回调这类接口保留为 Rust-only。哪些接口能跨语言，见[rutis 使用约定](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/docs/design/rutis-usage.md)、[实际组装生成的服务目录](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/docs/architecture/rust-agent/generated/catalog.md)。

插件的生命周期不只是调初始化函数。组装时注册资源和清理，发布就绪后才开始后台工作，关闭时先结束自己发起的工作再移除服务。

### 工具授权和插件信任不是一回事

模型决定调用工具时，要过 Permission、Approval 这类执行准入。但配置启用的插件、Hook 或 MCP 服务，可能在模型提出工具调用之前就已经在跑代码了。

以 MCP 为例，项目条目的启用状态由用户本地配置控制。项目文件里的启用字段不能自己给自己授权。启用之后，还要搞清楚这份配置和它引用的代码的信任范围，见[MCP 配置与启用实现](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/crates/lacus-app-server/src/mcp.rs)。

依赖声明只说组件需要哪些服务，它不是操作系统沙箱。用 Rust 写、把插件放到另一种语言运行时、给模型工具开只读权限，都不能证明整个宿主不会写文件、不会联网。进程隔离和资源访问限制，必须在执行边界上核对。架构分析也替代不了安全验收。

这些设计最后能落到四类问题上：

- 事实：哪些结果会影响下一步决定，有没有持久记录和稳定的关联标识。
- 完成程度：接口返回表示已接受、已保存、已发布，还是业务动作已经结束。
- 所有权：模型请求、工具进程、取消任务由谁创建，谁负责等它们结束。
- 恢复：哪些状态可以重建，哪些外部结果必须查询，哪些动作绝不能重试。

源码里的批次、生命周期和上下文测试，正好是这些行为的检查入口。登记失败不能发布半个事件批次。恢复和实时事件的交接，不能漏掉或重复消费事实。这些都要跑用例验证，见 [Timeline 批次用例](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/tests/integration/tests/timeline_batch.rs)、[Session 生命周期用例](https://github.com/yq1930/lacus/blob/c79972c6761e037441c4d22b6c30ad721fb5bbb7/tests/integration/tests/session_lifecycle.rs)。

任务如果一直是固定输入、一次生成、人工确认，小型工作流就够用。需要多客户端、并行行为线、插件热重载和长任务恢复时，再逐步加这几层机制。每加一个机制，都要说清它解决了哪个问题。

## 想接着看

- [Agent 架构与工具调用](/ai/agent-architecture)：先理解最基本的模型与工具循环。
- [ZCode 与 DeepSeek Harness](/ai/zcode-vs-deepseek-harness)：对比工作台与运行时的职责。
- [本地知识 Agent 的受限检索与来源核对](/ai/local-knowledge-agent)：较小应用怎么固定资料范围。
- [AI 草稿保存的幂等与版本校验](/ai/agent-draft-adoption)：外部写入怎么处理重复请求和冲突。
- [周报 Agent 的规则降级与草稿交付](/ai/weekly-report-workflow)：固定工作流的另一种实现选择。
