---
title: AI 应用开发：从 LLM 基础到 Agent 实战
description: 大模型怎么用进产品：怎么生成内容、为什么记不住上一句、怎么检索自己的资料、Agent 怎么干活，还有评测和安全。
---

# AI 应用开发：从 LLM 基础到 Agent 实战

这个栏目写给想把大语言模型（LLM）用进自己产品的开发者。不追最新的模型名字，讲的是换了模型也还成立的事：它怎么工作、擅长什么、怎样让它稳定完成任务、怎样不让它闯祸。

## 先认识几个词

| 词 | 一句话 |
| --- | --- |
| LLM | 根据前文猜下一个 Token 的模型，像能力很强的输入法联想 |
| Token | 模型处理文本的最小单位，计费和长度限制都按它算，不等于字数 |
| 上下文窗口 | 模型一次能看到的全部内容上限，包括指令、历史对话和资料 |
| Prompt | 你交给模型的任务说明。写得越清楚，它猜得越少 |
| 幻觉 | 模型说得像模像样，其实没依据甚至是错的 |
| RAG | 先从你的资料库里找到相关内容，再让模型照着这些内容回答 |
| 工具调用 | 模型不直接做事，它说“帮我调这个函数”，由你的程序去执行 |
| Agent | 让模型循环“想一步、调工具、看结果、再决定下一步”，直到完成任务 |
| Harness | 包在模型外面的那层程序：工具、权限、状态、上下文和安全边界 |
| Guardrails | 在输入和输出两头加检查，拦住不合规、不安全的内容 |

## 第一次来，按这个顺序读

1. [LLM 基础](/ai/llm-basics)：模型怎么生成内容，边界在哪里。
2. [Prompt 工程实践](/ai/prompt-engineering)：写出稳定、好解析的提示词。
3. [Agent 架构与工具调用](/ai/agent-architecture)：理解“模型提议、程序执行”这个循环。
4. [Agent 开发实战](/ai/agent-development)：从一个最小工具开始，做出能检索笔记、预览并可靠保存的 Agent。
5. [LLM 评测与 Guardrails](/ai/evaluation-guardrails) 和 [LLM 应用安全](/ai/security)：让它上线之后依然可控。

想继续看完整运行时的实现，读 [Lacus 源码分析与 Agent 运行时设计](/ai/lacus-agent-runtime)：事件记录、工具执行、会话分支和恢复机制怎么配合。

## 三个真实项目

这三篇来自本地知识助手和周报草稿工具，都按“读取依据、人工核对、交付结果”这条线写。讲的是现在的实现能做什么、边界在哪，示例用通用结构和虚构数据。

- [本地知识 Agent 的受限检索与来源核对](/ai/local-knowledge-agent)：任务范围怎么固定，搜索和阅读怎么分开，引用怎么对上实际读过的那一版。
- [AI 草稿保存的幂等与版本校验](/ai/agent-draft-adoption)：重复提交、资料过期、追加冲突和断网怎么处理，预览和写入的边界在哪。
- [周报 Agent 的规则降级与草稿交付](/ai/weekly-report-workflow)：模型挂了、素材缺了，怎么交一份规则草稿；字段校验、事实核对、保存和通知怎么分层。

选哪篇看场景。要模型根据结果决定下一步，先读知识助手。步骤已经固定，先读周报工作流。要让 AI 生成的东西写进业务数据，先读草稿保存。

## 按问题找文章

| 你遇到的事 | 去读 |
| --- | --- |
| 模型“忘了”前面说过的话，对话一长就跑题 | [LLM 基础](/ai/llm-basics) |
| 让模型返回 JSON，偶尔解析失败 | [Prompt 工程实践](/ai/prompt-engineering) |
| 想让模型根据公司文档、个人笔记回答问题 | [RAG 检索增强生成](/ai/rag) |
| 想让模型查数据、改文件、执行操作 | [Agent 架构与工具调用](/ai/agent-architecture)、[Agent 开发实战](/ai/agent-development) |
| 引用看起来像真的，却不知道模型到底读了哪份资料 | [本地知识 Agent 与来源核对](/ai/local-knowledge-agent) |
| 草稿保存时重复追加，或者覆盖了别人刚改的内容 | [AI 草稿保存与版本校验](/ai/agent-draft-adoption) |
| 周报生成依赖模型，模型挂了就交不出东西 | [周报 Agent 与规则降级](/ai/weekly-report-workflow) |
| 调用费用太高，或者不知道选哪个模型 | [LLM 多模型选型与成本控制](/ai/model-selection) |
| 改了提示词，不知道效果是变好还是变坏 | [LLM 评测与 Guardrails](/ai/evaluation-guardrails) |
| 担心用户通过输入“骗”模型做坏事 | [LLM 应用安全](/ai/security) |
| 要处理图片、截图、发票、语音 | [多模态应用入门](/ai/multimodal) |
| 用 AI 写代码，总觉得不太可靠 | [AI 辅助编码工作流](/ai/ai-coding-workflow) |
| 用户不信任、也不会用 AI 生成的结果 | [AI 产品设计边界](/ai/product-design) |
| 想了解成熟 Agent 工具在工程上怎么设计 | [ZCode 与 DeepSeek Harness](/ai/zcode-vs-deepseek-harness) |
| Agent 要并行、取消、重载和恢复，状态不知道该放哪 | [Lacus 与 Agent 运行时设计](/ai/lacus-agent-runtime) |

如果你在做编辑器或知识库，还可以接着读真实工程实践里的 [AI 编辑的可靠性边界](/practice/notes-ai-editing) 和 [编辑会话与本地草稿](/practice/notes-save-lifecycle)。
