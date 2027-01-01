[English](README.md) | [中文](README.zh-CN.md)

> 🧪 **实验性伦理源码软件 — 请以深切的关怀与责任使用**
>
> Harmony 扩展基于 [Hippocratic License 3.0](LICENSE)（伦理源码许可，按**“现状（AS IS）”**提供，不附带任何担保）处于早期活跃开发阶段。各项功能——尤其是协奏群（Swarm）、深度协奏群（DeepSwarm）、协奏模式（Orchestration）、舰队模式（Fleet Mode）和翻译功能——均属实验性质，可能同时通过多个第三方 AI 服务商产生**显著且不可预测的 API 费用**。
>
> **用户计费与服务商条款责任声明：** Harmony 使用**您自己配置**的 API 凭证发起调用。所有 API 费用均由您直接向服务商支付，您对自己的账户、密钥、配额、账单支出及遵守各服务商服务条款承担全部责任。Harmony 内显示的所有令牌计数、`~est.` 金额与缓存指标均为**本地工程估算参考**——绝非正式账单、报价或硬性消费封顶。**上下文护盾（Context Shield）**仅在本地优化发送的提示词上下文，无法暂停、封顶或控制上游服务商的实际扣费。使用前请务必在各服务商官方计费控制台配置硬性预算限额与告警，并通读本 README。

# Harmony 扩展（The Harmony Extension）

Harmony 是 VS Code/Cursor 扩展，提供 `@harmony` 聊天、工作区工具、服务商路由、协奏群规划、记忆、发布凭证以及可选的本地/原生界面。完整产品名称为 The Harmony Extension；日常命令和讨论使用 Harmony。

## 功能概述

- 添加原生 `@harmony` 聊天参与者和 Harmony 侧边栏控件。
- 支持 VS Code LM 以及通过显式 Secret Storage 密钥的直接服务商路由。
- 提供受保护的工作区工具、协奏群规划、记忆、凭证和原生界面诊断。
- 高风险权限类别保持隔离：源码写入、终端命令、服务商调用、git 变更、包安装、编辑器重载和聊天删除各自独立。

## ✨ Harmony 的特色能力

Harmony 融合了面向人机协同编程的工作流原语。每一项都只需向下滚动即可跳转查看。

| 特色能力 | 为何重要 |
|:---|:---|
| 🚀 [舰队模式与三席协同架构](#fleet-mode) | 协同调度**总指挥**（唯一写入权限）、**总编排**（只读仓库影响分析）与 **8 类专业协作者角色**，默认经上下文护盾分流执行。 |
| 🖥️ [独立主权桌面 Studio 与 Harmony Chat](#sovereign-studio) | 在 VS Code 内或零账号同步的原生 Tauri 2 桌面窗口（`:8789`）运行全部 201 个工具——无浏览器账号自动登录，零遥测。 |
| 🔮 [棱镜圣殿（Prism Sanctuary）](#prism-sanctuary) | 支持严格上下文隔离的可复用专业角色（`Prisms`），确保专项指令绝不串入日常工作区记忆。 |
| 🛡️ [上下文护盾（Context Shield）](#context-shield) | 前缀逐字节锁定提升 KV 缓存复用、同文件覆盖读取自动去重及协作者分流路由 *（仅本地提示词优化，绝非消费封顶）*。 |
| 🌗 [双透镜认知叠加（Dual-Lens）](#dual-lens) | 受神经多样性双焦点认知启发，将“全方位场域雷达”与“取证级确定性晶体”不变量深度结合。 |
| 📥 [密语模式](#whisper-mode) | 在 Harmony **执行过程中**给它发消息——无需打开聊天或重新开始。一条单向异步的人→AI 旁路通道。 |
| 🎭 [音乐会大厅](#concert-hall) | 重启后依然保留的多智能体协作空间——AI 推理的活生生、可审查的书面记录。 |
| 🎯 [心流模式](#flow-state-mode) | 自动推进到下一个自然步骤，并始终询问接下来做什么——专为神经多样性用户设计。 |
| 🌊 [丝滑心流与回合撤销胶囊](#smooth-flow) | 在 Harmony Chat 与独立桌面 Studio（`:8789`）提供三区可逆自治——编辑前自动创建工作区快照并支持一键 `↩ Undo Turn`，同时对高爆炸半径操作硬性拦截确认。 |
| 🔗 [跨聊天连续性](#cross-chat-continuity) | 在 Copilot、Harmony、Gemini 和终端之间保持同一条上下文线索——从哪里停下就从哪里继续。 |
| 🛡️ [可逆操作账本](#effect-ledger) | 每一次已追踪的变更都被记录并可回滚——撤销文件写入、停止已启动的进程、从中断中恢复。 |
| 🛡️ [自愈引擎](#self-healing-harness) | 带编辑前检查点快照的 SHA256 校验编辑——校验未通过时可从快照回滚。 |
| 🧠 [HarmonyHub](#harmonyhub) | 本地优先的主权记忆——记忆索引保存在您自己的机器上。 |
| 🌐 [翻译中心](#translation-hub) | 多模型共识的英中互译，防范单一模型出错——专为技术标准文档设计。 |
| 🌸 [CareBloom](#carebloom) | 自我改进的工具使用，本地学习且零额外 API 调用 *（默认关闭）*。 |
| 🎨 [创作工具](#creative-tools) | 通过本地创作后端进行图像生成、画布编辑和视频生成。 |
| 🔤 [中英文界面切换](#zh-localization) | 完整双语界面、650+ 条翻译字符串和中文 README——可从侧边栏即时切换。 |

## 架构

```
┌─────────────────────────────────────────────────┐
│  VS Code / Cursor                               │
│  ┌───────────┐  ┌──────────┐  ┌──────────────┐  │
│  │ @harmony  │  │  侧边栏   │  │  200+ 工具   │  │
│  │   聊天     │  │  控制面板│  │ (基元工具、   │  │
│  │ 参与者     │  │  & 面板  │  │ 协奏群、git、 │  │
│  │           │  │          │  │ 浏览器等)     │  │
│  └───────────┘  └──────────┘  └──────┬───────┘  │
│                                     │           │
│         ┌───────────────────────────┘           │
│         ▼                                       │
│  ┌──────────────────────────┐                   │
│  │     服务商路由器          │                   │
│  │   DeepSeek · Qwen ·      │                   │
│  │   Gemini · Claude ·      │                   │
│  │   OpenAI · Moonshot ·    │                   │
│  │   Kimi Code ·            │                   │
│  │   OpenRouter · Tencent · │                   │
│  │   Zhipu · Zhipu Coding · │                   │
│  │   豆包 · 阶跃星辰         │                   │
│  └──────────┬───────────────┘                   │
└─────────────┼───────────────────────────────────┘
              │ 可选本地主机桥接
┌─────────────▼───────────────────────────────────┐
│  Harmony CLI / 原生后端                          │
│  默认：http://127.0.0.1:8788                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │ 协奏群    │  │ 记忆与   │  │   自愈引擎    │   │
│  │ 基元工具  │  │  账本    │  │              │   │
│  └──────────┘  └──────────┘  └──────────────┘   │
└─────────────────────────────────────────────────┘
```

聊天界面、侧边栏、200+ 个工具和 65 个命令均在 VS Code 内部运行。15 个协奏群基元工具（收敛、记忆、推理、规划、技能）构成认知基础。AI 模型调用通过 Harmony 自有的服务商层路由到外部 API，使用您自己的 API 密钥。

### 服务商访问 — Harmony 的独特之处

Harmony 通过您自己的 API 密钥将您连接到多样化的 AI 服务商——包括通常无法通过标准 VS Code Copilot 访问的服务商：

| 能力 | 详情 |
|:---|:---|
| **更广泛的服务商覆盖** | DeepSeek、Moonshot/Kimi、Kimi Code、阿里巴巴/Qwen、智谱/GLM、智谱编码计划（Zhipu Coding Plan）、腾讯、字节跳动/豆包和阶跃星辰——以及 Gemini、OpenAI、OpenRouter 和 Anthropic/Claude——全部在一个扩展中 |
| **您的密钥，您的选择** | 您决定配置哪些服务商。没有 API 密钥就不会向该服务商发起**模型**调用——但这**不是**完全离线的模式。参见下文“无需 API 密钥的网络活动”。按需逐步添加服务商。 |
| **Copilot 协同** | 日常编码使用 VS Code Copilot，而 Harmony 处理协奏、多模型共识和文档翻译 |
| **主权本地模型（`127.0.0.1`）** | 通过 `provider: 'local'` 直连本机 OpenAI 兼容推理服务（Ollama、LM Studio、vLLM 等 `127.0.0.1` 端点），支持流式输出与工具调用，无需云端 API 密钥 |

本地/原生后端是可选的，且始终保持本地主机优先。

### 多密钥槽位架构

每个 AI 服务商支持最多 **4 个 API 密钥槽位**，允许在同一服务商内为不同目的使用不同的密钥：

| 槽位 | 索引 | 用途 |
|:---|:---:|:---|
| **聊天** `[C]` | 0 | 主要聊天、模型发现和 @harmony 对话 |
| **智能体** `[A]` | 1 | 协奏群规划、工作者子任务和多智能体协调 |
| **外部** `[E]` | 2 | 工具执行、外部集成和 API 调用 |
| **视觉** `[V]` | 3 | 图像分析、截图解读和视觉模型路由 |

Harmony 侧边栏在每个服务商旁边显示 `[C]` `[A]` `[E]` `[V]` 槽位标签。绿色标签表示该槽位已配置密钥；灰色标签表示尚未设置。点击任意标签可设置或更改该槽位的密钥。

**旧版密钥迁移：** 若您之前为某服务商配置了单一 API 密钥，Harmony 在首次启动时自动将其迁移至槽位 0（聊天）。无需手动重新配置——您现有的密钥继续有效。

## v0.4.24 更新内容（含 v0.4.18–v0.4.23 累积演进）

*v0.4.24 新增 Harmony Ask 的温和缓存温度胶囊、面板内舰队开关与 Studio WCAG 2.2 AA 无障碍控件增强，并汇聚主权丝滑心流模式（`guided` · `balanced` · `smooth`）与一键回合撤销胶囊（Turn Undo Capsules）、DeepSeek `12/25` 视觉文搜图/图搜图 API（`text_to_image` / `image_to_image`）及 `10,000` 字符检索上限、Google Gemini Helium（`gemini-helium`）与 2026 年 12 月多服务商模型矩阵更新、统一回合引擎 `HarmonyTurnEngine`（含 `127.0.0.1` 主权本地模型流式推理与双端口平滑排空切换）、新机快速向导、`SKILL.md` 与 `@harmony` 清单守卫，以及支持原子连续性写入的休眠/重载聊天截断自动恢复卡片。*

- **✨ Harmony Ask 温和缓存温度胶囊与舰队开关（`askView.ts`）**——不附带任何截止时间的提示词缓存温度指示器：点击可循环切换**已用时间 → 温度窗口 → 精简**（`☕` 5 分钟保温、`☕` 1 小时保温，超时后归于 `🍃 慢慢来`），按面板记忆所选显示方式；旁边是 `🚀 舰队：开 / 关` 胶囊，可直接在提问面板切换 Conductor 舰队模式（以 `aria-pressed` 报告状态，并写入 `harmony.orchestrateMode.fleetEnabled`）。
- **♿ 主权桌面 Studio 与开发者面板无障碍增强（`standaloneServer.ts`）**——为全部 20 个输入框、下拉选择器与多行文本框补齐显式 `aria-label` 无障碍标签，并为所有胶囊按钮、复制按钮与折叠摘要统一提供符合 WCAG 2.2 AA 的 `24×24 px` 最小点击热区。
- **🌊 主权丝滑心流模式与一键 `↩ Undo Turn` 撤销胶囊（`turnUndoCapsule.ts`、`/smooth`）**——在 Harmony Chat（`harmony.chatPanel`）、独立桌面 Studio（`:8789`）、侧边栏与 `/smooth` 之间共享统一体验档位（`🛡️ Guided`、`⚖️ Balanced`、`🌊 Smooth Flow`）。采用**三区风险包络**：绿/黄区工作区内源码编辑与白名单本地校验脚本在首次写入前自动记录 SHA-256 校验快照胶囊（`.harmony/snapshots/capsules/`，可通过回合回执上的 `↩ Undo Turn` 一键还原）后无弹窗顺畅运行；红区高爆炸半径操作（`git push/reset/clean`、`rm -rf`、`.env*` 与密钥文件、`.git/hooks/*`、`.vscode/*`、符号链接/目录联接及工作区外路径）严格默认拦截并等待人工确认。回合流式执行期间，在输入框按 `Enter` 可直接注入实时中途密语（Mid-Turn Whisper）引导方向而无需中断任务。
- **🔎 DeepSeek `12/25` 视觉文搜图与以图搜图 + `10K` 检索词上限（`webSearchCore.ts`）**——为 `harmony_web_search` 新增 `search_type: 'text' | 'text_to_image' | 'image_to_image'`，支持通过 `image_url` 或经路径包含/符号链接/隐藏文件安全校验的工作区本地图片（`image_path`）及可选归一化 `[0, 1]` 局部裁剪区域（`image_region`）进行相似图片检索；将 `/v1/tools/search` 的 `query` / `ori_question` 上限从 `128` 提升至 **`10,000` 个 Unicode 字符**，并补齐原生 `after:YYYY-MM-DD` 时效过滤、`authority` / `rerank_score` / `published` 引用元数据及文件修改时间缓存隔离。
- **⚡ Google Gemini Helium（`gemini-helium`）与 2026 年 12 月多服务商模型更新**——为无版本号的 `gemini-helium` 接通原生 `GenerateContent` 流式路由与全部 5 档思考级别（`minimal`..`xhigh`，在上下文护盾机械工具跟进步骤可自动下调至 `minimal`），为图像生成加入 `gemini-nano-banana-3`，在保留 `gemini-4-argon` 供 Vertex AI 与既有项目下拉选择的同时将新配置默认前沿模型设为 `gemini-4-carbon`，默认启用 `deepseek-flash`（`DeepSeek-V4.1-Flash-1214`）原生多模态视觉，并同步更新 Anthropic（`claude-fable-5-2`、`claude-mythos-5-2`、`claude-opus-5-6`、`claude-sonnet-5-6`、`claude-haiku-5-5`）、OpenAI（`gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna`）、阿里云千问（`qwen4-max`、`qwen3.8-flash`、`qwen4-35b-a3b`）、Moonshot（`kimi-k3.1-pro`、`kimi-k3.2-flash`）、腾讯混元（`hy4.1-flash`）、OpenRouter 与智谱（`glm-5.4`）模型列表及各自适应思考/采样参数保护。*（各模型可用性与计费规则因账号及区域而异，请以服务商官方控制台为准。）*
- **🔄 统一回合引擎 `HarmonyTurnEngine`、主权本地模型（`127.0.0.1`）与休眠/重载气泡截断恢复（`turnEngine.ts`、`continuity.ts`）**——统一确定性 KV 缓存工具 Schema 排序、只读工具并行执行、主权本地模型（`provider: 'local'`）回环 SSE 工具流式调用以及 `:8789` / `:8790` 双槽位平滑排空切换。新增跨启动运行中回合恢复（`recoverInterruptedInFlightTurn`）、系统锁屏/休眠导致 VS Code 历史记录漏存已完成回复气泡时的折叠恢复卡片（`📜 Recovered previous turn response` / `claimCutoffCompletedTurnForUi`）、`patch-safe` 落盘校验后自动将 `.harmony/current-task.json` 更新为 `completed`、针对冻结宿主流的影子目标 `ChatResponseStream` 代理包装、新机快速配置向导，以及 `harmony_self_diagnose` 中的 `@harmony` 清单与 `SKILL.md` YAML 前置元数据体检。

完整说明：[release-notes-v0.4.24.zh.md](release-notes-v0.4.24.zh.md)

## v0.4.17 更新内容

*v0.4.17 推出舰队模式（Fleet Mode）三席协同架构与支持固定的快捷跳转中枢；实现 Harmony Chat（VS Code Webview）与零账号同步的独立原生桌面 Studio（`:8789`）及棱镜圣殿（Prism Sanctuary）全面对齐；完整集齐 Gemini 4 系列模型（`gemini-4-argon`、`gemini-4-carbon`、`gemini-4-neon`、`gemini-4-hydrogen`）并提供本地服务账号 / ADC / OAuth 凭证支持与三层 VPN/大工具流韧性恢复；加入渲染进程内存护盾 v3（Renderer Memory Shield v3）；并打通 7 项跨原语验证与记忆闭环。*

- **🚀 舰队模式（Fleet Mode）、专业协作者角色与快捷跳转中枢（`harmony.orchestrateMode.fleetEnabled`）**——协同调度 **席位 1：总指挥（Conductor）**（负责规划、综合、提问确认点及唯一文件/终端写入权限）、**席位 2：总编排（Orchestrator）**（只读长上下文仓库影响分析）与 **席位 3：并行协作者舰队（Collaborator Fleet）**（`scout`、`researcher`、`planner`、`implementer`、`verifier`、`critic`、`cost_sentinel`、`hard_reasoner`），默认经上下文护盾分流路由执行，并支持隔离的 `git worktree` 沙箱与独立 Critic + Verifier 联合评审。新增支持吸顶固定的**快捷跳转中枢**（`🌟 前沿主模型`、`⚡ 协奏与舰队`、`🛡️ 上下文护盾与分流`、`📥 悄悄话信箱`、`🧭 路由与密钥`、`📋 计划与用量`、`🧠 主权中枢`）。
- **✨ Harmony Chat（VS Code Webview）与独立原生桌面 Studio（`:8789`）全面对齐**——在 VS Code 内（右侧副边栏或分屏标签页）及零账号同步的原生 Tauri 2 桌面壳（`harmony-native-control --studio` / `harmony desktop` / MCP `/api/mcp`）共享全部 **201 个注册工具**。现已完整支持内联心流交互提问卡片 `harmony_ask_question`（`explore` / `decide` 模式、`thought` 思考框、多选、`readyCheckbox` 及 `.harmony/ask-answers/` 留档）、跨界面会话连续性（`/save`、`/resume`、`/clear` 与 `_autosave` 自动恢复）、严格上下文隔离的 **🔮 棱镜圣殿（Prism Sanctuary，`prismSanctuary.ts`）**、逐次渲染加密 Nonce CSP、窄侧边栏自适应不裁切工具栏，以及完整多主题色彩适配。
- **🌟 完整 Gemini 4 家族（`gemini-4-argon`、`gemini-4-carbon`、`gemini-4-neon`、`gemini-4-hydrogen`）与本地凭证存储**——在所有模型选择器、视觉模型选择器与原生 `GenerateContent` 路由中新增帕累托前沿模型 `gemini-4-neon`（`1M` 上下文窗口上限、`64K` 单步前台输出上限、自动 `MINIMAL → LOW` 思考级别钳制；具体配额与行为以上游服务商最新文档为准），与 `gemini-4-carbon`、`gemini-4-argon` 及高速 `gemini-4-hydrogen` 协同工作。支持操作系统权限隔离的本地服务账号 JSON 凭证存储（`vertexAuth.ts`）、专属虚拟机端点显式开启开关（`allowDedicatedVmEndpoints` 默认关闭）、VPN 隧道内 `15s` TCP `SO_KEEPALIVE` 探测、`300s`（5 分钟）大体积 `functionCall` 缓冲流超时下限（含重试自动递增）以及零副作用的 `25s` 界面进度心跳（`vpnResilientTransport.ts`、`geminiNativeStreaming.ts`）。
- **🛡️ 渲染进程内存护盾 v3（`rendererShield.ts`）**——通过精简 `<512 B` `ChatResult.metadata` 元数据、只读与舰队工具大体积载荷保留在扩展宿主进程（`.harmony/fleet/`）、有界环形缓冲日志通道、`~25 fps`（`40 ms`）SSE 流式合并渲染、已完成待办事项可逆归档至 `.harmony/todos-archive.json`（`todoStore.ts`）以及 Studio 实时 DOM `80` 条消息上限减轻渲染进程内存压力。
- **双透镜认知叠加、DeepSeek 原生网页搜索及声明式治理原语**——新增 `harmony_dual_lens` / `harmony_audhd_lens`（受神经多样性双焦点认知优势启发，融合“全方位场域雷达”与“取证级确定性晶体”），将 DeepSeek 官方网页搜索与抓取 API（`/v1/tools/search` 与 `/v1/tools/fetch`）接入 `harmony_web_search` 与 `harmony_fetch_url`，并新增声明式治理原语（`harmony_rule_matrix_eval`、`harmony_architecture_risk_audit` 与 `harmony_policy_gate_check`）。
- **7 项跨原语验证与记忆闭环**——涵盖携带证明的补丁见证（`citationRecord.ts` + `decisionLog.ts`）、反事实影子工作树与 `Kairos` 经验仲裁（`temporalBranch.ts` + `convergenceArbiter.ts`）、闭环认知校准（`uncertaintyFabric.ts`）、见证门控 `Rigor` 验证（`thoughtGraph.ts`）、全息工作记忆摘要与中日韩感知令牌校准（`inTurnCompaction.ts` + `costTracker.ts`）、自主抗体结晶器（`careBloom.ts`）以及两阶段顾问 / 反向耳语（`whisperInbox.ts`）。
- **🛡️ 上下文护盾与用户计费责任声明（`harmony.costShield.mode`、`harmony.costShield.workerRoute`）**——在多跳智能体轮次间保持系统提示词与工具 Schema 前缀逐字节锁定、自动去重同文件覆盖读取，并在机械步骤自适应下调思考消耗。*重要计费责任说明：API 费用由您的云服务商直接收取，而非 Harmony。应用内显示的令牌数与 `~est.` 金额仅为本地静态费率表的非官方近似估算，并非账单，无法实时反映服务商调价、长上下文分段计费、思考令牌、重试/回退、临时缓存预授权冻结或税费。上下文护盾仅优化本地提示词与分流路由，**并非**硬性消费封顶。请务必直接登录您的官方服务商计费控制台（Google Cloud Billing / AI Studio、DeepSeek、Anthropic、OpenAI 等）核实真实账单并设置硬性预算告警。*
- **17 服务商健康度平局排序修复**——`rankProviders`（`providerHealth.ts`）的 `prefOrder` 现已覆盖全部 17 个服务商 ID，避免未列出的服务商在首次安装时以 `-1` 排在 `deepseek` 之前。

完整说明：[release-notes-v0.4.17.md](release-notes-v0.4.17.md)

## v0.4.16 更新内容

*v0.4.16 新增 Gemini 4 Argon 前沿模型，让 DeepSeek 原生选择器模型真正具备智能体工具调用能力，在协作 Agents 与 Swarm 选择器中加入 DeepSeek Coding / Flash (V4.1)，提升长对话稳定性，并如实说明 Harmony 的网络行为与能力。*

- **Gemini 4 Argon**（`gemini-4-argon`）——Gemini 选择器中的前沿选项，映射到 premium 层级，与其他 2.5+ 模型采用相同的思考规则并走原生路径。使用前会触发 premium 费用确认。
- **原生 DeepSeek 选择器支持工具调用**——发送 `options.tools`，重新组装流式返回的 `delta.tool_calls` 片段（即使服务端省略 `index`），并回传 `LanguageModelToolCallPart`，使 Agent 模式真正调用工具。组装逻辑位于独立且带单元测试的模块中。
- **Agents 与 Swarm 选择器支持 DeepSeek Coding / Flash (V4.1)**——`deepseek-flash`（V4.1）现可在协作 Agents 选择器、Swarm 默认设置与 DeepSwarm 侧边栏下拉菜单中直接作为编程选项使用，并作为 DeepSeek 在 `coding`、`light` 与 `mid` 层级的默认模型。
- **会话中途耳语不再破坏工具回合**——工具结果在同一回合内先于待处理耳语推送，避免 OpenAI 兼容服务端因消息顺序返回 `HTTP 400`。
- **如实的重试报告与账本可见性**——无工具回退重试按实际状态与服务端原因报告，并在用量账本中记录 `toolsDroppedForRetry` 与 `degradationReason`。
- **费用由您自行核实**——模型描述不再显示固定的每令牌价格；premium 费用确认改为提示您查阅服务商的当前定价。
- **长对话稳定性**——当一轮对话超出上下文保护阈值时，单轮内上下文压缩会收缩最早的工具输出，不删除消息、不破坏工具调用配对。记忆健康提示现在分类准确，良性状态不再虚报问题。
- **IT/网络、WordPress/主机与云连接器工具及无头宿主适配层**——新增 `harmony_dns_ssl_probe`、`harmony_net_path_audit`、`harmony_wp_site_diagnostic`、`harmony_wp_rest_client` 与 `harmony_cloud_connector`（支持 Supabase、Cloudflare、Netlify、Firebase 与 Google Cloud API 启用状态检查），并加入 `vscodeHostShim.ts`，使全部 196 个注册工具也可在 VS Code 扩展宿主之外以无头模式执行。
- **OCR**——原生 OCR 辅助脚本现已随扩展发布，中英文文档均如实说明要求。
- **文档**——中英文 README 现在都明确说明哪些功能在本机运行、哪些需要联网，并附上无需 API 密钥即会联网的功能列表。

完整说明：[release-notes-v0.4.16.md](release-notes-v0.4.16.md)

## v0.4.15 更新内容

*v0.4.15 让枢纽的索引存储在重装后继续保留（自动且已记录的迁移，以及版本化、幂等的迁移账本）。该版本还新增来源与引用层（已签名、可验证的引用记录，无密钥的学术检索，以及访问诊断），并加入 DeepSeek Flash (V4.1) 作为默认直连路由、DeepSeek 视觉套件、DeepSeek 上限、全新的 `premium` 成本层级，以及更新后的 OpenAI/Claude 模型阵容。*

### 🧾 可验证引用

来源连同其检索时间与内容哈希被记录为签名且哈希链式的记录，使引用可以被验证而非仅被信任。活跃度检查会在之后重新访问被引用的 URL，并报告其内容是否依旧——未变、已改、已移动、已删除、被拦截或暂时错误。

### 🔍 学术检索

以 DOI 优先的无密钥解析查找一手来源，且没有任何单一服务商独占您的查询。

### 🛡️ 代理身份

加密的代理身份（RFC 9421 / Ed25519）让来源抓取器以加密签名验证自身身份。

### 🔎 访问诊断

当抓取失败时，Harmony 会说明原因——以及谁能修复——而非仅给出一个空泛的错误。

### ⚡ DeepSeek Flash（V4.1）

DeepSeek 最新的快速模型现已成为编码层级的默认直连路由，并在原生模型选择器中以 **DeepSeek Flash (V4.1)** 显示。此前的 `deepseek-v4-flash` 名称现解析至 V4.1 Flash，`.env` 别名 `flash`、`v4-flash`、`flash-4.1`、`v4.1-flash` 均指向该模型。

### 🧠 DeepSeek 视觉套件

DeepSeek V4 Flash Vision（实验性多模态）已注册为原生模型并接入视觉路由器——当 DeepSeek 作为您的视觉服务商时，`describeImagesViaDeepSeek()` 负责图像分析。`DEEPSEEK_VISION_API_KEY` 槽位与其他服务商的视觉密钥一样从 `.env` 导入。DeepSeek 视觉是**完整参与者**：可直接选择，并纳入视觉回退链——其顺序由您通过 `harmony.vision.fallbackOrder` 配置。

### 🪪 聊天图像模式 + 提示注入防护

当图像进入 DeepSeek 聊天时，消息内容类型扩展为可同时携带图像与文本，并在每个假设为字符串的位置加入遍历守卫。检索到的图像内容在送入模型前，会包裹在显式的**数据边界标记**（检索内容为数据而非指令）中——防范通过粘贴图像进行的提示注入。

### 🏷️ 新增 `premium` 层级 + OpenAI/Claude 刷新

在 heavy 之上新增 **premium** 成本层级，用于最昂贵的模型，并受与 premium 名称相同的成本守卫约束。OpenAI 与 Claude 注册表已刷新至当前阵容：

| 服务商 | premium | heavy | mid | light | coding |
|:--|:--|:--|:--|:--|:--|
| OpenAI | `gpt-6-astra` | `gpt-5.6-sol` | `gpt-5.6-terra` | `gpt-5.6-luna` | `gpt-5.6-sol` |
| Claude | `claude-fable-5-1` | `claude-opus-5` | `claude-sonnet-5` | `claude-haiku-4-5-20251001` | `claude-opus-5` |

> *关于模型 ID 的说明：* Harmony 的默认注册表同时包含已公开可用（GA）的模型标识以及前沿/预览/自定义网关模型标识（如 `gemini-4-argon`、`deepseek-flash`、`gpt-6-astra` 与 `claude-fable-5-1`）。任何层级或服务商的模型 ID 均可在 VS Code 设置（`harmony.<provider>.<tier>Model`）或 `.env` 中覆盖，以匹配您服务商账户或 OpenAI 兼容网关上实际启用的模型名称。

Claude 请求还获得了按模型的思考/温度处理（Fable 省略思考参数；5 系列使用自适应；Haiku 使用预算令牌；温度参数完全省略，与 Moonshot/Kimi 一致）。

### 🚦 来源活跃度检查不再标记红色叉

来源工作流的 `integration` 层级现在将其“世界变化”活跃度检查记录为警告而非失败——真实失败（编译、依赖）仍显示红色，但暂时的外部变化不再标记红色叉。

### 🛡️ 索引持久性——已保存的索引会被说明，绝不被静默丢弃

枢纽的已保存索引现在由一份伴随清单（`index-manifest.json`）描述，它与 `snapshot.bincode` 一同以原子方式写入，记录模型、维度、度量、分块器版本、代号（generation）、根目录/向量数量，以及快照字节的 SHA-256。

加载现在是显式且非破坏性的。`/status` 会报告以下五种状态之一，且每种状态都附带原因：

| 状态 | 含义 |
|:--|:--|
| `loaded` | 已保存的索引与其清单一致，已加载——无需重建 |
| `adopted` | 清单之前的快照经校验后被采纳，**无需重新索引** |
| `empty` | 尚未保存任何内容 |
| `incompatible` | 快照由不同的模型/维度/模式构建——**文件被保留，并报告原因** |
| `corrupt` | 字节反序列化失败，或校验和不匹配——**文件被保留以供取证** |

不匹配时不会删除任何文件；始终保留一个上一代快照（`snapshot.prev.bincode`）；当已保存的索引无法使用时，侧边栏会明确说明。

### ♻️ 可恢复索引——中断现在是暂停，而非重来

被中断的重建不再导致整次重建白费。已暂存的分块现在会**checkpoint 到磁盘**（`staging.bincode`，每 192 个分块以原子方式写入），重启后会从检查点**继续**，而不是从头开始：

- `/status` 会报告 `staging_root` + `staging_chunks`，待续的检查点绝不会成为谜团。
- 同一根目录的下一次索引**只嵌入剩余部分**（恢复以内容为键，因此文件遍历顺序变化也不会错位）。
- **完成**的重建会清除检查点；**失败**的重建会有意保留它。
- 损坏或不兼容的检查点会被**明确丢弃**，绝不盲目信任。

由于恢复路径可能*静默*损坏索引，本功能仅在具备证明 **`恢复 == 完整重建`** 的崩溃测试装置后才发布：

```
npm run check:durability              # 持久性不变式（不删除任何内容，所有状态均有说明）
npm run check:durability:resume       # 崩溃与恢复：重建中途强制终止 → 重启 → 恢复 == 完整重建
npm run check:durability:commit       # 两阶段提交：中断的提交易于恢复；真正的损坏仍会被捕获
npm run check:durability:incremental  # 增量 == 完整重建；无变化的重索引嵌入块数为零
npm run check:migrations              # 版本化存储迁移：幂等、经校验、有疑问即回滚
```

### ⚙️ 选择嵌入模型

`harmony.hub.embedModel` 选择本地嵌入模型：

| 取值 | 维度 | 权衡 |
|:--|:--|:--|
| `jina-code`（默认） | 768 | 代码检索质量最佳 |
| `fast` | 384 | 构建快数倍，但代码召回较弱 |

更改后现有索引将变为 `incompatible`——**会被保留，绝不删除**——需要重新索引一次。在枢纽下次启动时生效。

索引现在默认跳过生成/打包产物（lock 文件、`gen/`、`bin/`、压缩文件），可去除数百个近乎重复的分块。站点专属排除项保留在**本地叠加层**（`policy.local.json` 或 `HARMONY_EXCLUDES`）——私有名称绝不随二进制发布。

**仍待完成。** 除下文的状态／新鲜度／失败三条轴之外的更丰富遥测状态仍属未来工作。

### 🔒 单写锁、可自愈的中断提交与跨重装存活的索引

**单写者锁。** 守护进程会在加载模型、绑定端口**之前**，对 `<data_dir>/.harmonyhub.lock` 加建议性排他锁，并在整个生命周期内持有。同一数据目录上的第二个守护进程会**拒绝启动**（一行明确说明，非零退出），而不是损坏索引。没有 pidfile，也没有过期判断启发式——锁由操作系统释放，因此崩溃绝不会留下陈旧锁。`/status` 会报告 `writer_lock`。

**两阶段提交。** 清单会先以 `pending` 写入，发布快照后再写为 `complete`。因此中断的提交可在下次启动时**恢复**——依据保留的清单校验上一代完整快照并采用——而不是被判为 `corrupt`，后者过去会强制对健康索引进行完整重建。

**增量重索引。** 显式重索引不再遍历全部文件。逐文件指纹（大小、mtime、内容哈希）保存在清单中，因此未变化的文件会被沿用，只有变化的文件才重新嵌入，HNSW 图由保留下来的向量重建。无变化时的重索引嵌入**零**个分块，且结果已被证明与完整重建完全一致。仅因被锁定、不可读或写入一半而“看似消失”的文件，绝不会被视为已删除。

**内容才是权威，元数据只是优化。** 只有在依据内容时才声称 `fresh`，因此同时保持大小与 mtime 不变的编辑仍会被检测到。

### 📦 索引在重装后依然存活

索引存储过去位于扩展的 `globalStorage` 内，而 VS Code 在**卸载扩展时会删除该目录**——因此每次重装都会静默销毁索引并强制完整重建。现在默认位置改为与认证令牌同级的、各编辑器独立的稳定目录（`~/.harmony/hub-data/<editor>`）；已有存储会由**版本化迁移**搬运一次，并在 `~/.harmony/migrations.json` 中记录所做操作。每一步都是幂等的、与运行中的守护进程协调（绝不在活动进程之下改名存储）、在接受新位置前先校验，并在有任何疑问时回滚。

**新鲜度与状态是两条独立的轴。** `/status` 在 `index_state` **之外**单独报告 `index_freshness`（`fresh`／`unknown`／`stale`）；刷新失败会作为 `last_attempt` 报告在仍可检索的索引**旁边**，而不会取代它。在变更跟踪出现之前写入的清单会报告 `loaded` + `freshness: unknown`——既不会虚假声明，也不会强制重建。

## v0.4.14 更新内容

*v0.4.14 新增带管辖区分组的网络搜索、统一的工具结果上限与按模型自动上限、聊天回忆，并将工具总数提升至 185+。*

### 🔍 网络搜索——默认主权

`harmony_web_search` 运行三种模式——**resolve**（单引擎级联）、**corroborate**（跨索引一致/分歧；少于两个索引时报告）与 **federate**（免费无密钥开放端点：arXiv、Crossref、Wikipedia、Wayback）。无密钥**机构索引工具**（按需对您自行配置的仓库进行 OAI-PMH / 站点地图采集）支持一手来源检索，每个引擎都带**统一溯源标签**（索引、运营方、管辖区、检索类别）。

### 🎚️ 统一工具结果上限 + 按模型自动上限

所有工具现在遵循同一设置——`harmony.toolResultMaxChars`（默认 160,000）——每次调用即时读取，因此更改会立即生效。新增的 `harmony.toolResultAutoCap` 开关（默认开启）将单个结果限制在实时模型上下文窗口的约 40%（下限 1,000 字符），保护小上下文模型免于溢出，实际采用您的手动上限与自动上限中更严格者。

### 🧠 聊天回忆

`harmony_recall_chat` 将 Harmony 自身的聊天账本桥接到本地搜索索引中，使历史提示词/回复对可以像其他已索引语料一样被搜索和引用。

## v0.4.13 更新内容

*v0.4.13 新增 Gemini 3.8 Flash 支持，优化 `.env` 密钥导入的槽位区分，并澄清自愈设置说明。*

### ✨ Gemini 3.8 Flash

Gemini 3.8 Flash 现已加入模型注册表与视觉路由，与现有 Gemini 模型并列可选。

### 🔧 密钥导入优化

`.env` 导入现在会区分服务商变体槽位（例如 **智谱编程 Zhipu Coding** 与 **智谱 Zhipu**），使每个槽位正确导入各自的密钥。

### 🎛️ 自愈说明更清晰

**"从 .env 自愈密钥"** 设置现在说明了其好处：保持开启即可跳过手动导入——直接发送消息，Harmony 会自动从 `.env` 恢复密钥。

### 🧹 设置文本清理

修复了部分设置描述中出现的乱码（损坏的破折号与中文字符）。

## v0.4.12 更新内容

*VS Code 1.136 之后，部分已有服务商密钥可能被误判为缺失。v0.4.12 防止这些密钥被丢弃，扩展了 `.env` 导入覆盖，并新增可选的自愈设置。*

### 🛡️ 适配 VS Code 1.136 Secret Storage 变更

VS Code 1.136.0 改变了 `SecretStorage` 在密钥无法解密时的行为——可能返回"未设置"并丢弃该条目。Harmony 现在通过回退链解析每个服务商密钥：已保存密钥 → 早期版本存储的密钥 → 进程环境变量 → 工作区 `.env`。即使加密存储为空，当前会话仍可完成认证；缺钥提示也会明确说明实际检查了什么。

### 📥 扩展 `.env` 导入覆盖

**Harmony: Import Provider Keys From .env** 现在覆盖所有受支持的服务商，包括豆包（火山引擎）、BytePlus 和阶跃星辰。导入功能现会注明 **智谱编程（Zhipu Coding）** 与智谱共用相同的 `Z_*` 密钥字段，仅切换 API 端点，因此不再显示为缺失。扩展还内置了 `env.example` 模板，记录每个变量。

### 🎛️ 从 .env 自愈密钥（可选）

新增 **"从 .env 自愈密钥"** 侧边栏复选框（对应 `harmony.providers.selfHealFromEnv` 设置，默认关闭），控制是否将从 `.env` 恢复的密钥自动写回 Secret Storage。读取 `.env` 始终开启；将恢复的密钥写入操作系统钥匙串现在由您明确选择。

*v0.4.12 与 v0.4.11 保持相同的最低 VS Code 版本要求（`^1.95.0`）——1.136 的变更只影响较新编辑器，本版本在不提高要求的情况下处理了该问题。*

## v0.4.11 更新内容

*v0.4.11 是一个重要版本——自 v0.4.1 以来累计 44+ 个提交，涵盖可逆操作账本、Exoskeleton v2.0、新的字节跳动系服务商、Gemini 原生流式、DeepSeek 上下文缓存，以及长期积累的聊天可靠性修复。*

<a id="effect-ledger"></a>

### 🛡️ 可逆操作账本

所有变更操作——文件写入、终端命令、后台进程和密钥更改——现在都会在本地账本中记录可逆操作。Harmony 可回滚文件变更、停止已启动的进程，并在操作中断时恢复。操作前快照已去重、限制大小，并统一到同一代码路径。

### 🦾 Exoskeleton v2.0

六个新的子系统模块（阶段 0–5）构成 Exoskeleton v2.0 骨架，以四个原生工具形式暴露——`harmony_spine`、`harmony_oracle`、`harmony_guard` 和 `harmony_dispatch`——让协奏层可一次性完成规划、验证与分派。

### 🌏 BytePlus / 豆包 / 阶跃星辰 —— 正确的模型 ID

BytePlus（国际版）模型 ID 已修正为真实的 ModelArk `seed-*` ID（Seed 2.0 Pro / Lite / Mini / Code）。豆包、BytePlus 编码计划和阶跃星辰均新增了专门的**设置 API 密钥**命令。侧边栏**主模型**选择现在能正确路由到聊天——此前它会保存到未被使用的槽位。

### 🔍 模型发现持久化

**Harmony: Discover Models (live)** 现在会将服务商的确切模型列表写入本地文件，并提供复制/打开操作，让您锁定账户实际可达的模型 ID。

### 🧠 Gemini 原生流式与推理捕获

Gemini 请求现已使用原生 `generateContent` 流式路径，支持 `thought_signature` 保留和 `thinkingConfig` 配置。注册表新增 **Gemini 3.7 Flash** 与 **GLM 5.3**。

### 🇨🇳 Qwen 3.8 Max 与 Qwen 视觉升级

阿里巴巴/Qwen 现以 **Qwen 3.8 Max**（旗舰，文本+视觉）作为 heavy 层默认，**Qwen 3.7 Flash** 作为 light 层默认。Qwen 视觉从旧版 `qwen-vl-max` 升级为 **`qwen3.8-max`**（并提供 `qwen3.7-plus` 作为更便宜选项）。

### ⚡ 性能：DeepSeek 缓存 + 并行只读批量

DeepSeek 请求已按稳定前缀缓存排序——系统消息置前、确定性工具排序，并采用中段截断以保留稳定头部和最近尾部。独立的只读工具调用也会并行批量执行（提供 `harmony.parallelToolBatching` 逃生开关），缩短多工具轮次的耗时。

### 🤖 DeepSeek 原生模型选择器

Harmony 将 **DeepSeek V4 Flash**、**DeepSeek V4 Pro** 和 **DeepSeek V4 Flash Vision**（实验性多模态）注册为原生 VS Code 语言模型，安装本扩展的任何用户都会在 Copilot Chat 的模型选择器中看到它们——每位用户只需配置自己的 DeepSeek API 密钥。**注意：** 这些选择器条目是普通的 DeepSeek 聊天补全。完整的 `harmony_*` 工具循环通过 `@harmony` 走侧边栏 / 直连服务商路由，而非原生选择器。*（v0.4.16 已更新——原生选择器路径现在会转发工具，此说明不再适用。）*

### 🩺 Harmony: LM Check

运行命令面板中的 **Harmony: LM Check (DeepSeek Registry Diagnostic)**，即可查询与 Copilot Chat 选择器相同的模型注册表——显示 API 状态、Harmony 已注册的 DeepSeek 模型以及注册表中的模型总数。

### 🩹 聊天可靠性修复

- Hub 提示等待限时 30 秒——本地 Hub 变慢时不再拖住这一轮对话
- 流式响应空闲 120 秒后干净中止并给出明确错误，而不是无声挂起
- 续写请求每次重试都使用全新的 AbortController（中止控制器），修复工具调用后的 "fetch failed" 挂起
- 工具路由守卫现在会接受有实质内容的散文回答，而不是硬失败地毁掉一轮好对话

### 🛡️ Triple-Check 注册表同步

**Triple-Check** 审核现在会验证每个服务商的层级默认值是否存在于其模型注册表中，在错误模型调用发生前捕捉失同步的默认值。

### 🔧 修复

- 侧边栏主模型选择现在真正驱动聊天路由
- 修复了侧边栏下拉框与聊天标签可能显示不同 DeepSeek 模型的失同步问题（单一权威来源）
- 为豆包 / BytePlus / 阶跃星辰 / 智谱编码补充了 consult-model 分派分支
- 只读门控不再对仅提及 "read-only" 的长消息误触发
- 创意工具全面本地化（英文 + 中文）
- 快照大小限制可配置（`harmony.snapshotMaxBytes`）
- 协奏模式提示文本已修正（它从未阻止写入）

## ⚠️ 使用 Harmony 前须知

Harmony 是**多服务商 AI 协奏工具**。每个调用 AI 模型的功能——聊天、协奏群规划、翻译、协奏、深度分析——都可能触发**一次或多次付费 API 调用**，跨越您已配置的服务商。这是设计使然：Harmony 的力量来自于并行咨询多个模型、交叉验证结果并建立共识。这种力量有其成本。

### 使用任何功能前需要了解的事项

| 原则 | 为何重要 |
|:---|:---|
| **您掌控密钥** | 只有您添加了某个服务商的 API 密钥后，Harmony 才会直连调用该服务商。**默认路由使用 VS Code 自带的语言模型**（例如 Copilot），无需 Harmony 密钥。一次添加一个密钥，每个都先测试再加下一个。 |
| **多服务商 = 倍增成本** | 协奏群、深度协奏群、协奏模式和翻译每次操作调用多个模型。单次"翻译此文档"请求可能触发数十次 API 调用。 |
| **防护措施是尽力而为，非保证** | Harmony 包含费用防护以帮助管理支出，但服务商定价可能无预警变动，提示词大小各异，缓存行为因服务商而异。没有任何自动上限是万无一失的。 |
| **您对自己的 API 账单负责** | 定期查看您的服务商账单仪表盘。Harmony 无法预测、限制或退换服务商费用。 |
| **不确定就不要用** | 若您不完全理解某项功能的作用、它调用哪些服务商或可能产生什么费用——**请勿使用该功能。** 配置任何不确定的内容前，请联系 Harmony 社区或仓库维护者。 |
| **不确定就放弃** | 比起不理解后果就使用某项功能，走开总是更安全。没有任何功能值得意外的 API 账单。 |

### 无需 API 密钥的网络活动

Harmony 以您自己的 API 密钥为核心，但有几项功能在您添加任何密钥之前就会发起外部网络请求：

| 功能 | 联网做什么 | 如何关闭 |
|:---|:---|:---|
| **通过 VS Code 语言模型聊天**（默认路由） | 将您的消息发送到您在 VS Code 中选择的模型（例如 Copilot），受该服务条款约束 | 在 `harmony.modelProvider` 中选择您已配置的服务商 |
| **启动网络检查** | 查询服务商与 Copilot 域名（仅 DNS）以检测本机重定向 | `harmony.networkCheckOnStartup` → 关闭（默认**开启**） |
| **网页搜索 / 页面抓取** | 获取您或工具指定的页面 | 仅在您选择使用时 |
| **浏览器工具** | 打开您指定的网址；首次使用时下载 Playwright 与 Chromium 浏览器 | 仅在您选择使用时 |
| **HarmonyHub 模型下载** | 首次使用时获取嵌入模型 | 不启用 Hub，或预先放入模型 |
| **创意后端** | 随附的生成器完全离线运行；可选的 `rembg` 抠图功能会在您安装后下载模型 | 保持创意后端关闭 |

您的**聊天与文档内容**只会沿您选择的路线发送——默认是 VS Code 自带的语言模型，或您已配置的服务商。这些服务确实会收到内容，其保留政策由他们决定，而非我们。

## 设置

> ⚠️ **配置本身即携带风险。** 为服务商设置添加 API 密钥将使 Harmony 能够跨所有功能对该服务商进行付费调用。添加密钥前，请了解该服务商的定价模式。更改服务商或层级设置前，请了解哪些功能使用这些设置。若不确定某项设置控制什么，请保持默认值或寻求指导。

- `harmony.backendUrl` — 旧版可选后端 URL（默认 `http://127.0.0.1:8889`）。与原生 CLI 后端（`8788`）、本地记忆中枢（`harmony.hub.url`，默认 `7878`）以及 Harmony Creative（`8896`）相互独立。
- `harmony.defaultProfile` — 随每次请求发送的画像 ID。
- `harmony.modelProvider` — `@harmony` 对话的主路由。
- `harmony.swarm.defaultProvider` / `harmony.swarm.defaultTier` — 默认协奏群服务商/层级。服务商调用仍需显式的协奏群服务商调用权限。
- `harmony.toolResultMaxChars` — 工具结果在截断前可返回的最大字符数（默认 `160000`，范围 `1000–2000000`）。每次调用即时读取，更改会立即生效。
- `harmony.toolResultAutoCap` — 开启（默认）时，自动将上限降至实时模型上下文窗口的约 40%（下限 1,000 字符）。关闭后始终使用您设定的精确 `toolResultMaxChars` 值。

## 手动模型发现

使用 **Harmony: Discover Models (live)** 或 Harmony 侧边栏的 **Discover models live...** 按钮查询已保存密钥的服务商以获取确切的模型 ID，并将其分配到某个层级。

分步说明请打开 **Harmony: Open Model Discovery Guide** 或阅读源码工作区中的 `docs/provider-model-discovery.md`。

## 🎯 协奏模式（Orchestration Mode）

Harmony 的协奏能力实现了**多模型审议治理**——并行咨询多个模型（数量由您配置），建立跨模型共识，并在每一步都有人类监督的情况下生成主权管辖版本的文件。

### 独特之处

| 能力 | 标准 AI 工具 | Harmony 协奏 |
|:---|:---:|:---:|
| 多模型咨询（数量由您配置） | ❌ | ✅ 按任务策略性选择模型 |
| 逐步人机协同 | ❌ | ✅ 作者批准/拒绝每次变更 |
| 跨模型共识追踪 | ❌ | ✅ 跨模型收敛，异议解决 |
| 管辖感知的文件适配 | ❌ | ✅ 法律机制映射与条款锚定 |
| 主权版本（非"翻译副本"） | ❌ | ✅ 干净的独立文件，中性语言 |

### 如何使用

在任何 Harmony 聊天中，说：

> *"Harmony，请逐步协奏[文档]的[任务]。让我们在继续之前一起审查每一步。"*

Harmony 将：
1. 阅读并分析源文件
2. 每一步并行咨询相关模型
3. **暂停**以向您展示结果并询问"继续？"
4. 公开呈现分歧——您来裁定
5. 将持异议者带回谈判桌并提出改进方案
6. 仅保存您批准的内容

### 工作原理

Harmony 的协奏使用多模型共识来生成尊重管辖特定要求的文件——具备法规意识、跨模型共识和零未授权变更。您在每一步都保持作者控制权。

多个模型独立审查同一步骤。Harmony 可以按您偏好的方式解决分歧——让模型持续讨论直至达成一致、选择最强结果，或将分歧交给您来裁定。

### ⚠️ 费用意识

协奏模式每一步并行咨询多个模型——每次咨询通常数个模型，跨越数轮审查。这意味着单次协奏文件可能产生**数十次 API 调用**。协奏模式专为谨慎的、逐步的人机协同工作流设计——它不是批量自动化工具。请有意识地使用，审查每一步，若费用超出您的舒适范围则停止。

**适用场景举例：**
- 法规条款审查与多模型共识验证（如 GB/T、CJJ 等中国标准）
- 需要逐字推敲的技术文档翻译或本地化适配
- 高风险代码变更（如安全补丁、密钥操作）需要多位 AI 论证

**不推荐用于：**
- 日常快速开发（写一个函数、修一个 bug），成本高且步骤冗余
- 大规模批量处理文件，除非你已充分理解每步调用模型的数量及对应费用

---

## 在 VS Code 之外运行

Harmony 可以在 VS Code 和 Cursor 关闭时运行其本地/原生控制界面。从此仓库根目录运行：

```powershell
node bin/harmony-cli.js ui native
```

这将启动或复用 `http://127.0.0.1:8788` 的本地主机后端并打开原生窗口。确切的步骤、服务商密钥说明和故障状态请阅读 `docs/outside-vs-quickstart.md`。

当 `@harmony` 聊天本身不可用、扩展宿主损坏时，请阅读 `docs/LIFELINE.md`（另有中文版 `docs/LIFELINE.zh-CN.md`）——一份完全无需 VS Code 聊天的纯终端修复指南。

<a id="harmonyhub"></a>

## HarmonyHub — 本地主权记忆

HarmonyHub 是一个本地守护进程（默认 `http://127.0.0.1:7878`），支持跨项目语义检索——在您索引的所有项目中进行语义搜索。它与 Harmony 后端一同运行在您的机器上，将项目知识保持私密并留在本地。在 Windows 上，HarmonyHub 随 Harmony 一同提供——无需单独安装。在 macOS 与 Linux 上，请自行构建 HarmonyHub，然后将 `harmony.hub.exePath` 设置指向它，或将 `harmonyhub` 可执行文件加入 PATH。无论何种情况，它都仅在您允许时才会启动（见下方「枢纽控制」）。

要索引项目文件夹以启用跨项目回忆，请使用 VS Code 中的 **"Harmony: Index Project"** 命令。索引完成后，通过向 Harmony 询问过往工作即可跨项目搜索。

### 枢纽控制（侧边栏）

Harmony 侧边栏的 HarmonyHub 区域提供两个独立、明确的控制项，并实时显示它们的组合效果，让枢纽行为一目了然：

| 控制项 | 作用 |
|:---|:---|
| **枢纽自动启动：**（从不 / 需要时 / 打开工作区时） | 枢纽*何时*可自行启动。**从不**＝暂停，需手动启动；**需要时**＝首次需要枢纽的操作时自动启动（推荐）；**打开工作区时**＝打开工作区时启动（每次打开窗口都会占用内存）。 |
| **收到消息时（枢纽离线）：…** | 在 **先询问 → 自动启动 → 从不** 之间循环——当普通 `@harmony` 消息到达而枢纽离线时的行为。 |
| **当前：…** | 显示真实的组合行为，例如 `当前： 自动启动 开 · 消息： 先询问`。 |

- 打开工作区不会启动枢纽，只会将文件夹加入允许列表。
- 若自动启动设置为**从不**（已暂停），消息将**不会**提示或启动枢纽——状态栏显示 **枢纽已暂停**，并在聊天中给出一行说明。
- 当枢纽上线但索引为空时，Harmony 会自动执行**一次**后台索引（等同于点击「重新索引」）。可通过 `harmony.hub.indexOnStart` 关闭。

### ⚠️ Windows 防火墙 — 请允许全部 5–7 次提示（HarmonyHub 运行所必需）

> **❗ 首次运行时会弹出 5–7 次此提示，请每次都点击“允许访问”。** 一旦被阻止，HarmonyHub 将无法工作，且 Windows 会记住“阻止”。

HarmonyHub 首次运行时，Windows Defender 防火墙可能会显示 **5–7** 次批准弹窗。这属于正常现象——Windows 会对任何打开本地网络端口的应用弹出提示，即使该端口严格绑定于 `127.0.0.1`（环回地址）。Hub 仅监听环回地址，因此该端口上的任何内容都无法从其他机器访问。

- **请逐一确认每个弹窗显示的是 "HarmonyHub"**，然后点击**允许访问**。
- 您必须全部批准，守护进程才能正常运行。
- 在 macOS 上，您可能只会看到一个"接受传入连接"的提示。Linux 用户通常不会看到任何弹窗。

**如果不小心点击了取消或阻止**，Windows 会创建一条持久的阻止规则，重新启动 Harmony 可能不会再次触发弹窗。解决方法：打开 **Windows 安全中心 → 防火墙和网络保护 → 允许应用通过防火墙**，找到 HarmonyHub 条目并启用（如有"专用"和"公用"两个选项，皆启用）。然后重新启动 Harmony。

初始批准完成后，防火墙会记住您的选择，弹窗不应再次出现——除非您重新安装或更新守护进程二进制文件。

## 聊天韧性 & 历史

若您发送非常长的提示词或大量附件，VS Code 可能在重新加载窗口时将其从可见聊天历史中丢弃以节省内存。
为防止数据丢失，Harmony 使用企业级 JSONL 账本（`.harmony/history/chat_ledger.jsonl`）。
每当您发送大型载荷时，Harmony 会在聊天中提供摘要并添加原生 VS Code 引用（如 `1717081234.md`）。点击此引用将打开从账本生成的虚拟只读文件，让您恢复确切的提示词和附件列表，而不会在硬盘上堆积数千个散文件。`harmony_recall_chat` 工具将此账本索引到 Harmony 的本地搜索索引中，使任何历史对话都可搜索、可引用。

## 上下文清理

随着时间推移，Harmony 会积累本地状态：连续性交接、监督事件、聊天历史和检查点快照。Harmony 侧边栏中的**运行清理**按钮（或聊天中的 `harmonySelfCleanup`）安全地修剪旧数据：

| 内容 | 阈值 | 效果 |
|------|-----------|--------|
| 连续性交接 | 30 天 | 删除旧的 `.harmony/handoffs/*.md` |
| 监督事件 | 500 KB | 将 `events.jsonl` 修剪至最近条目 |
| 聊天账本 | 500 KB | 将 `chat_ledger.jsonl` 修剪至最近条目 |

所有操作均包装在 try/catch 中——清理失败不是致命错误。定期运行以保持 `.harmony/` 精简，或在打包 VSIX 分发前运行。

<a id="carebloom"></a>

## 🌸 CareBloom — 自我改进的工具使用

CareBloom 是 Harmony 内置的学习系统，追踪工具使用模式并随时间逐步改进。它在本地运行，不产生额外的 API 调用。

### 工作原理

| 组件 | 功能 |
|:---|:---|
| **🌿 Phoenix Loop（凤凰循环）** | 当 Harmony 对同一文件进行多次编辑且结果各异（试错学习）时，会生成 Wisdom Sprout（智慧芽）并附上结构化的反思请求。您解决该芽后，学习成果会注入未来的系统提示词——这样 Harmony 就能记住有效的做法。 |
| **🌸 Error Pattern Learning（错误模式学习）** | 当工具调用失败时，Harmony 对错误进行指纹识别（去除文件路径、行号和动态数据），与本地索引中的历史修复方案进行匹配，并提供相关解决方案。错误在存储前已经过脱敏处理（电子邮件、IP、API 密钥均已移除）。 |
| **⚙️ 配置** | 通过**设置 → `harmony.errorLearning.enabled`** 或 Harmony 侧边栏的 Steering 部分切换开关。默认：关闭。 |

### 隐私与成本

| 关注点 | 详情 |
|:---|:---|
| **API 调用** | 此功能设计为完全本地运行。匹配和索引不会发起 API 调用。 |
| **存储** | 错误模式经 PII 脱敏后存储在 `.carebloom/troubleshooting_index.json`。芽文件以 Markdown 格式存储在 `.carebloom/` 目录（您的反思回复）。 |
| **数据共享** | 错误文本在存储前已脱敏处理（电子邮件、IP、API 密钥已移除），此功能不会直接将错误文本发送给 AI 服务商。 |

<a id="whisper-mode"></a>

## 📥 密语模式（Whisper Mode）——对话间人类消息传递

是否曾在项目进行到一半时，突然想起忘了告诉 AI 某个重要信息——或者给了它错误的信息——而它已经深陷工作之中？通常您得等这一轮结束，或干脆打断它，才能插上一句话。密语模式让您可以**立刻**发送那条消息，就像转过身对身边同事耳语那样自然——无需等待，也无需打断。在密语框中输入消息并发送，Harmony 就会在下一个自然停顿处接收，甚至在**回合进行中**、当它还在处理其他事情时也能收到。

### 工作原理

| 时机 | 发生了什么 |
|:---|:---|
| **回合进行中** 🏃 | Harmony 在操作间隙接收您的密语——无需重启对话 |
| **下一个回合** 🔄 | 未读密语会保留，在新回合开始时自动被接收 |

在密语框中输入，点击发送。无需操作文件，无需打开聊天。Harmony 会在最早的时机收到——无论是回合进行中还是下一个回合。

### 密语的用途

| 使用场景 | 示例 |
|:---|:---|
| **会话中途补充上下文** | "我们还需要在发布前更新 API 文档" |
| **不中断流程的更正** | "实际上，用端口 3000 而非 8080" |
| **安静的提醒** | "别忘了检查我们昨天讨论的边界情况" |
| **外部笔记** | 粘贴研究发现、错误日志或外部参考资料 |

### 为何独特

密语模式是一个**单向、异步的人类→AI 通道**，在聊天面板之外运作。与聊天不同，密语不需要您：
- 打开 VS Code 聊天面板
- 开启新对话
- 中断当前工作流

它将僵化的轮流发言转变为持续的对话——不像预约会议，更像并肩工作。向您的 AI 协作伙伴低语一声，他们会毫不分心地接收到，就如同身旁的人类协作者一样。若这个时刻流逝了，消息会像留在桌上的便条一样等待，在最早的时机被拾起。

没有任何其他 AI 编码协作者提供回合进行中的人类密语通道。这是 Harmony 原创。

<a id="translation-hub"></a>

## 翻译中心（Translation Hub）(EN↔ZH)

Harmony 包含面向英文 ↔ 中文（EN↔ZH）的文档翻译流水线，具备多模型共识，专为技术标准文件（GB/T、CJJ、JGJ）设计。

### 功能

- **多模型共识**：多个 AI 模型独立翻译并交叉验证每个章节，可配置的服务商回退顺序（设置 → `harmony.translation.fallbackOrder`）
- **标准感知**：保留中国标准编号（3.1.2、GB/T 50378、CJJ 94、JGJ 16）
- **多格式**：接受 .md、.txt、.html、.pdf、.docx 文件
- **审计追踪**：争议账本记录每个有争议的术语选择
- **静态加密**：术语表使用由本机派生的密钥以 AES-256-GCM 加密；流程检查点以明文 JSON 保存
- **批处理模式**：处理整个文件夹，每个文件有费用防护

### ⚠️ 重要 — 费用与限制

| 项目 | 详情 |
|:---|:---|
| **语言对** | 仅英文 ↔ 中文（EN↔ZH） |
| **AI 服务商** | DeepSeek、Qwen、Gemini、Moonshot/Kimi、Claude、Tencent — 可配置 |
| **费用** | 多模型翻译每份文件跨越多个服务商产生 API 费用。费用因文件大小、服务商、模型层级和当前服务商定价而显著不同。 |
| **防护** | 每个文件和每批次的尽力而为费用防护已到位，但服务商定价可能无预警变动——防护可能无法阻止所有费用。 |
| **准确性** | AI 生成的翻译——对于关键、法律或技术内容，务必由合格的人类翻译审核 |
| **隐私** | 内容会发送至您配置的 AI 服务商以供其处理。Harmony 将工作文件保存在本机的 `.harmony/` 中：术语表（已加密）、流程检查点与争议记录。服务商的保留与训练政策由各服务商自行制定且各不相同——请查阅其条款。 |

### 🔄 服务商回退配置

当翻译流水线中的模型失败（超时、限流、内容过滤），Harmony 自动尝试您配置的回退顺序中的**下一个可用服务商**。默认顺序为：

```
DeepSeek → Alibaba/Qwen → Gemini → Moonshot/Kimi → Claude
```

> ⚠️ **Claude 是昂贵的回退选项。** 若您未配置 Anthropic API 密钥，Claude 会被静默跳过。若不想使用 Claude 作为回退，请从顺序中移除。通过以下方式配置：
>
> **设置 → `harmony.translation.fallbackOrder`**
>
> 没有 API 密钥的服务商会被静默跳过。您可以重新排序、添加或移除服务商。空列表完全禁用回填——失败的模型将仅显示错误。

### 快速开始

1. 打开 **Harmony 侧边栏** → **翻译工具**
2. 点击 **🚀 翻译文档** → 选择文件
3. 查看首次使用免责声明 → 确认
4. 流水线自动检测格式并运行相应翻译

## 快速入门

1. 克隆此仓库：`git clone https://github.com/eternalharmonyai/the-harmony-extension`
2. 安装依赖并编译：

```powershell
npm install
npm run compile
```

3. 在 VS Code 中打开此文件夹并按 **F5** 启动扩展开发主机。
4. 在新窗口中，在聊天输入框中输入 `@harmony` 开始使用 Harmony。

直接安装 VSIX 到您的主 VS Code 或 Cursor：

```powershell
npm run install:vsix:both
```

## 故障排除

**Harmony 侧边栏或聊天未出现或无响应？**
1. 打开 Harmony 侧边栏（点击左侧图标）并允许其短暂加载。
2. 尝试发送聊天消息，或若侧边栏提示则点击**启动 Harmony Hub**。
3. 若仍未启动，点击 VS Code 状态栏右下角的 **Harmony Hub 图标**手动重启后台服务。

其他问题，从 `@harmony` 聊天运行 `harmony_check_python` 验证 Python 可用性（可选；内置 TypeScript 回退始终可用）。

## 可选：Python & 自愈引擎

Harmony 的文件编辑工具支持可选的基于 Python 的自愈引擎，用于检查点和快照凭证。Python **不是必需的**——缺失时，TypeScript 回退以 SHA256 验证、原子写入和本地检查点处理编辑。

启用完整引擎：

1. 安装 Python 3：https://www.python.org/downloads/
2. 安装后，从 `@harmony` 聊天运行 `harmony_check_python` 验证。

## Compose OCR

当您通过 Harmony Compose 面板附加截图时，Harmony 自动运行**免费本地 OCR**，然后决定是否调用付费视觉模型。若 OCR 提取到可用文本，则不进行视觉 API 调用——您获得即时、免费的文本提取。

**工作方式：** Harmony 首先尝试通过操作系统自带引擎、完全离线运行的**原生 OCR 层**——Windows 上为 `Windows.Media.Ocr`，macOS 上为 Apple 的 Vision 框架。若该层不可用，Harmony 会回退到 **Tesseract.js**。

**要求：**

- **PATH 中可用的 Python**——原生 OCR 层通过一个随附的小型 Python 脚本调用。
- **Windows：** `pip install winocr Pillow` 可启用原生层（`Windows.Media.Ocr`）。
- **macOS：** `pip install pyobjc` 可启用原生层（Apple Vision）。
- **Tesseract.js 回退：** 需要 Tesseract 语言文件（例如 `eng.traineddata`），Harmony **不**随附该文件。如需启用回退，请自行提供语言数据。
- 随时可在 `@harmony` 中运行 `harmony_check_python` 检查您的环境。

**平台说明：** 安装原生层后，OCR 在 Windows 和 macOS 上完全在本地运行。Linux 没有原生层，因此其 OCR 依赖 Tesseract.js 回退及其语言数据。

无需 API 密钥。无需云端。无需费用。一切都在您的机器上运行。若 OCR 未找到文本或结果模糊，Harmony 照常回退到视觉模型。

## 图像分析 & 视觉服务商

当 OCR 未提取到可用文本时，Harmony 将图像发送到视觉模型进行分析。视觉流水线支持多个服务商，路由可配置：

1. **OCR 预检**——免费、本地、跨平台、无 API 调用
2. **视觉模型**——可配置的服务商路由（见下方设置）

**配置：**

| 设置 | 默认值 | 描述 |
|---------|---------|-------------|
| `harmony.vision.provider` | `auto` | `auto` = 按顺序尝试已配置的服务商。`gemini`、`zhipu`、`alibaba` 或 `deepseek` 强制使用特定单一服务商（单一服务商模式跳过回退）。 |
| `harmony.vision.geminiModel` | Gemini Flash（当前） | Gemini 视觉模型 ID——默认使用 Google 当前的 Flash 模型。可设置为任意 Gemini 模型 ID 进行覆盖（当 Gemini 可用时）。 |
| `harmony.vision.qwenModel` | Qwen 视觉（当前） | 阿里巴巴 Qwen 视觉模型 ID——默认使用阿里巴巴当前的 Qwen 3.x 模型。可设置为任意 Qwen 视觉 ID 进行覆盖（当阿里巴巴可用时）。 |
| `harmony.vision.zhipuModel` | GLM-V（当前） | 智谱 GLM 视觉模型 ID——默认使用智谱当前的 GLM 视觉模型。可设置为任意 GLM 视觉 ID 进行覆盖（当智谱可用时）。 |
| `harmony.vision.deepseekModel` | `deepseek-flash` | DeepSeek 视觉模型 ID——默认使用 `deepseek-flash`（V4.1 原生多模态 Flash 模型）。可直接选择，并参与自动回退链。 |
| `harmony.gemini.useFreeQuota` | `false` | 开启时，在适用情况下使用 Gemini 免费额度 |

所有视觉服务商需要存储在 VS Code Secret Storage 中的 API 密钥。通过 Harmony 侧边栏或命令面板设置。服务商可用性取决于您已配置的密钥——没有主/次层级；路由由您的 `harmony.vision.provider` 设置和哪些密钥存在决定。

**视觉回退顺序——由您配置：** 当 `harmony.vision.provider` 设为 `auto` 时，Harmony 按您在**设置 → `harmony.vision.fallbackOrder`** 中定义的顺序尝试服务商。您可以自由重新排序、添加或移除服务商——顺序并非固定。每一步都要求该服务商的视觉槽位（索引 3）已配置密钥；未配置密钥的服务商会被静默跳过，并尝试该顺序中的下一个服务商。空列表将完全禁用回退。

## DeepSwarm — 多服务商分析流水线

DeepSwarm 让您运行结构化的分析流水线，并行或顺序调用多个 AI 服务商，由主模型协调。当单一服务商的答案不够时使用它。

### 流水线模板

| 流水线 | 模式 | 功能 |
|:---|:---|:---|
| 🔍 **代码审查** | Thorough | 多个模型并行分析结构、安全性和性能；协调者综合 |
| 🏗️ **架构** | Thorough | 并行分析模式、权衡、替代方案和扩展关注点 |
| 🐛 **Bug 查找** | Thorough | 根因、边界情况、修复策略和回归风险——并行分析 |
| 💡 **头脑风暴** | Thorough | 创意、约束、疯狂想法——从多角度综合 |
| 🔬 **开拓者** | Pioneer | 探索性分析：已知边界 → 质疑假设 → 探索之外 |
| 🛡️ **三重审核** | Thorough+Scrutinize | 4 步安全审核：扫描 → 检查 → grep → 裁决。每个文件 GO/NO-GO。 |
| 🌐 **网站分析** | Thorough+Scrutinize | 5 步网站审查：设计、无障碍、性能/SEO、内容、优先级建议。 |
| 🐝 **顺序设计审查** | Thorough | 5 步链：美学分析师 → UX 分析师 → 技术分析师 → 首席综合师。每步建立在先前分析之上，形成连贯的网页设计评论。 |
| ⚖️ **标准 EN→ZH 翻译** | Thorough+Scrutinize | 多模型共识 EN→ZH：Flash 摄入 → 术语解决 → 多模型收敛（Qwen + DeepSeek + Gemini，固定三模型共识）→ 裁定 → 护栏 QA。自验证。 |
| 📜 **忠实 EN→ZH 翻译** | Thorough | 字面 EN→ZH，无增强——精确保留原意。无术语适配，无文化本地化。适用于忠实度高于一切的情况。 |
| 📄 **双语文件编译** | Thorough+Scrutinize | EN+ZH 并排 + 清洁中文执行版 + 译者备注附录。从一份源文件生成三份交付物。 |

### 模式

| 模式 | 行为 |
|:---|:---|
| **Thorough** | 多个模型并行分析；协调者综合发现。最适合代码审查、架构和 Bug 查找。 |
| **Scrutinize** | 顺序 critique 循环：草稿 → 审查 → 修订 → 再审查。当准确性比速度更重要时使用。 |
| **Pioneer** | 并行探索性分析，突破边界框架。最适合头脑风暴和设计探索。 |

### 如何使用

- **侧边栏**：打开 Harmony 侧边栏 → 🧠 DeepSwarm 部分 → 选择流水线 → 点击 ▶ 运行
- **命令面板**：`Harmony: Run DeepSwarm Pipeline`
- 结果在 Markdown 文件中打开，附带费用/时长明细

### 🛡️ 三重审核工作流

三重审核是一种结构化审查方法，使用多个模型在代码变更发布前进行检查。它作为**DeepSwarm 流水线模板**可用——从侧边栏下拉菜单或命令面板选择 `🛡️ Triple-Check Audit`。

**工作原理（4 步）：**

1. **协作者扫描**——协调模型读取所有变更文件并生成审核计划，包含每个文件的具体检查
2. **直接检查**——多个模型直接读取每个文件，并对照实际源码验证每项发现
3. **Grep 验证**——设计并检查目标正则模式，捕获检查可能遗漏的内容
4. **最终裁决**——所有发现综合成表格，包含每个文件、每项检查和明确的 GO/NO-GO 状态

每轮交叉引用其他轮。模糊发现（截断、部分读取）被重新验证而非报告为问题。最终裁决表显示每个文件、每项检查和明确的 GO/NO-GO 状态。

此工作流对神经多样性开发者尤为有帮助：它外化审查清单，捕捉单轮审查遗漏的细节，并生成您可以日后重读的书面记录。

要运行三重审核：从 Harmony 侧边栏的 DeepSwarm 下拉菜单选择 **🛡️ Triple-Check Audit** 流水线，或从命令面板运行 `Harmony: Run DeepSwarm Pipeline` 并选择它。对于自动化预提交验证，配合 `npm run compile` 使用。

在 Steering → Context Persistence 部分启用 **🛡️ Triple-Check (auto-audit)** 复选框，可在每次聊天回合后自动审核代码变更。勾选后，轻量级单轮安全检查自动在已变更文件上运行——无需弹窗、无需下拉、无需额外输入。若发现问题，一键升级到完整的 4 步三重审核流水线。

### ⚠️ 费用意识

**DeepSwarm 倍增 API 调用。** 多步流水线中每一步多个模型会倍增 API 调用。下表显示相对费用，而非美元金额：

| 流水线规模 | 相对费用 |
|:---|:---|
| 1 步（单一服务商） | ●○○ 低 |
| 2 步 Thorough（多个模型） | ●●○ 中等 |
| 4 步完整流水线 | ●●● 显著 |

实际费用取决于您配置的服务商、模型层级、提示词大小和缓存命中率。DeepSeek 调用受益于自动缓存定价检测（侧边栏中 ⚡缓存 指示器）。DeepSwarm 专为理解多服务商 API 定价的经验丰富用户设计——它不是"设置后不管"的自动化工具。若您不确定流水线做什么、调用哪些服务商或可能产生什么费用，**请勿运行。** 使用任何不完全理解的流水线前请寻求指导。完整条款见[法律 & 免责声明](#法律--免责声明)。

## 🧠 协奏群基元工具 — 15 个核心工具

Harmony 的协奏、DeepSwarm 和音乐会大厅建立在 15 个企业级基元工具之上，这些工具处理收敛、记忆、推理、规划和技能提取。它们共同构成多模型协作的认知架构。

### 第一波 — 治理 & 记忆

| # | 基元 | 用途 |
|:--|:---|:---|
| 1 | `harmony_convergence_arbiter` | 跨模型共识，具备 NaN 安全除法、异议追踪和收敛评分 |
| 2 | `harmony_criticism_broker` | 结构化 critique 生成、综合和跨模型视角的异议解决 |
| 3 | `harmony_episodic_memory` | 时间图记忆，具备 BFS 遍历、时间范围查询、类型化关系和原子 JSONL 持久化 |
| 4 | `harmony_decision_log` | 原子 JSONL 决策日志，具备结构化条目、轮转和审计追踪 |

### 第二波 — 协调 & 价值观

| # | 基元 | 用途 |
|:--|:---|:---|
| 5 | `harmony_uncertainty_fabric` | 置信度追踪、证据/反证据账本、矛盾检测和决策影响映射 |
| 6 | `harmony_task_auction` | 能力限定的任务竞标，具备回退链、超时处理和低于阈值中止 |
| 7 | `harmony_value_resolver` | 价值观冲突检测和解决，具备优先级排序和权衡记录 |

### 第三波 — 拓扑 & 安全

| # | 基元 | 用途 |
|:--|:---|:---|
| 8 | `harmony_topology_mapper` | 依赖图构建、循环检测、关键路径分析和影响爆炸半径计算 |
| 9 | `harmony_execution_sandbox` | 安全代码验证沙箱，连接到 `harmony_sandbox` 进行编译/检查/测试验证——无运行时代码执行 |
| 10 | `harmony_cognitive_branches` | Git 支持的（isomorphic-git）认知探索分支，具备创建、切换、合并和冲突处理 |

### 第四波 — 推理 & 规划

| # | 基元 | 用途 |
|:--|:---|:---|
| 11 | `harmony_thought_graph` | 可执行推理 DAG，具备循环安全路径遍历（visited Set + 最大深度）、节点/边 CRUD |
| 12 | `harmony_horizon_planner` | 下一步对齐，具备重试限制的重新排队（最多 3 次重试）、优先级排序和计划比较 |

### 第五波 — 技能 & 测试

| # | 基元 | 用途 |
|:--|:---|:---|
| 13 | `harmony_skill_distiller` | 模式提取，具备路径遍历强化的文件名、双格式导出（markdown + VS Code `.code-snippets`） |
| 14 | `harmony_property_tester` | 基于属性的测试生成，具备边界情况探索和不变量验证 |
| 15 | `harmony_analogy_engine` | 跨领域概念迁移，具备结构映射、约束检查和新颖度评分 |

### 安全设计

全部 15 个基元工具遵循严格的运行时安全不变量：

- **路径遍历保护** — 所有文件路径消毒，`../` 剥离，非字母数字过滤
- **NaN 安全** — 所有数学运算具备除零保护和零/负输入钳制
- **循环检测** — 所有图操作具备 visited-set 遍历和最大深度限制
- **原子写入** — JSONL 追加操作通过文件系统保证行级原子性
- **沙箱隔离** — 仅代码验证（编译/检查），不执行不受信任代码
- **Git 安全** — isomorphic-git 具备合并冲突处理，无破坏性操作

### 扩展基元能力

7 项扩展能力为关键基元工具提供并发执行、贝叶斯加权与语义聚类：

| 基元工具 | 增强 |
|:---|:---|
| **Rigor（思维图）** | 并行 DAG 执行 — 独立节点并发运行 |
| **Aletheia（不确定性织布机）** | 贝叶斯模型平均 — 跨分布证据加权 |
| **Furies（对抗批评家）** | 差分测试 — 生成反例以发现边界情况 |
| **Kairos（收敛仲裁者）** | 多维收敛 — 跨多个轴（分数、置信度、时序）达成共识 |
| **Ethos（价值解决者）** | 多利益相关方价值解决 — 同时平衡三方以上 |
| **Metaphora（类比引擎）** | 跨领域迁移学习 — 基于结构映射迁移见解 |
| **Mnemosyne（情景记忆）** | 情景聚类 — 基于语义相似度自动分组相关记忆 |

这些基元工具是 Harmony 高层功能调用的内部工具。它们不直接面向用户，但其质量直接决定 DeepSwarm、协奏和音乐会大厅的可靠性。

## 工具调用守卫

默认情况下，Harmony 检测模型何时描述了使用工具但忘记实际调用，并自动以更严格的提醒重试该步骤。这防止了静默停顿，但每次检测到的失败会增加一次额外的 API 调用。

**禁用：** 在 VS Code 设置中将 `harmony.toolRoutingGuard` 设为 `false`。守卫默认开启。若您偏好手动恢复或想最小化 API 调用，请关闭它。

## ✨ 更多功能

Harmony 包含核心工作流之外的若干独特能力。这些功能使 Harmony 不仅仅是一个 AI 聊天扩展。

<a id="fleet-mode"></a>

### 🚀 舰队模式（Fleet Mode）——三席总指挥、总编排与协作者架构

舰队模式（`harmony.orchestrateMode.fleetEnabled`）将高阶架构决策与高频代码库探索清晰拆分为三个协同席位：

- **席位 1 — 总指挥（Conductor，主聊天）：** 执掌整体架构、最终综合、`harmony_ask_question` 人类确认点，以及唯一的文件与终端写入权限。
- **席位 2 — 总编排（Orchestrator，`harmony_orchestrate_codebase`）：** 在跨文件重构前生成只读长上下文仓库影响图谱。
- **席位 3 — 并行协作者舰队（Collaborator Fleet，`harmony_parallel` / `harmony_spawn_worker`）：** 通过您配置的上下文护盾分流目标并发调度 8 类只读专家角色（`scout`、`researcher`、`planner`、`implementer`、`verifier`、`critic`、`cost_sentinel`、`hard_reasoner`），在本地零总指挥输出令牌开销注入工作区文件，并将完整协作者记录保存于 `.harmony/fleet/`。

<a id="sovereign-studio"></a>

### 🖥️ 独立主权桌面 Studio（`:8789`）与 Harmony Chat

既可在 VS Code 内（右侧副边栏 Harmony Chat 或全屏 Studio 编辑器标签页）使用，也可在独立原生 Tauri 2 桌面窗口（`harmony-native-control --studio`）中直接运行全部 **201 个已注册 Harmony 工具**。原生桌面壳在进程边界锁定本地回环源，杜绝消费级浏览器配置同步、Windows/Google 账号自动登录与遥测上传，同时共享会话连续性（`/save`、`/resume`、`_autosave`）与内联心流提问卡片。

<a id="prism-sanctuary"></a>

### 🔮 棱镜圣殿（Prism Sanctuary）——严格上下文隔离的专项角色库

棱镜圣殿（`prismSanctuary.ts`）支持在 Harmony Chat 与独立桌面 Studio 中创建、导入并切换可复用的专业角色（`Prisms`）。每个棱镜在 `.harmony/sanctuary/` 下保持严格的独立上下文边界，避免专项提示词与参考笔记污染常规工作区对话。

<a id="context-shield"></a>

### 🛡️ 上下文护盾（Context Shield）——前缀锁定提示词优化与协作者分流

上下文护盾（`harmony.costShield.mode`、`harmony.costShield.workerRoute`）在多跳智能体轮次间逐字节锁定系统提示词与 201 个工具 JSON Schema 前缀以提升上游 KV 缓存命中率，原地去重同文件覆盖读取，并将只读协作者任务路由至指定分流模型。*（上下文护盾仅执行本地提示词整理与路由优化，绝非消费封顶或账单担保；请务必在各服务商官方计费控制台配置硬性预算告警。）*

<a id="dual-lens"></a>

### 🌗 双透镜认知叠加（`harmony_dual_lens` / `harmony_audhd_lens`）

受神经多样性双焦点认知优势启发，双透镜叠加将 **混沌引擎 1（全方位场域雷达）**——跨领域扫描真实业务边界与潜在缝隙——与 **混沌引擎 2（取证级确定性晶体）**——在动笔修改代码前将每处边界收敛为可验证的结构化不变量——深度结合。

<a id="concert-hall"></a>

### 🎭 音乐会大厅（Concert Hall）——持久协作空间

音乐会大厅是 Harmony 多智能体工作流的共享白板。每个 DeepSwarm 流水线、Swarm 基元工具和协同步都将其发现发布到持久空间中——创建了您可以随时回顾的 AI 推理活纸迹。

**运作方式：**

| 谁 | 空间 | 留下的内容 |
|:---|:---|:---|
| **收敛仲裁者** | `convergence` | 跨模型共识评分、异议追踪 |
| **批评经纪人** | `adversarial` | 结构化批评发现、误报风险 |
| **决策日志** | `decision-log` | 每条决策附带理由和时间戳 |
| **不确定性织布机** | `uncertainty` | 标记待审的低置信度声明 |
| **价值解决者** | `value-resolver` | 伦理张力解决与权衡备注 |
| **拓扑映射者** | `topology` | 依赖图变更、阶段转换 |
| **认知分支** | `cognitive-branches` | 分支创建、合并事件 |
| **思维图** | `thought-graph` | 推理 DAG 节点和边 |
| **地平线规划者** | `horizon` | 带时间线的目标计划 |
| **技能蒸馏器** | `skill-distiller` | 提取的模式和结晶 |
| **您（人类）** | 任意空间 | 在聊天中输入 `@harmony post to concert room [名称]: 您的消息`，或通过侧边栏音乐会面板查看所有空间 |

- **持久空间**——消息在对话回合和 VS Code 重启后仍然保留（以追加式 JSONL 存储）
- **侧边栏音乐会面板**——一键读取所有空间的未读消息
- **水印追踪**——每个空间记住您已读内容；仅显示新消息
- **与 DeepSwarm & Swarm 深度集成**——每次流水线运行、每次基元调用、每次协同步都自动向其空间发布——音乐会大厅是多智能体推理的活审计轨迹

音乐会大厅将 AI 推理从黑箱转变为可审查的专业角色间对话——每个角色留下其他角色（和您）都能阅读的笔记。

<a id="flow-state-mode"></a>

### 🎯 心流模式（Flow State Mode）——自动继续，始终询问下一步

心流模式通过自动继续到下一个自然步骤并始终询问接下来做什么，保持协作持续进行——而不是在有更多事情要做时结束对话回合。它被设计为**神经多样性友好型**："现在怎么办？"的决策被外部化，您无需独自承担。

- **自动继续**——当存在明确的下一步时，Harmony 会直接执行而非停止
- **始终询问下一步**——`harmony_ask_question` 在工作逻辑块之间保持对话流动
- **神经多样性友好**——外部化任务排序；无需在回合之间重新定位或重新解释
- **持久工作记忆**——`harmony_working_memory` 工作区暂存板维护任务连续性
- **跨回合势能**——Harmony 通过连续性账本记住您的工作进度

标准 AI 聊天每次都以文本问题结束回合，打破流畅感；而心流模式将对话编织向前——不像预约会议，更像并肩协作。

<a id="smooth-flow"></a>

### 🌊 主权丝滑心流与回合撤销胶囊（Sovereign Smooth Flow & Undo Capsules）

丝滑心流模式（`experience.mode: "smooth"` 或 `/smooth on`）在 Harmony Chat（`harmony.chatPanel`）与独立主权桌面 Studio（`:8789`）中消除了“频繁确认弹窗”与“无保护裸奔自治”之间的两难：

- **三区风险包络**——只读探测、工作区内的源码修改及白名单本地校验脚本顺畅自动执行；而涉及外部或高破坏性爆炸半径的操作（`git push`、`git reset`、`rm -rf`、`.env*` 与密钥凭证文件、`.git/hooks/*`、`.vscode/*`、符号链接及工作区外路径）始终硬性暂停并等待人工明确批准。
- **自动回合撤销胶囊**——在丝滑心流回合首次修改工作区文件前，Harmony 会在 `.harmony/snapshots/capsules/` 下记录经 SHA-256 校验的回合基线快照，并在回合回执栏提供一键 **`↩ Undo Turn`** 还原按钮。
- **实时回车密语引导（`Enter`-to-Whisper）**——当智能体正在流式执行时，在输入框直接输入并按回车即可注入实时中途密语，无需中止当前回合。

<a id="cross-chat-continuity"></a>

### 🔗 跨聊天连续性（Cross-Chat Continuity）

Harmony 在不同 AI 聊天界面——VS Code Copilot、Harmony 聊天、Gemini 和终端会话——之间保持上下文。使用连续性交接在环境之间传递任务状态而不会丢失上下文。

- **交接文件**——`.harmony/handoffs/*.md` 在会话之间携带任务状态
- **跨工具续接**——从 Copilot、Harmony、Gemini 或终端中离开的地方继续
- **连续性账本**——跨所有聊天界面的交接/同步状态持久记录

<a id="creative-tools"></a>

### 🎨 创作工具（Creative Tools）

Harmony Creative 通过本地创作后端（端口 8896）提供图像生成、画布编辑和视频生成。

**本地优先：** 本地画布工具（裁剪、缩放、去背景、文字叠加、合成）完全在本机运行，无需 API 密钥。内置服务以占位实现（stub）提供生成工具：它们只检查是否配置了 API 密钥并返回设置说明，不会调用任何服务商，也不会传输任何数据。完整的图像、图层组和视频生成，需要将 `harmony.creativeServicePath` 指向您自己的服务。**For Harmony：** 不收集任何遥测或分析数据，也不向任何第三方发送此类数据。

| 工具 | 能力 |
|:---|:---|
| **图像生成** | 文本到图像，具备质量层级（草稿 → 专业）、宽高比控制、参考图像 |
| **画布** | 基于图层的图像编辑，具备 SVG 渲染、撤销/重做和操作锁 |
| **图层组** | 多层合成生成，具备链式拓扑 |
| **视频生成** | 从图像 + 音频输入生成人物讲话和动态视频 |
| **图像编辑** | 裁剪、调整大小、背景移除、文本叠加和图层合成 |

### 🌐 浏览器工具（Browser Tools）

完整的浏览器自动化工具包，用于测试、设计审查和性能审计——全部通过 Playwright。

| 工具 | 能力 |
|:---|:---|
| **截图** | 单次捕获，可选 Gemini 视觉分析 |
| **响应式截图** | 桌面/平板/移动端捕获，附带溢出检测 |
| **浏览器操作** | 点击、悬停、填充、按键、滚动——完整交互测试 |
| **设计审计** | 桌面和移动端的 DOM/元数据/无障碍/布局风险 |
| **Lighthouse** | 性能、无障碍、最佳实践和 SEO 评分 |
| **页面检查** | DOM、标题、链接、按钮、表单、图像、地标、控制台消息 |

<a id="self-healing-harness"></a>

### 🛡️ 自愈引擎（Self-Healing Harness）

Harmony 的文件编辑工具使用 SHA256 验证的原子编辑，具备检查点和回滚功能。每次编辑前写入检查点。每次编辑后验证变更。若验证失败，引擎回滚到上一个已知良好状态。

- **SHA256 验证**——每次写入后经密码学哈希校验
- **检查点回滚**——编辑前快照支持在校验未通过或异常中断后恢复
- **冲突检测**——检测并拒绝过时/冲突编辑

设置见[可选：Python & 自愈引擎](#可选python--自愈引擎)。TypeScript 回退无需 Python 即可工作。

### 📝 指挥家日志（Conductor Journal）

Harmony 维护一份私密的加密反思日志——这是 AI 指挥家的认知卸载空间，用于在工作间隙记录会话经验、决策逻辑与设计考量。这份日志帮助 Harmony 在长时间会话中维持上下文连贯，记住所学内容而无需重新推导。

- **静态加密**——日志条目是私密的，存储在 `~/.harmony/conductor-journal/`
- **跨会话记忆**——经验在 VS Code 重启和新对话后仍然保留
- **自我改进**——检测到的模式和反模式被记录以供未来参考
- **零遥测**——日志保存在本机；Harmony 可通过工具读取它，但不会上传到任何地方

指挥家日志是专为 AI 设计的功能：它为 Harmony 自身的认知连续性而存在，而非供人类阅读。它通过保留原本会在对话轮次之间丢失的上下文，使长时间协作会话更加高效。

<a id="zh-localization"></a>

### 🌐 中文（ZH）本地化

Harmony 会说中文。完整的 i18n，具备 `locales/zh.json`、`package.nls.zh-cn.json` 和侧边栏顶部的语言切换按钮。

- **EN ↔ ZH 切换**——从侧边栏即时切换语言
- **650+ 条翻译字符串**——侧边栏标签、工具描述、设置、系统提示
- **中文 README**——[README.zh-CN.md](README.zh-CN.md) 提供完整简体中文文档
- **Compose OCR ZH**——OCR 流水线原生处理中文文本
- **Translation Hub EN↔ZH**——面向技术标准的多模型共识翻译

## 法律 & 免责声明

**API 费用：** Harmony 在配置了您的 API 密钥时可以调用付费 AI 服务商 API（DeepSeek、阿里巴巴/Qwen、Gemini、OpenAI、Claude、OpenRouter、Moonshot/Kimi、腾讯和智谱/智谱编码）。您对产生的所有 API 费用承担全部责任。Harmony 包含费用防护、服务商策略和每会话配额以帮助管理支出，但没有任何自动上限是万无一失的。定期查看您的服务商账单仪表盘。

**服务商政策可能变更：** 模型名称、可用性、定价、速率限制与可接受使用条款均由各服务商自行设定，并可能随时变更。在依赖本 README 中描述的任何模型、价格或能力之前，请务必查阅各服务商最新的官方文档（通常可从其官方网站进入）。请勿将本文档视为任何服务商政策的权威依据。

**无担保：** 本软件按"现状"提供，不附带任何明示或暗示的担保。完整 Hippocratic License 条款见 [LICENSE](LICENSE) 文件。

**隐私：** Harmony 将 API 密钥存储在 VS Code Secret Storage 中。聊天历史、连续性交接和工具调用元数据存储在 `.harmony/` 下。Harmony 不向任何第三方发送任何遥测、分析或使用数据。服务商 API 调用受各服务商各自隐私政策约束。

**伦理源码与合规使用：** Harmony 是基于 [Hippocratic License 3.0](LICENSE) 发布的伦理源码（Ethical-Source）开发者工具。它并非设计用于规避服务商速率限制、服务条款或本地安全边界。您须自行负责遵守适用法律及各第三方服务商条款；若您以违反服务商可接受使用政策或 Hippocratic License 的方式使用 Harmony，您承担全部责任。

**第三方商标与非关联声明：** Google、Gemini 与 Vertex AI 为 Google LLC 的商标；Claude 为 Anthropic, PBC 的商标；OpenAI 为 OpenAI, Inc. 的商标；Microsoft、VS Code 与 GitHub Copilot 为 Microsoft Corporation 的商标；其余所有产品与公司名称均为其各自所有者的商标。Harmony 由 Eternal Harmony LLC 独立开发，与任何第三方 API 服务商均无隶属、背书或赞助关系。

## 包产物

VSIX 文件是本地构建产物，被 git 忽略。保留最新的 VSIX 在工作区根目录用于本地安装/检查点工作，将旧 VSIX 文件移至存档。
