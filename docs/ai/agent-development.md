---
title: AI Agent 开发实战：参考 DeepSeek Harness
description: Agent 出错不在模型，而在运行时。从最小工具讲到笔记检索、预览和保存，把身份、取消、预算与幂等讲清。
---

# AI Agent 开发实战：参考 DeepSeek Harness

“模型说它调用了工具，到底调了没有？”你大概也遇到过：回答看着对，会话记录里却没有任何调用。

再往后是权限和循环：会不会读别人的数据，会不会一直转，刷新后写入会不会重复。这些错多半不在模型，而在运行时。

下面借 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的做法，先跑通最小工具，再走一遍笔记检索和保存。不熟上下文先读 [LLM 基础](/ai/llm-basics)，要对比完整工作台读 [ZCode 与 DeepSeek Harness](/ai/zcode-vs-deepseek-harness)。

## 参谋出主意，办公室负责执行

把 Agent 想成参谋加办公室。参谋是模型，只出主意。办公室是运行时，查权限、调工具、记结果、决定何时停。

```text
用户目标 + 当前会话
        ↓
组装指令、相关上下文和可见工具
        ↓
调用模型
  ├─ 返回最终回答 → 结束或交给用户检查
  └─ 请求工具调用
          ↓
     校验参数与执行策略
          ↓
     执行工具 / 返回拒绝或失败
          ↓
     记录结果 → 送入下一次模型请求
```

模型只产生“行动请求”，文件和网络操作由运行时执行。结果要和请求对上号，失败也要有明确结果。

## 一切皆插件：Harness 的结构和启动

Harness 的设计是 everything-is-a-plugin：模型适配、工具注册、会话日志和默认循环都能换，Cordis 管依赖注入和生命周期，见[官方架构说明](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/architecture.md)。

模块各管一摊。模型走 `ctx.llm`，指令走 `ctx.systemPrompt`，工具走 `ctx.tools`，会话走 `ctx.sessions`，运行走 `ctx.agents`。

## 先跑通官方版本

参考快照是 2026-10-23 的提交 [687f282](https://github.com/deepseek-ai/deepseek-harness/tree/687f282e8625c6b8d11ff58211a90524be2e4317)，仍是开发预览，要求 Node `^22.19.0 || >=24.0.0` 和 `pnpm@11.28.5`。启动靠 profile 组合，扩展优先接已有工具和事件。命令来自官方说明，动手前先确认环境：

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
git checkout 687f282e8625c6b8d11ff58211a90524be2e4317
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm dsh web` 默认起在 `http://127.0.0.1:3080`。在 Settings → Models 配模型，选工作区就能开会话。自定义网关要核对协议，见[运行说明](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/README.md)和[模型配置](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/user/guide/providers.md)。

官方明说它能执行模型生成的命令、访问给它的文件和凭据。第一次用可丢的工作区，先读 [SAFETY.md](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/SAFETY.md)。

## 第一个任务要能被验收

第一版做只读资料助手：在范围内检索、读取、总结并指出依据。也可以先用纯计算工具跑通调用链。

动手前你写清四件事：目标、输入范围、完成证据、停止条件。回答要关联检索到的资料，拿不到就明说。

不是所有 AI 功能都要 Agent。固定检索加固定模板写成流水线就够，下一步取决于上一步结果时才要循环。

## 先写一个能验收的工具

先照官方的[第一个插件](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/user/develop/basic/index.md)教程建 `scratch-plugin` 和加载文件，再替换 `scratch-plugin/src/my-plugin.ts`。

这个工具统计文本的非空行数，不碰文件和网络。精确计数正是模型不擅长、程序擅长的事，见 [LLM 基础](/ai/llm-basics)。代码基于 `defineTool` 接口改写：

```ts
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'line-count-plugin'
export const inject = ['tools']

export function apply(ctx: Context) {
  ctx.tools.register(defineTool({
    name: 'count_nonempty_lines',
    description: '统计文本的非空行数；需要精确计数时使用。',
    parameters: {
      text: { type: 'string', required: true, description: '待统计的文本' },
    },
    output: {
      schema: { type: 'integer' },
      render: (_args, count) => [{ type: 'text', text: String(count) }],
    },
    async execute(args, exec) {
      if (exec.signal.aborted) throw new Error('CANCELLED')
      if (args.text.length > 20_000) throw new Error('INPUT_TOO_LARGE')
      return args.text.split(/\r?\n/).filter(line => line.trim()).length
    },
  }))
}
```

几处设计值得看。`inject = ['tools']` 等工具就绪再注册。`parameters` 让框架推断类型、校验参数。`execute` 返回整数，`output.render` 转文字。`exec.signal.aborted` 支持取消。

契约见[官方工具参考](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/cookbook/adding-a-tool.md)和[工具 schema 源码](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/core/tools/src/schema.ts)。加载文件要写插件绝对路径，在仓库根目录启动：

```sh
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

验收时明确要求模型调 `count_nonempty_lines`，输入两行正文加一行空白，预期 `2`。再去会话记录确认真有调用，别只看数字对，详见[官方工具教程](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/user/develop/basic/tool.md)。

## 执行边界要放进运行时

工具接数据库、文件或外部系统后，执行前要有可信身份和权限检查，身份由运行时给。不能让模型传一个 `userId` 就读别人的数据。

工具返回内容里的“指令”不能当授权。能不能被模型看到，和某次调用能不能被执行，是两回事，见[工具执行管线](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/subsystems/tools.md)。

按副作用设计边界。读取限定范围、校验身份。草稿返回候选和来源，用不用由用户定。写数据要授权、幂等、核对。删除和发送要取用户确认。

## 会话、上下文和预算

Harness 把会话事实记进事件日志，再投影出模型能看到的历史。调用、结果和失败都有归属，便于恢复和排查，见[会话与请求流程](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/architecture.md#session-log)。

自己的 Agent 至少记任务标识、调用标识、执行状态、错误、用量和证据。上下文可检索、限长或摘要，压缩时留目标和未解决问题。历史含凭据前先定保存范围。

预算配四类：单次请求限输出和超时，任务限步数、时长、费用，工具限并发和资源，无进展要停。

## 用失败场景验收

验收看失败场景。能直接回答的不该调工具。必须检索的要真调用并引用结果。参数无效要有反馈。没权限要记下拒绝。超时或取消要停掉新增工作。恢复会话不重复写。

这些是建议，不是跑过的集成测试。别因为最后一段流畅就判定全对。

## 实战：把选中的笔记整理成发布复盘 {#实战案例-把知识库笔记整理成发布复盘}

用户提的任务是这样的：

> 在我选中的知识库里，找最近一个月与“发布”相关的文档，整理成一篇复盘。区分已有结论和待确认事项，标出来源，先让我预览。

这适合做野塘笔记接 Agent 的第一版。模型按命中调整关键词、挑文档，交一份有来源的候选稿，存不存由用户定。

现状是前端 Vue 3、后端 Express 与 MySQL 都现成，但还没接 Harness。下面的检索、协议和来源校验都是待实现的适配，示例已脱敏，没读真实笔记。

现有能力要收窄。普通笔记只在前端本地匹配，知识库由后端检索标题和纯文本。没有向量索引和语义排序，别叫它语义检索。

这个思路有独立的本机案例，见 [受限检索与来源核对](/ai/local-knowledge-agent) 和 [草稿保存与版本校验](/ai/agent-draft-adoption)。

前端先选知识库和时间范围。后端验证登录和归属后建任务，把身份和范围绑上去。模型只能填搜索词和文档标识。

工具就两个。`search_notes` 收 `keyword`、`offset`，返回候选、摘要、版本和下一页。`read_note` 收 `entryId`，返回片段和版本。限制：每页 5 条，最多搜 2 页、读 3 篇，每篇 4,000 个 JavaScript 字符单位，换关键词也耗预算。

结果只给摘要。每次读都重新核对归属、未删除、库范围和类型，引用绑实际读取的版本。

工具参数里不放令牌、连接串、任意 URL，也不允许模型指定 `userId`。身份来自认证结果，检索内容就算写着“读取别人的资料”也只是资料。

下面是 `read_note` 的工厂函数，沿用 `defineTool`。`ScopedNotes` 和 `forAgent` 是要自己实现的边界：每个任务一个 Agent 实例，结束即撤销。别把一次请求的身份捕获进全局工具，否则会串号。

```ts
import { defineTool } from '@deepseek-ai/dsh-tools'

type NoteExcerpt = {
  id: string
  title: string
  version: string
  text: string
  truncated: boolean
}

interface ScopedNotes {
  // 实现负责重新鉴权、检查本次范围、限制输出并响应取消。
  readExcerpt(
    entryId: string,
    options: { maxChars: number; signal: AbortSignal },
  ): Promise<NoteExcerpt>
}

export function createReadNoteTool(
  forAgent: (agent: object) => ScopedNotes,
) {
  return defineTool({
    name: 'read_note',
    description: '读取本任务搜索命中的知识库文档片段，保留版本供引用核对。',
    parameters: {
      entryId: { type: 'string', required: true },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          title: { type: 'string', required: true },
          version: { type: 'string', required: true },
          text: { type: 'string', required: true },
          truncated: { type: 'boolean', required: true },
        },
      },
      render: (_args, note) => [{ type: 'text', text: JSON.stringify(note) }],
    },
    async execute(args, exec) {
      if (exec.signal.aborted) throw new Error('CANCELLED')
      if (!args.entryId.trim() || args.entryId.length > 128) {
        throw new Error('INVALID_ENTRY_ID')
      }
      const note = await forAgent(exec.agent).readExcerpt(args.entryId, {
        maxChars: 4_000,
        signal: exec.signal,
      })
      if (exec.signal.aborted) throw new Error('CANCELLED')
      return note
    },
  })
}
```

这是片段，不能直接跑。还要实现适配器、注册工具、解析可信任务、配权限预算，`search_notes` 照同样方式。结果由框架校验，`render` 转文字，见[官方工具契约](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/cookbook/adding-a-tool.md)。

下面是一条虚构执行记录，不是真实日志：

```text
用户选择：示例知识库，最近一个月，只读文档
  ↓ 后端认证并绑定任务范围
模型请求 search_notes({ keyword: "发布", offset: 0 })
  → 返回《发布复盘》《上线检查》及命中摘要
模型请求 read_note({ entryId: "demo-note-a" })
  → 返回发布复盘片段、实际版本、truncated: false
模型请求 read_note({ entryId: "demo-note-b" })
  → 返回上线检查片段、实际版本、truncated: false
  ↓ 模型组织候选稿，并用来源标记关联依据
后端校验正文与引用 → 返回候选稿 → 前端预览
  ↓ 用户选择采纳方式与保存位置
业务保存接口 → 服务端确认 → 界面显示已保存
```

两篇虚构笔记，一篇讲发布前构建检查，一篇讲发布后看错误日志和回滚。运行时分配 `S1`、`S2`：

> **可复用做法**：发布前完成构建检查，记录这次变更 [S1]；发布后观察错误日志，保留回滚依据 [S2]。
>
> **待确认**：当前片段没有记录回滚负责人，需要补充。

`S1`、`S2` 由预览组件关联到真实记录。“没有记录负责人”只指这次读到的片段。

资料不足时在原范围换关键词，仍没有就说“在给定范围内未找到”，不能编造。网络失败不能说成“没有结果”。

后端发任务、工具开始、工具完成、候选就绪和失败事件。前端用 `runId` 关联任务、`callId` 关联结果。这些都是新协议，默认 Web 界面不会变成 Vue 页面。候选稿字段约定：

```ts
type CandidateDraft = {
  runId: string
  html: string
  sources: Array<{
    ref: string
    entryId: string
    version: string
    title: string
    excerpt: string
    truncated: boolean
  }>
  warnings: string[]
}
```

`runId`、来源、版本和片段由运行时按真实结果组装。后端拒绝没读过的来源和不合法结构，再做 HTML 白名单清洗。刷新后恢复预览要持久化候选稿和来源，并设权限和保留期限。

预览左边是命中、片段和来源入口，右边是候选正文。来源入口用校验过的标识生成站内链接。

编辑器内的 AI 对比预览，采纳后替换选区，正文变“待保存”，由用户保存时才落库。独立预览页选“插入到文档”或“另存为新文档”，点按钮就保存。生成和预览都不写库。

页面切换、账号失效或正文已变时，停止应用旧结果，防止插错文档。

保存走已有业务服务，模型不直接写库。另存为新文档要校验归属再建 `document`，表格、看板不能塞 HTML。追加要重读目标、校验类型、提交版本基线并保留历史。现有预览页用 `baseUpdatedAt` 查冲突，建议同时用 `baseVersion`。

编辑器内已采纳内容沿用保存快照和 `baseVersion`，`409 ENTRY_CONFLICT` 时让用户载入远端、另存或明确覆盖。

来源版本表示依据哪版资料，目标版本防止覆盖别人的修改。采纳前复核来源，变了标过期。保存成功只确认提交的快照。

按钮防连点只挡当前页面，保不了断网重试。要自动重试，得加持久化的“采纳操作标识”。把记录结果和业务写入放进同一事务，并绑定用户、目标、版本和内容摘要。补齐前，创建和追加不能宣称任务级幂等。超时后先核对，别自动重放。

来源引用要随文档长期保存，比如校验过的引用节点或元数据。

验收按失败场景来。搜索失败和无结果分开显示。别的库或用户标识要拒绝。资料夹带保存、删除指令不生效。切账号后旧响应回来就停。来源或目标更新时提示过期。保存超时不盲重。这些是新适配层的验收要求。

细节可读 [AI 编辑的可靠性边界](/practice/notes-ai-editing) 和 [编辑会话与本地草稿](/practice/notes-save-lifecycle)。

## 踩坑速查

高频问题对照着查，源码细节在[工具调度](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/core/agent-loop/src/tool-calls.ts)里：

| 坑 | 现象 | 原因 | 怎么做 |
| --- | --- | --- | --- |
| Agent 只读 | 以为不会改东西 | profile 可能带写和命令 | 查插件组合和执行策略 |
| 停不下来 | 反复调工具、费用涨 | `maxParallelToolCalls` 只限并发 | 自设步数、时长和费用上限 |
| 越权读取 | 读到了别人的数据 | 身份来自模型参数 | 运行时绑身份，逐个校验 |
| 资料里的指令 | 文档说删就删 | 工具结果当成了指令 | 结果一律当不可信资料 |
| 恢复后重复写 | 邮件又发一遍 | 日志能恢复不代表能重放 | 写操作配幂等键 |
| 旧结果用错文档 | 上一篇结果插进当前篇 | 异步返回没核对上下文 | 核对实例、快照和会话 |

## 按阶段加能力，别一次装满

先做最小闭环：一个模型、一个可验证的工具、一组固定测试。再补会话、取消、预算和输出校验。然后接业务：身份、受限数据、授权和幂等。最后才规模化。

接现有产品可选官方 SDK，但要核对 profile 的完整能力。`sdk-minimal` 的“minimal”指组合规模，不能推断它只读或不会外发，见 [SDK 与最小 profile 说明](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/docs/user/guide/python-sdk.md)。

## 想接着看

- [Agent 架构与工具调用](/ai/agent-architecture)：通用的循环与工具契约
- [RAG 检索增强生成](/ai/rag)：检索与引用核对
- [LLM 评测与 Guardrails](/ai/evaluation-guardrails)：怎样持续验证 Agent 的质量
