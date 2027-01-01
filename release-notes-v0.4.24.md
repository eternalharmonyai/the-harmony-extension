# Harmony Extension v0.4.24

[English](release-notes-v0.4.24.md) | [中文](release-notes-v0.4.24.zh.md)

*v0.4.24 brings Sovereign Smooth Flow with 1-click `↩ Undo Turn` capsules, DeepSeek's `12/25` visual & reverse image search with `10,000`-character queries, Google Gemini Helium alongside the December 2026 multi-provider refresh, a unified `HarmonyTurnEngine` with sleep/reload cutoff recovery and Sovereign Local streaming, the Harmony Ask calm cache-warmth pill with a Fleet toggle, and `@harmony` in ask / agent / edit modes with Fresh Machine Quick-Setup. It carries everything shipped since v0.4.17.*

---

## 🌊 Sovereign Smooth Flow & 1-Click `↩ Undo Turn` Capsules

- **Experience Modes (`harmony.experience.mode`)** — one selector shared by Harmony Chat, Sovereign Desktop Studio (`:8789`), the Harmony Sidebar, and `/smooth`: `🛡️ Guided`, `⚖️ Balanced`, and `🌊 Smooth Flow`.
- **A 3-Zone Risk Envelope** — Green and Amber workspace-contained edits and allowlisted local verification scripts run uninterrupted, after recording an automatic SHA-256 pre-turn Undo Capsule under `.harmony/snapshots/capsules/`. Any capsule restores in one click via `↩ Undo Turn`, so a turn can be taken back without leaving the conversation. Red blast-radius actions (`git push` / `reset` / `clean`, `rm -rf`, `.env*` and key files, `.git/hooks/*`, `.vscode/*`, symlinks and junctions, and any path outside the workspace) stop with an inline confirmation.
- **Steering while a turn streams** — pressing `Enter` in the composer mid-turn sends a Mid-Turn Whisper that steers the live run instead of aborting it.

---

## 🔎 DeepSeek `12/25` Visual & Reverse Image Search + `10K` Query Cap

- **Three search modes (`harmony_web_search`)** — `search_type: 'text' | 'text_to_image' | 'image_to_image'`, with reverse and visual-similarity search from an `image_url` or a workspace-contained local image (`image_path`, with symlink, dotfile and containment checks) plus an optional normalized `[0, 1]` `image_region` crop.
- **Longer queries** — `/v1/tools/search` accepts up to `10,000` Unicode characters in `query` / `ori_question`, up from `128`.
- **Fresher results** — native `after:YYYY-MM-DD` freshness filtering, `authority` / `rerank_score` / `published` citation metadata, and file-mtime cache isolation so an edited local image is re-read rather than served from a stale cache.

---

## ⚡ Google Gemini Helium & the December 2026 Refresh

- **`gemini-helium`** — native `GenerateContent` routing across all five thinking levels (`minimal` … `xhigh`), stepping down to `minimal` on mechanical follow-up tool steps under Context Shield.
- **`gemini-nano-banana-3`** — added to Gemini image generation.
- **Gemini defaults** — `gemini-4-argon` stays selectable in featured dropdowns for Vertex AI and existing projects, while brand-new Gemini configurations begin on `gemini-4-carbon`.
- **`deepseek-flash` (`DeepSeek-V4.1-Flash-1214`) reads images natively** — multimodal vision is part of the same route.
- **Refreshed lineups** — Anthropic (`claude-fable-5-2`, `claude-mythos-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`), OpenAI (`gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna`), Alibaba (`qwen4-max`, `qwen3.8-flash`, `qwen4-35b-a3b`), Moonshot (`kimi-k3.1-pro`, `kimi-k3.2-flash`), Tencent (`hy4.1-flash`), OpenRouter, and Zhipu (`glm-5.4`), each with model-specific adaptive-thinking and sampling-parameter handling.
  *Model availability and pricing vary by account and region — verify in your provider's official console.*

---

## 🔄 Unified `HarmonyTurnEngine`, Sovereign Local & Sleep/Reload Cutoff Recovery

- **One turn loop (`src/core/turnEngine.ts`)** — deterministic KV-cache tool-schema sorting, parallel read-only tool batching, and a **Sovereign Local** (`provider: 'local'`) route that streams tool calls over `127.0.0.1` with no cloud round-trip.
- **Graceful restarts** — a dual-slot drain keeps `:8789` / `:8790` serving across a reload instead of dropping the active connection.
- **Cutoff recovery** — `recoverInterruptedInFlightTurn` resumes an in-flight turn after a restart, and collapsible **📜 Recovered previous turn response** cards restore the answer when OS sleep or lock dropped VS Code's saved chat bubble after the turn had already completed on disk.
- **Task state** — `.harmony/current-task.json` is marked complete automatically when an edit finishes the work it described.

---

## ✨ Harmony Ask & Studio Accessibility

- **`☕` cache-warmth pill (`src/askView.ts`)** — a gentle prompt-cache warmth indicator with no deadline attached: Harmony waits as long as you need. Click to cycle **Elapsed → Warmth Window → Compact**. The warmth window shows the remaining 5-minute and 1-hour windows, then settles to `🍃 take your time`. Your chosen display is remembered per panel.
- **`🚀 Fleet: ON / OFF` pill** — toggles Conductor Fleet Mode from the ask panel itself, reports its state with `aria-pressed`, and writes through `harmony.orchestrateMode.fleetEnabled` so the Studio and sidebar agree immediately.
- **♿ Studio & Developer Surface WCAG 2.2 AA controls (`src/host/standaloneServer.ts`)** — adds explicit `aria-label` names across all 20 interactive inputs, selects, and textareas, and enforces a `24×24 px` minimum target size across pills, copy buttons, and disclosure summaries.

---

## 🧭 `@harmony` in Ask / Agent / Edit Modes & Fresh Machine Quick-Setup

- **`@harmony` everywhere** — the participant is available in ask, agent, and edit modes.
- **Fresh Machine Quick-Setup** — set provider keys per slot (`[C]` Chat, `[A]` Agents, `[E]` External, `[V]` Vision) on a clean machine; an existing single key migrates to slot 0 automatically.
- **Self-diagnosis** — `harmony_self_diagnose` also reports `@harmony` manifest health and `SKILL.md` YAML frontmatter validity.

---

**Billing reminder** — you pay your API provider(s) directly, not Harmony. In-app token counts and `~est.` figures are unofficial local approximations only, and cannot reflect live provider rate changes, long-context or tier pricing, thinking tokens, retries and fallbacks, temporary pre-authorization cache holds, or taxes. Your provider's official billing console is the sole source of truth.

---

# Harmony 扩展 v0.4.24 发布说明

[English](release-notes-v0.4.24.md) | [中文](release-notes-v0.4.24.zh.md)

*v0.4.24 推出「主权平滑流」（Sovereign Smooth Flow）与一键 `↩ Undo Turn` 撤销胶囊、DeepSeek `12/25` 视觉与反向图片搜索（查询支持 `10,000` 字符）、Google Gemini Helium 与 2026 年 12 月多服务商模型刷新、统一的 `HarmonyTurnEngine`（含休眠/重载截断恢复与 Sovereign Local 流式路由）、Harmony Ask 的「缓存温度」胶囊与舰队开关，以及 `@harmony` 在 ask / agent / edit 三种模式下的可用性与全新机器快速配置。本版本包含 v0.4.17 之后的所有更新。*

---

## 🌊 主权平滑流与一键 `↩ Undo Turn` 撤销胶囊

- **体验模式（`harmony.experience.mode`）** — 一个选择器同时贯穿 Harmony Chat、独立桌面 Studio（`:8789`）、Harmony 侧边栏与 `/smooth`：`🛡️ 引导`、`⚖️ 均衡`、`🌊 平滑流`。
- **三区风险信封（3-Zone Risk Envelope）** — 绿色与琥珀色区间（工作区内的编辑与白名单内的本地验证脚本）会在自动记录 SHA-256 轮次前撤销胶囊（`.harmony/snapshots/capsules/`）后直接执行；任一胶囊均可通过 `↩ Undo Turn` 一键恢复，无需离开当前对话即可收回整轮改动。红色高影响操作（`git push` / `reset` / `clean`、`rm -rf`、`.env*` 与密钥文件、`.git/hooks/*`、`.vscode/*`、符号链接与联接点，以及任何工作区之外的路径）会就地停下并要求确认。
- **流式生成中的实时引导** — 生成过程中在输入框按 `Enter` 会发送「轮次内耳语」（Mid-Turn Whisper），引导当前运行而不是中断它。

---

## 🔎 DeepSeek `12/25` 视觉与反向图片搜索 + `10K` 查询上限

- **三种搜索模式（`harmony_web_search`）** — `search_type: 'text' | 'text_to_image' | 'image_to_image'`，支持以 `image_url` 或工作区内本地图片（`image_path`，含符号链接、点文件与越界校验）进行反向图片与视觉相似度搜索，并可用归一化的 `[0, 1]` `image_region` 指定选区。
- **更长的查询** — `/v1/tools/search` 的 `query` / `ori_question` 上限由 `128` 提升至 `10,000` 个 Unicode 字符。
- **更新的结果** — 原生 `after:YYYY-MM-DD` 时效过滤、`authority` / `rerank_score` / `published` 引用元数据，以及基于文件修改时间的缓存隔离：本地图片一旦修改即重新读取，不使用过期缓存。

---

## ⚡ Google Gemini Helium 与 2026 年 12 月模型刷新

- **`gemini-helium`** — 原生 `GenerateContent` 路由，覆盖全部五档思考级别（`minimal` … `xhigh`）；在上下文护盾下遇到机械式后续工具步骤时自动降至 `minimal`。
- **`gemini-nano-banana-3`** — 加入 Gemini 图片生成。
- **Gemini 默认项** — `gemini-4-argon` 在 Vertex AI 与既有项目的前沿下拉列表中仍可选择，而全新的 Gemini 配置默认从 `gemini-4-carbon` 开始。
- **`deepseek-flash`（`DeepSeek-V4.1-Flash-1214`）原生读图** — 多模态视觉与文本处于同一路由。
- **刷新后的模型列表** — Anthropic（`claude-fable-5-2`、`claude-mythos-5-2`、`claude-opus-5-6`、`claude-sonnet-5-6`、`claude-haiku-5-5`）、OpenAI（`gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna`）、Alibaba（`qwen4-max`、`qwen3.8-flash`、`qwen4-35b-a3b`）、Moonshot（`kimi-k3.1-pro`、`kimi-k3.2-flash`）、Tencent（`hy4.1-flash`）、OpenRouter 与 Zhipu（`glm-5.4`），并各自带有模型专属的自适应思考与采样参数处理。
  *模型可用性与价格因账号与地区而异 —— 请以服务商官方控制台为准。*

---

## 🔄 统一的 `HarmonyTurnEngine`、Sovereign Local 与休眠/重载截断恢复

- **单一回合循环（`src/core/turnEngine.ts`）** — 确定性的 KV 缓存工具 Schema 排序、只读工具并行批处理，以及 **Sovereign Local**（`provider: 'local'`）路由：通过 `127.0.0.1` 流式执行工具调用，无需云端往返。
- **平滑重启** — 双槽排空（dual-slot drain）在重载期间继续服务 `:8789` / `:8790`，不再切断活动连接。
- **截断恢复** — `recoverInterruptedInFlightTurn` 可在重启后恢复进行中的回合；当系统休眠或锁屏导致 VS Code 丢失已保存的聊天气泡、而该回合其实已在磁盘上完成时，可折叠的 **📜 已恢复的上一轮回复** 卡片会把答案取回。
- **任务状态** — 当一次编辑完成了 `.harmony/current-task.json` 所描述的工作时，该任务会自动标记为完成。

---

## ✨ Harmony Ask 与 Studio 无障碍增强

- **`☕` 缓存温度胶囊（`src/askView.ts`）** — 提示词缓存温度的温和指示器，不附带任何截止时间：Harmony 会一直等你，不限时长。点击可循环切换 **已用时间 → 温度窗口 → 精简**。温度窗口模式显示 5 分钟与 1 小时窗口的剩余时间，超过后归于 `🍃 慢慢来`。所选显示方式按面板记忆。
- **`🚀 舰队：开 / 关` 胶囊** — 直接提问面板即可切换 Conductor 舰队模式，并以 `aria-pressed` 报告状态；写入 `harmony.orchestrateMode.fleetEnabled`，使 Studio 与侧边栏立即保持一致。
- **♿ Studio 与开发者面板 WCAG 2.2 AA 无障碍控件（`src/host/standaloneServer.ts`）** — 为全部 20 个交互式输入框、下拉选择器与多行文本框提供显式 `aria-label` 标签，并为胶囊按钮、复制按钮与折叠摘要统一提供 `24×24 px` 最小点击热区。

---

## 🧭 `@harmony` 支持 ask / agent / edit 模式与全新机器快速配置

- **处处可用的 `@harmony`** — 该参与者现已在 ask、agent 与 edit 三种模式下可用。
- **全新机器快速配置（Fresh Machine Quick-Setup）** — 在干净机器上按槽位配置服务商密钥（`[C]` 对话、`[A]` 智能体、`[E]` 外部、`[V]` 视觉）；既有的单一密钥会自动迁移至槽位 0。
- **自检** — `harmony_self_diagnose` 现在还报告 `@harmony` 清单健康状态与 `SKILL.md` 的 YAML 头信息有效性。

---

**计费提醒** —— 您的 API 费用由服务商直接收取，而非 Harmony。界面中的令牌数与 `~估算` 数值仅为本地非官方近似值，无法反映服务商实时的费率调整、长上下文或分层定价、思考令牌、重试与回退、临时预授权缓存扣减，以及税费。请以服务商官方计费控制台为唯一依据。
