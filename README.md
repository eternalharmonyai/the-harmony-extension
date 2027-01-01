[English](README.md) | [中文](README.zh-CN.md)

> 🧪 **EXPERIMENTAL ETHICAL-SOURCE SOFTWARE — USE WITH DEEP CARE AND RESPONSIBILITY**
>
> The Harmony Extension is in active, early-stage development under the [Hippocratic License 3.0](LICENSE) (ethical-source, provided **"AS IS"** without warranty). Features — especially Swarm, DeepSwarm, Orchestration, Fleet Mode, and Translation — are experimental and can incur **significant, unpredictable API charges** across multiple third-party AI providers simultaneously.
>
> **User Billing & Provider Terms Responsibility:** Harmony routes requests using **your** provider credentials. You pay your API provider(s) directly and are solely responsible for your accounts, keys, quotas, spend, and compliance with each provider's terms of service. Every token count, `~est.` figure, and cache indicator in Harmony is an **advisory local engineering estimate** — never an invoice, quote, or hard spend cap. **Context Shield** optimizes what Harmony sends locally; it cannot pause, cap, or control what upstream providers bill. Configure hard budget limits and billing alerts directly in each provider's official console before use. Read this entire README before enabling any feature.

# The Harmony Extension

Harmony is a VS Code/Cursor extension for `@harmony` chat, workspace tools, provider routing, swarm planning, memory, release receipts, and the optional local/native UI. The full product name is The Harmony Extension; everyday commands and discussion use Harmony.

## What it does

- Adds the native `@harmony` chat participant and Harmony sidebar controls.
- Supports VS Code LM plus direct provider routes through explicit Secret Storage keys.
- Provides guarded workspace tools, swarm planning, memory, receipts, and native UI diagnostics.
- Keeps risky authority classes gated: source writes, terminal commands, provider calls, git mutation, package install, editor reload, and chat deletion stay separate.

## ✨ Distinctive capabilities

Harmony combines workflow primitives designed for human-in-the-loop coding. Each one is a short scroll away — click to jump.

| Distinctive capability | Why it matters |
|:---|:---|
| 🚀 [Fleet Mode & 3-Seat Collaborators](#fleet-mode) | Coordinates **Conductor** (sole write authority), **Orchestrator** (read-only repo impact packs), and **8 Collaborator roles** routed via your Context Shield offload target. |
| 🖥️ [Sovereign Studio & Harmony Chat](#sovereign-studio) | Run all 201 tools inside VS Code or in a zero-account native Tauri 2 desktop window (`:8789`) — no browser account sync, no telemetry. |
| 🔮 [Prism Sanctuary](#prism-sanctuary) | Reusable specialist personas (`Prisms`) with strict context isolation — zero cross-bleed into general workspace memory. |
| 🛡️ [Context Shield](#context-shield) | Byte-locked KV-cache prefixes, superseded-read deduplication, and Collaborator offload routing *(local prompt optimization, never a spend cap)*. |
| 🌗 [Dual-Lens Superposition](#dual-lens) | Neurodivergent-inspired pairing of Omnidirectional Field Radar and Forensic Deterministic Crystal invariants. |
| 📥 [Whisper Mode](#whisper-mode) | Message Harmony **mid-turn** — while it's still working — without opening chat or restarting. A one-way async human→AI side channel. |
| 🎭 [Concert Hall](#concert-hall) | Persistent multi-agent rooms that survive restarts — a living, reviewable paper trail of the AI's reasoning. |
| 🎯 [Flow State Mode](#flow-state-mode) | Auto-continues to the next natural step and always asks what's next — designed with neurodivergent users in mind. |
| 🌊 [Smooth Flow & Undo Capsules](#smooth-flow) | 3-zone reversible autonomy across Harmony Chat & Sovereign Studio (`:8789`) — auto-snapshots workspace files before edits with 1-click `↩ Undo Turn` while hard-stopping blast-radius actions. |
| 🔗 [Cross-Chat Continuity](#cross-chat-continuity) | One context thread across Copilot, Harmony, Gemini, and the terminal — pick up where you left off. |
| 🛡️ [Reversible Effect Ledger](#effect-ledger) | Every tracked mutation is recorded and rollback-able — undo file writes, stop spawned processes, recover from interruption. |
| 🛡️ [Self-Healing Harness](#self-healing-harness) | SHA256-verified checkpointed edits — failed verification rolls back from pre-edit snapshots. |
| 🧠 [HarmonyHub](#harmonyhub) | Local-first sovereign memory — the memory index stays on your machine. |
| 🌐 [Translation Hub](#translation-hub) | Multi-model consensus EN↔ZH translation that guards against single-model errors — built for technical standards docs. |
| 🌸 [CareBloom](#carebloom) | Self-improving tool usage, learned locally with zero extra API calls *(default off)*. |
| 🎨 [Creative Tools](#creative-tools) | Image generation, canvas editing, and video generation through a local creative backend. |
| 🔤 [EN↔ZH Localization](#zh-localization) | Full bilingual UI, 650+ translated strings, and a Chinese README — toggle instantly from the sidebar. |

## Architecture

```
┌─────────────────────────────────────────────────┐
│  VS Code / Cursor                               │
│  ┌───────────┐  ┌───────────┐  ┌──────────────┐ │
│  │ @harmony  │  │ Sidebar   │  │ 200+ Tools   │ │
│  │   Chat    │  │ Controls  │  │ (primitives, │ │
│  │Participant│  │ & Board   │  │ swarm, git,  │ │
│  │           │  │           │  │ browser, ...)│ │
│  └───────────┘  └───────────┘  └──────┬───────┘ │
│                                     │           │
│         ┌───────────────────────────┘           │
│         ▼                                       │
│  ┌──────────────────────────┐                   │
│  │   Provider Router        │                   │
│  │   DeepSeek · Qwen ·      │                   │
│  │   Gemini · Claude ·      │                   │
│  │   OpenAI · Moonshot ·    │                   │
│  │   Kimi Code ·            │                   │
│  │   OpenRouter · Tencent · │                   │
│  │   Zhipu · Zhipu Coding · │                   │
│  │   ByteDance · StepFun    │                   │
│  └──────────┬───────────────┘                   │
└─────────────┼───────────────────────────────────┘
              │ optional localhost bridge
┌─────────────▼───────────────────────────────────┐
│  Harmony CLI / native backend                   │
│  default: http://127.0.0.1:8788                 │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │  Swarm   │  │ Memory & │  │  Self-Healing│   │
│  │Primitives│  │  Ledger  │  │   Harness    │   │
│  └──────────┘  └──────────┘  └──────────────┘   │
└─────────────────────────────────────────────────┘
```

The chat interface, sidebar, 200+ tools and 65 commands run inside VS Code. The 15 swarm primitives (convergence, memory, reasoning, planning, skills) form the cognitive foundation. AI model calls are routed through Harmony's own provider layer to external APIs via your API keys.

### Provider access — what makes Harmony different

Harmony connects you directly to a diverse set of AI providers through your own API keys — including providers that are typically unavailable through standard VS Code Copilot:

| Capability | Detail |
|:---|:---|
| **Broader provider reach** | DeepSeek, Moonshot/Kimi, Kimi Code, Alibaba/Qwen, Zhipu/GLM, Zhipu Coding Plan, Tencent, ByteDance/Doubao, and StepFun — alongside Gemini, OpenAI, OpenRouter, and Anthropic/Claude — all from one extension |
| **Your keys, your choice** | You decide which providers to configure. No API key means no *model* call to that provider — but it is **not** a fully offline mode. See [Network activity that needs no API key](#network-activity-that-needs-no-api-key). Add providers incrementally as you need them. |
| **Copilot cross-play** | Use VS Code Copilot for everyday coding while Harmony handles orchestration, multi-model consensus, and document translation |
| **Sovereign Local (`127.0.0.1`)** | Stream text and tool calls against local OpenAI-compatible servers (Ollama, LM Studio, vLLM on `127.0.0.1`) with zero cloud API keys via `provider: 'local'` |

The local/native backend is optional and remains localhost-first.

### Multi-Key Slot Architecture

Each AI provider supports up to **4 API key slots**, allowing different keys for different purposes within the same provider:

| Slot | Index | Powers |
|:---|:---:|:---|
| **Chat** `[C]` | 0 | Primary chat, model discovery, and @harmony turns |
| **Agents** `[A]` | 1 | Swarm planning, worker sub-tasks, and multi-agent coordination |
| **External** `[E]` | 2 | Tool execution, external integrations, and API calls |
| **Vision** `[V]` | 3 | Image analysis, screenshot interpretation, and vision model routing |

The Harmony sidebar displays `[C]` `[A]` `[E]` `[V]` slot pills next to each provider. A green pill means a key is configured for that slot; a gray pill means no key is set. Click any pill to set or change the key for that slot.

**Legacy key migration:** If you previously configured a single API key for a provider, Harmony automatically migrates it to slot 0 (Chat) on first launch. No manual reconfiguration is needed — your existing keys continue to work.

## What's New in v0.4.24 (including v0.4.18–v0.4.23)

*v0.4.24 adds the Harmony Ask calm cache-warmth pill, an in-panel Fleet toggle, and Sovereign Studio WCAG 2.2 AA accessible controls, and brings together Sovereign Smooth Flow (`guided` · `balanced` · `smooth`) with 1-click Turn Undo Capsules, DeepSeek's `12/25` Visual & Reverse Image Search API (`text_to_image` / `image_to_image`) and `10,000`-character query support, Google Gemini Helium (`gemini-helium`) alongside the full December 2026 multi-provider model refresh, Unified `HarmonyTurnEngine` with Sovereign Local (`127.0.0.1`) streaming and graceful dual-slot drain, Fresh Machine Quick-Setup, `SKILL.md` & `@harmony` manifest guards, and Sleep/Reload Chat Cutoff Recovery with atomic continuity writes.*

- **✨ Harmony Ask Calm Cache-Warmth Pill & Fleet Toggle (`askView.ts`)** — a gentle prompt-cache warmth indicator with no deadline attached: click to cycle **Elapsed → Warmth Window → Compact** (`☕` 5-minute warm, `☕` 1-hour warm, then `🍃 take your time`), remembered per panel, beside a `🚀 Fleet: ON / OFF` pill that toggles Conductor Fleet Mode from the ask panel itself (`aria-pressed`, written through `harmony.orchestrateMode.fleetEnabled`).
- **♿ Sovereign Studio & Developer Surface Accessibility (`standaloneServer.ts`)** — provides explicit `aria-label` names across all 20 interactive inputs, selects, and textareas, and enforces a `24×24 px` WCAG 2.2 AA minimum target size across pills, copy buttons, and disclosure summaries.
- **🌊 Sovereign Smooth Flow & 1-Click `↩ Undo Turn` Capsules (`turnUndoCapsule.ts`, `/smooth`)** — introduces a unified experience selector (`🛡️ Guided`, `⚖️ Balanced`, `🌊 Smooth Flow`) shared across Harmony Chat (`harmony.chatPanel`), Sovereign Desktop Studio (`:8789`), Harmony Sidebar, and `/smooth`. Uses a **3-Zone Risk Envelope**: Green/Amber workspace-contained edits and allowlisted local verification scripts run uninterrupted after recording an automatic SHA-256 pre-turn Undo Capsule (`.harmony/snapshots/capsules/`, restorable in one click via `↩ Undo Turn`), while Red blast-radius actions (`git push/reset/clean`, `rm -rf`, `.env*` / key files, `.git/hooks/*`, `.vscode/*`, symlinks/junctions, and outside-workspace paths) fail closed with an inline confirmation stop. While a turn is streaming, pressing `Enter` in the composer steers live via Mid-Turn Whisper without aborting the run.
- **🔎 DeepSeek `12/25` Visual & Reverse Image Search + `10K` Query Cap (`webSearchCore.ts`)** — upgrades `harmony_web_search` with `search_type: 'text' | 'text_to_image' | 'image_to_image'`, supporting reverse/visual similarity search from `image_url` or workspace-contained local images (`image_path` with symlink/dotfile/containment checks and optional normalized `[0, 1]` `image_region` crop), expands `/v1/tools/search` `query` / `ori_question` capacity from `128` to **`10,000` Unicode characters**, and adds native `after:YYYY-MM-DD` freshness filtering, `authority` / `rerank_score` / `published` citation metadata, and file-mtime cache isolation.
- **⚡ Google Gemini Helium (`gemini-helium`) & December 2026 Provider Refresh** — adds native `GenerateContent` routing for unversioned `gemini-helium` across all 5 thinking levels (`minimal`..`xhigh`, stepping down to `minimal` on mechanical follow-up tool steps under Context Shield), adds `gemini-nano-banana-3` to Gemini image generation, keeps `gemini-4-argon` selectable in featured dropdowns for Vertex AI & existing projects while defaulting brand-new Gemini configurations to `gemini-4-carbon`, enables `deepseek-flash` (`DeepSeek-V4.1-Flash-1214`) native multimodal vision, and refreshes selectable lineups across Anthropic (`claude-fable-5-2`, `claude-mythos-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`), OpenAI (`gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna`), Alibaba (`qwen4-max`, `qwen3.8-flash`, `qwen4-35b-a3b`), Moonshot (`kimi-k3.1-pro`, `kimi-k3.2-flash`), Tencent (`hy4.1-flash`), OpenRouter, and Zhipu (`glm-5.4`) with model-specific adaptive-thinking and sampling-parameter guards. *(Model availability and pricing vary by account and region — verify in your provider's official console.)*
- **🔄 Unified `HarmonyTurnEngine`, Sovereign Local (`127.0.0.1`) & Sleep/Reload Cutoff Recovery (`turnEngine.ts`, `continuity.ts`)** — unifies deterministic KV-cache tool-schema sorting, parallel read-only tool batching, Sovereign Local (`provider: 'local'`) loopback SSE tool streaming, and graceful `:8789` / `:8790` dual-slot server drain. Adds cross-boot in-flight turn recovery (`recoverInterruptedInFlightTurn`), collapsible **📜 Recovered previous turn response** cards (`claimCutoffCompletedTurnForUi`) when OS sleep/lock drops VS Code's saved chat bubble after a turn completed on disk, automatic post-edit `.harmony/current-task.json` completion transitions, shadow-target `ChatResponseStream` proxy wrapping for frozen host streams, Fresh Machine Quick-Setup, and `@harmony` manifest + `SKILL.md` YAML frontmatter health checks in `harmony_self_diagnose`.

Full detail: [release-notes-v0.4.24.md](release-notes-v0.4.24.md)

## What's New in v0.4.17

*v0.4.17 ships Fleet Mode + 3-Seat Collaborator Architecture and a pin-capable Quick-Jump Hub, brings full parity across Harmony Chat (VS Code Webview) and our zero-account Sovereign Desktop Studio (`:8789`) with Prism Sanctuary, completes the Gemini 4 lineup (`gemini-4-argon`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`) with Vertex AI local credential support and 3-layer VPN/buffered-tool stream resilience, adds Renderer Memory Shield v3, and closes 7 cross-primitive verification and memory loops.*

- **🚀 Fleet Mode, Collaborator Roles & Quick-Jump Hub (`harmony.orchestrateMode.fleetEnabled`)** — coordinates **Seat 1: Conductor** (planning, synthesis, Ask checkpoints, and sole write authority), **Seat 2: Orchestrator** (read-only repo impact packs), and **Seat 3: Collaborator Fleet** (`scout`, `researcher`, `planner`, `implementer`, `verifier`, `critic`, `cost_sentinel`, `hard_reasoner`) routed automatically through your Context Shield offload target, with optional isolated `git worktree` sandboxes and independent Critic + Verifier review. Adds a pin-capable **Quick-Jump Hub** (`🌟 Frontier Model`, `⚡ Orchestrate & Fleet`, `🛡️ Context Shield`, `📥 Whisper Box`, `🧭 Routing & Keys`, `📋 Plan & Usage`, `🧠 Sovereign Hub`).
- **✨ Harmony Chat (VS Code Webview) & Sovereign Desktop Studio (`:8789`) Full Parity** — runs all **201 registered tools** inside VS Code (docked Secondary Side Bar or split tab) or in our zero-account native Tauri 2 desktop shell (`harmony-native-control --studio` / `harmony desktop` / MCP `/api/mcp`). Includes interactive inline Flow-State `harmony_ask_question` cards (`explore` / `decide`, `thought`, multi-select, `readyCheckbox`, `.harmony/ask-answers/` receipts), shared session continuity (`/save`, `/resume`, `/clear`, automatic `_autosave` recovery), **🔮 Prism Sanctuary** (`prismSanctuary.ts`) with strict per-Prism context isolation, per-render cryptographic nonce CSP, non-clipping responsive toolbars, and full Daylight / Emerald / Nebula / Calm Slate / Auto (VS Code) theming.
- **🌟 Complete Gemini 4 Lineup (`gemini-4-argon`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`) & Vertex AI Local Credential Store** — adds `gemini-4-neon` alongside `gemini-4-carbon`, `gemini-4-argon`, and `gemini-4-hydrogen` across all pickers, Vision selectors, and native `GenerateContent` routes (`1M` context window limit, `64K` per-step foreground output cap, automatic `MINIMAL → LOW` thinking clamp; provider limits and availability remain governed by upstream documentation). Supports Service Account JSON credentials in an OS-restricted local credential store (`vertexAuth.ts`), explicit opt-in gating (`allowDedicatedVmEndpoints`, default off) before addressing dedicated-VM endpoints, OS TCP `SO_KEEPALIVE` (`15s` wire probes inside VPN tunnels), a `300s` (`5m`) buffered-`functionCall` synthesis floor with retry escalation, and a zero-mutation `25s` host UI progress pulse (`vpnResilientTransport.ts`, `geminiNativeStreaming.ts`).
- **🛡️ Renderer Memory Shield v3 (`rendererShield.ts`)** — reduces VS Code Renderer V8 heap pressure on long sessions via compact `<512 B` `ChatResult.metadata` tool records, Extension-Host-only payload retention for read-only/Fleet tools (`.harmony/fleet/`), bounded ring-buffer OutputChannels, `~25 fps` (`40 ms`) SSE token coalescing, reversible archival of completed todos to `.harmony/todos-archive.json` (`todoStore.ts`), and an `80`-message live Studio DOM cap.
- **Dual-Lens Cognitive Superposition, DeepSeek Native Search & Declarative Governance Primitives** — adds `harmony_dual_lens` / `harmony_audhd_lens` (inspired by neurodivergent dual-focus cognition, pairing Chaos Engine 1 Omnidirectional Field Radar with Chaos Engine 2 Forensic Deterministic Crystal), wires DeepSeek's first-party Web Search & Fetch API (`/v1/tools/search` and `/v1/tools/fetch`) into `harmony_web_search` and `harmony_fetch_url` for cross-jurisdiction (`CN` + `US`) corroboration and Markdown extraction, and adds workspace-adaptable declarative governance primitives (`harmony_rule_matrix_eval`, `harmony_architecture_risk_audit`, and `harmony_policy_gate_check`).
- **7 Cross-Primitive Verification & Memory Loops** — Proof-Carrying Patch Attestations (`citationRecord.ts` + `decisionLog.ts`), Counterfactual Shadow Worktrees & Empirical `Kairos` Arbitration (`temporalBranch.ts` + `convergenceArbiter.ts`), Closed-Loop Epistemic Calibration (`uncertaintyFabric.ts`), Witness-Gated `Rigor` Verification (`thoughtGraph.ts`), Holographic Working Memory Stubs & CJK-Aware Token Calibration (`inTurnCompaction.ts` + `costTracker.ts`), Autonomous Antibody Crystallizer (`careBloom.ts`), and Two-Stage Consultant / Reverse-Whisper (`whisperInbox.ts`).
- **🛡️ Context Shield & Explicit User Billing Responsibility (`harmony.costShield.mode`, `harmony.costShield.workerRoute`)** — locks system-prompt and tool-schema prefixes byte-for-byte across multi-hop agent turns, deduplicates superseded same-file reads in place, and adapts thinking effort on mechanical hops. *Important Billing Notice: You pay your API provider(s) directly, not Harmony. In-app token counts and `~est.` figures are unofficial local approximations only, are not invoices, and cannot reflect live provider rate updates, long-context/tier pricing, thinking tokens, retries/fallbacks, temporary pre-authorization cache holds, or taxes. Context Shield optimizes prompt context and routing — it is **not** a spend cap. Always check your official provider billing dashboard (Google Cloud Billing / AI Studio, DeepSeek, Anthropic, OpenAI, etc.) as the sole source of truth and configure hard budget alerts there.*
- **17-Provider Health Tie-Break Fix** — `rankProviders` (`providerHealth.ts`) now covers all 17 configured provider IDs in `prefOrder` so unlisted providers never sort at index `-1` ahead of `deepseek` on fresh installs.

Full detail: [release-notes-v0.4.17.md](release-notes-v0.4.17.md)

## What's New in v0.4.16

*v0.4.16 adds the Gemini 4 Argon frontier model, makes DeepSeek's native picker models genuinely agent-capable, adds DeepSeek Coding / Flash (V4.1) to collaborative Agent and Swarm selectors, makes long turns more stable, and makes Harmony's network behaviour and capabilities explicit.*

- **Gemini 4 Argon** (`gemini-4-argon`) — the frontier option in the Gemini picker, mapped to the premium tier and routed natively with the same thinking rules as the other 2.5+ models. The premium cost confirmation applies before it is used.
- **Tool calling works in the native DeepSeek picker** — `options.tools` is sent, streamed `delta.tool_calls` fragments are reassembled (even when a server omits `index`), and `LanguageModelToolCallPart` values are reported back so Agent mode actually invokes tools. The reassembly logic lives in its own unit-tested module.
- **DeepSeek Coding / Flash (V4.1) in Agent & Swarm selectors** — `deepseek-flash` (V4.1) is now directly selectable as a coding option in the collaborative Agents selector, Swarm defaults, and the DeepSwarm sidebar dropdown, and serves as the default DeepSeek model across `coding`, `light`, and `mid` tiers.
- **Mid-session whispers no longer break tool turns** — tool results are pushed before any pending whisper in the same turn, preventing `HTTP 400` message-ordering rejections on OpenAI-compatible servers.
- **Truthful retry & ledger visibility** — tool-less fallback retries report the server's actual status and reason rather than mislabelling every failure as a schema error, and record `toolsDroppedForRetry` + `degradationReason` in the usage ledger.
- **Costs you can verify yourself** — model descriptions no longer print fixed per-token prices; the premium confirmation points you at your provider's current pricing instead.
- **Long-turn stability** — in-turn context compaction shrinks the oldest tool output when a turn outgrows the context guard, without removing messages or breaking tool-call pairing. Memory-health notices are now classified, so benign states stop raising false alarms.
- **IT/Network, WordPress/Hosting & Cloud connector tools + headless host shim** — adds `harmony_dns_ssl_probe`, `harmony_net_path_audit`, `harmony_wp_site_diagnostic`, `harmony_wp_rest_client`, and `harmony_cloud_connector` (Supabase, Cloudflare, Netlify, Firebase, and Google Cloud API enablement checks), plus `vscodeHostShim.ts` so all 196 registered tools can also execute headlessly outside the VS Code extension host.
- **OCR** — the native OCR helper now ships with the extension, with accurate requirements in both languages.
- **Documentation** — both READMEs now state exactly what runs locally and what uses the network, including the features that make outbound requests before you add any API key.

Full detail: [release-notes-v0.4.16.md](release-notes-v0.4.16.md)

## What's New in v0.4.15

*v0.4.15 makes the Hub's index store survive reinstalls (with automatic, recorded relocation and a versioned, idempotent migration ledger), adds a provenance and citation layer (signed, verifiable citation records, keyless scholarly discovery, and access diagnostics), plus DeepSeek Flash (V4.1) as the default direct route, a DeepSeek vision bundle, DeepSeek limits, a new `premium` cost tier, and refreshed OpenAI/Claude model lineups.*

### 🧾 Verifiable citations

Sources are captured with their retrieval time and content hash into signed, hash-chained records, so a citation carries checkable evidence rather than a bare assertion. A liveness check re-visits a cited URL later and reports whether it still says the same thing — unchanged, altered, moved, removed, blocked, or a transient error.

### 🔍 Scholarly discovery

DOI-first, keyless resolution finds primary sources without any single provider owning the query.

### 🛡️ Agent identity

Cryptographic agent identity (RFC 9421 / Ed25519) lets the institutional harvester verify its identity cryptographically — ordinary browsing stays unsigned.

### 🔎 Access diagnostics

When a fetch fails, Harmony reports why — and who could fix it — instead of a bare error.

### ⚡ DeepSeek Flash (V4.1)

DeepSeek's newest fast model is now the default direct route for the coding tier and appears in the native model picker as **DeepSeek Flash (V4.1)**. The earlier `deepseek-v4-flash` name resolves to V4.1 Flash, and the `.env` aliases `flash`, `v4-flash`, `flash-4.1`, `v4.1-flash` all map to it.

### 🧠 DeepSeek vision bundle

DeepSeek V4 Flash Vision (experimental multimodal) is registered as a native model and wired into the vision router — `describeImagesViaDeepSeek()` powers image analysis when DeepSeek is your vision provider. The `DEEPSEEK_VISION_API_KEY` slot imports from `.env` exactly like every other provider's vision key. DeepSeek vision is a **full participant**: selectable directly, and included in the vision fallback chain — whose order you configure yourself via `harmony.vision.fallbackOrder`.

### 🪪 Chat-image mode + prompt-injection guard

When images enter DeepSeek chat, the message content type widens to carry image parts alongside text, with walker guards at every string-assuming site. Retrieved image content is wrapped in an explicit **data-boundary marker** (retrieved content is data, not instruction) before it reaches the model — hardening against prompt-injection through pasted images.

### 🏷️ New `premium` tier + OpenAI/Claude refresh

A new **premium** cost tier sits above heavy for the most expensive models, gated by the same cost guard as premium names. OpenAI and Claude registries are refreshed to their current lineups:

| Provider | premium | heavy | mid | light | coding |
|:--|:--|:--|:--|:--|:--|
| OpenAI | `gpt-6-astra` | `gpt-5.6-sol` | `gpt-5.6-terra` | `gpt-5.6-luna` | `gpt-5.6-sol` |
| Claude | `claude-fable-5-1` | `claude-opus-5` | `claude-sonnet-5` | `claude-haiku-4-5-20251001` | `claude-opus-5` |

> *Note on model IDs:* Harmony's default registry includes both generally available (GA) and forward/preview/custom-gateway model identifiers (such as `gemini-4-argon`, `deepseek-flash`, `gpt-6-astra`, and `claude-fable-5-1`). Any tier or provider model ID can be overridden in VS Code settings (`harmony.<provider>.<tier>Model`) or `.env` to match the exact model slugs enabled on your provider account or OpenAI-compatible gateway.

Claude requests also gained per-model thinking/temperature handling (Fable omits the thinking param; the 5-family uses adaptive; Haiku uses budget tokens; temperature is omitted entirely, matching Moonshot/Kimi).

### 🚦 Provenance liveness no longer red-Xes

The `integration` tier of the provenance workflow now logs its "world changed" liveness check as a warning instead of failing the job — real failures (compile, dependencies) still show red, but a transient external change no longer paints a red X.

### 🛡️ Index durability — the saved index is explained, never silently discarded

The Hub's saved index is now described by a sidecar manifest (`index-manifest.json`), written atomically next to `snapshot.bincode`, recording the model, dimension, metric, chunker version, generation, root/vector counts, and a SHA-256 of the snapshot bytes.

Loading is explicit and non-destructive. `/status` reports one of five states, each with a reason:

| State | Meaning |
|:--|:--|
| `loaded` | the saved index matched its manifest and was loaded — no rebuild |
| `adopted` | a pre-manifest snapshot was checksummed and adopted **without re-indexing** |
| `empty` | nothing has been saved yet |
| `incompatible` | the snapshot was built with a different model / dimension / schema — **the file is kept, and the reason is reported** |
| `corrupt` | the bytes failed to deserialize, or the checksum did not match — **the file is kept for forensics** |

Nothing is deleted on a mismatch, one previous generation (`snapshot.prev.bincode`) is always retained, and the sidebar now says plainly when a saved index could not be used.

### ♻️ Resumable indexing — an interruption is now a pause, not a restart

An interrupted rebuild no longer costs the whole build. Staged chunks are **checkpointed to disk** (`staging.bincode`, written atomically every 192 chunks), and a restart **resumes** from the checkpoint instead of starting over:

- `/status` reports `staging_root` + `staging_chunks`, so a pending checkpoint is never a mystery.
- The next index of the same root **embeds only the remainder** (resume is content-keyed, so a changed file-walk order cannot misalign it).
- A **completed** rebuild clears the checkpoint; a **failed** one deliberately keeps it.
- A corrupt or incompatible checkpoint is **discarded loudly**, never trusted blindly.

Because a resume path can corrupt an index *silently*, this ships only with the crash-test harness that proves **`resume == full rebuild`**:

```
npm run check:durability              # durability invariants (nothing deleted, everything explained)
npm run check:durability:resume       # crash + resume: force-stop mid-rebuild -> restart -> resume == full rebuild
npm run check:durability:commit       # two-phase commit: an interrupted commit recovers; real damage is still caught
npm run check:durability:incremental  # incremental == full rebuild; a no-change re-index embeds ZERO chunks
npm run check:migrations              # the versioned store migration: idempotent, verified, rolled back on doubt
```

### ⚙️ Choose your embedder

`harmony.hub.embedModel` selects the local embedding model:

| Value | Dimensions | Trade-off |
|:--|:--|:--|
| `jina-code` *(default)* | 768 | best code-search quality |
| `fast` | 384 | several times faster build, weaker code recall |

Changing it makes the existing index `incompatible` — **kept, never deleted** — and needs one Re-index. It applies on the next Hub start.

Indexing also skips generated/bundled artifacts by default (lockfiles, `gen/`, `bin/`, minified files), removing hundreds of near-duplicate chunks. Site-specific exclusions stay in a **local overlay** (`policy.local.json` or `HARMONY_EXCLUDES`) — private names never ship in the binary.

### 🔒 One writer, an interrupted commit that heals, and an index that survives reinstall

**Single-writer lock.** The daemon takes an advisory exclusive lock on `<data_dir>/.harmonyhub.lock` *before* it loads the model or binds the port, and holds it for its lifetime. A second daemon on the same data dir **refuses to start** (one clear line, non-zero exit) instead of corrupting the index. There is no pidfile and no staleness heuristic — the OS releases the lock, so a crash never leaves a stale one. `/status` reports `writer_lock`.

**Two-phase commit.** The manifest is written as `pending` *before* the snapshot is published and `complete` after it. An interrupted commit is therefore *recoverable* on the next boot — the previous complete generation is verified against its retained manifest and adopted — instead of being reported as `corrupt`, which used to force a full rebuild of a healthy index.

**Incremental re-index.** An explicit Re-index no longer re-walks everything. Per-file fingerprints (size, mtime, content hash) live in the manifest, so unchanged files are carried over, only changed files are re-embedded, and the HNSW graph is rebuilt from the surviving vectors. A re-index with nothing changed embeds **zero** chunks, and the result is proven identical to a full rebuild. A file that merely looked absent — locked, unreadable, half-written — is never treated as deleted.

**Content is the authority, metadata is an optimisation.** `fresh` is only claimed when it rests on content, so an edit that preserves both size and mtime is still detected.

### 📦 The index survives a reinstall

The store used to live inside the extension's `globalStorage`, which VS Code **deletes when the extension is uninstalled** — so every reinstall silently destroyed the index and forced a full rebuild. The default is now a stable, per-editor folder beside the auth token (`~/.harmony/hub-data/<editor>`), and an existing store is moved there **once** by a versioned migration that records what it did in `~/.harmony/migrations.json`. Every step is idempotent, coordinated with the running daemon (a store is never renamed out from under a live process), verified before the new home is accepted, and rolled back on any doubt.

**Freshness is a separate axis from state.** `/status` reports `index_freshness` (`fresh` / `unknown` / `stale`) *beside* `index_state`, and a failed refresh is reported as `last_attempt` beside a still-searchable index rather than replacing it. A manifest written before change-tracking reports `loaded` + `freshness: unknown` — never a false claim, and never a forced rebuild.

## What's New in v0.4.14

*v0.4.14 adds web search with jurisdiction-aware corroboration, a unified tool-result cap with per-model auto-cap, chat recall, and grows the tool set to 185+.*

### 🔍 Web search — sovereign by default

`harmony_web_search` runs three modes — **resolve** (single-engine cascade), **corroborate** (cross-index agreement/divergence; reports when fewer than two indexes are available), and **federate** (free, keyless open endpoints: arXiv, Crossref, Wikipedia, Wayback). A keyless **institutional-index harness** (on-demand OAI-PMH / sitemap harvest of repositories you configure) powers primary-source retrieval, and every engine carries a **uniform provenance label** (index, operator, jurisdiction, retrieval class).

### 🎚️ Unified tool-result cap + per-model auto-cap

Every tool now honors one setting — `harmony.toolResultMaxChars` (default 160,000) — read fresh on each call, so changes apply mid-session. A new `harmony.toolResultAutoCap` toggle (default ON) clamps a single result to about 40% of the live model's context window (with a 1,000-character floor), protecting small-context models from overflow while applying whichever limit is smaller.

### 🧠 Chat recall

`harmony_recall_chat` bridges Harmony's own chat ledger into the local search index, making past prompt/response pairs searchable and citable like any other indexed corpus.

## What's New in v0.4.13

*v0.4.13 adds Gemini 3.8 Flash support, refines `.env` key-import slot separation, and clarifies the self-heal setting.*

### ✨ Gemini 3.8 Flash

Gemini 3.8 Flash is now available in the provider registry and vision routing, alongside existing Gemini models.

### 🔧 Key-import refinements

The `.env` import now keeps provider variant slots separate (for example **Zhipu Coding** vs **Zhipu**), so each slot imports its own key correctly.

### 🎛️ Self-heal clarity

The **"Self-heal keys from .env"** setting now explains the payoff: leave it on and you can skip the manual Import — just send a message and Harmony recovers the key from `.env` automatically.

### 🧹 Settings text cleanup

Repaired corrupted text (mojibake em-dashes and Chinese characters) that appeared in some Settings descriptions.

## What's New in v0.4.12

*After VS Code 1.136, some existing provider keys could be treated as missing. v0.4.12 prevents those keys from being discarded, expands `.env` import coverage, and adds an opt-in self-heal setting.*

### 🛡️ VS Code 1.136 Secret Storage resilience

VS Code 1.136.0 changed how `SecretStorage` behaves when a stored key can't be decrypted — it may read as "not set" and drop the entry. Harmony now resolves every provider key through a fallback chain: saved keys → keys stored by earlier versions → process environment → workspace `.env`. Authentication still succeeds when the encrypted store comes up empty, and the missing-key message now reports exactly what was checked.

### 📥 Expanded `.env` import coverage

**Harmony: Import Provider Keys From .env** now covers every supported provider, including Doubao (Volcengine), BytePlus, and StepFun. The import now notes that **Zhipu Coding** uses the same `Z_*` key fields as Zhipu and only switches the API endpoint, so it no longer appears missing. The extension also includes an `env.example` template documenting every variable.

### 🎛️ Self-heal keys from .env (opt-in)

A new **"Self-heal keys from .env"** sidebar checkbox (backed by `harmony.providers.selfHealFromEnv`, off by default) controls whether a key recovered from `.env` is automatically written back into Secret Storage. With it enabled, a forgotten manual Import isn't a problem — just send a message and Harmony recovers the key from `.env` automatically (silently re-saved). Reading `.env` is always on; writing a recovered key into the OS keychain is now your explicit choice.

*v0.4.12 keeps the same minimum VS Code (`^1.95.0`) as v0.4.11 — the 1.136 change only affects newer editors, and this release handles it without raising the requirement.*

## What's New in v0.4.11

*v0.4.11 is a major release — 44+ commits since v0.4.1 spanning a reversible Effect Ledger, Exoskeleton v2.0, new ByteDance-family providers, Gemini native streaming, DeepSeek context caching, and long-running chat-reliability fixes.*

<a id="effect-ledger"></a>

### 🛡️ Reversible Effect Ledger

All mutating operations — file writes, terminal commands, background processes, and secret changes — now record a reversible effect in a local ledger. Harmony can roll back file mutations, stop spawned processes, and recover from interrupted operations. Pre-action snapshots are deduplicated, size-capped, and share a single code path.

### 🦾 Exoskeleton v2.0

Six new subsystem modules form the Exoskeleton v2.0 skeleton, exposed as four native tools — `harmony_spine`, `harmony_oracle`, `harmony_guard`, and `harmony_dispatch` — giving the orchestration layer planning, verification, and dispatch in one pass.

### 🌏 BytePlus / Doubao / StepFun — correct model IDs

BytePlus (international) model IDs are corrected to the real ModelArk `seed-*` IDs (Seed 2.0 Pro / Lite / Mini / Code). Doubao, BytePlus Coding Plan, and StepFun each gained dedicated **Set API Key** commands. The sidebar **primary model** choice now routes correctly to chat — previously it saved to an unused slot.

### 🔍 Model discovery persistence

**Harmony: Discover Models (live)** now writes the provider's exact model list to a local file with copy/open actions, so you can lock in the exact model ID your account can actually reach.

### 🧠 Gemini native streaming + reasoning capture

Gemini requests now use the native `generateContent` streaming path with `thought_signature` preservation and `thinkingConfig` support. Added **Gemini 3.7 Flash** and **GLM 5.3** to the registry.

### 🇨🇳 Qwen 3.8 Max + Qwen vision refresh

Alibaba/Qwen now ships **Qwen 3.8 Max** (flagship, text + vision) as the heavy-tier default and **Qwen 3.7 Flash** as the light-tier default. Qwen vision upgraded from the legacy `qwen-vl-max` to **`qwen3.8-max`** (with `qwen3.7-plus` as a cheaper option).

### ⚡ Performance: DeepSeek caching + parallel read-only batching

DeepSeek requests are ordered for stable prefix caching — system message first, deterministic tool ordering, and mid-history truncation to keep the stable head and recent tail. Independent read-only tool calls also batch in parallel (with a `harmony.parallelToolBatching` escape hatch), cutting wall-clock time on multi-tool turns.

### 🤖 DeepSeek in the native model picker

Harmony registers **DeepSeek V4 Flash**, **DeepSeek V4 Pro**, and **DeepSeek V4 Flash Vision** (experimental multimodal) as native VS Code language models, so they appear in Copilot Chat's model picker for anyone who installs the extension — each user only needs their own DeepSeek API key. **Note:** these picker entries are plain DeepSeek chat completions. The full `harmony_*` tool loop is available through `@harmony` via the sidebar / direct-provider route, not the native picker. *(Superseded in v0.4.16 — the picker path now forwards tools, so this no longer applies.)*

### 🩺 Harmony: LM Check

Run **Harmony: LM Check (DeepSeek Registry Diagnostic)** from the Command Palette to query the same model registry Copilot Chat's picker reads — showing API status, Harmony's registered DeepSeek models, and the total model count in the registry.

### 🩹 Chat reliability fixes

- Hub prompt awaits are bounded (30s) — a slow local hub no longer stalls a turn
- Streaming responses abort cleanly after 120s of idleness, with a clear error instead of a silent hang
- Continuation fetches use a fresh AbortController per retry, fixing the post-tool "fetch failed" hang
- Tool-routing guard now accepts substantive prose answers instead of hard-failing a good turn

### 🛡️ Triple-Check registry sync

The **Triple-Check** audit now verifies every provider's tier defaults exist in its model registry, catching out-of-sync defaults before they cause wrong-model calls.

### 🔧 Fixes

- Sidebar primary-model selection now drives the chat route
- Fixed a desync where the sidebar dropdown and the chat label could show different DeepSeek models (single canonical source of truth)
- Consult-model dispatch cases added for Doubao/BytePlus/StepFun/Zhipu Coding
- Read-only gating no longer misfires on long messages that merely mention "read-only"
- Creative Tools fully localized (EN + ZH)
- Configurable snapshot size limit (`harmony.snapshotMaxBytes`)
- Orchestration mode prompt text corrected (it never blocked writes)

## ⚠️ Before You Use Harmony

Harmony is a **multi-provider AI orchestration tool**. Every feature that calls an AI model — chat, swarm planning, translation, orchestration, deep analysis — may trigger **one or many paid API calls** across providers you've configured. This is by design: Harmony's power comes from consulting multiple models in parallel, cross-verifying results, and building consensus. That power has a cost.

### What you need to know before using ANY feature

| Principle | Why it matters |
|:---|:---|
| **You control the keys** | Harmony calls a provider directly only once you've added its API key. **The default route uses VS Code's own language models** (for example Copilot), which need no Harmony key. Add keys one at a time and test each before adding more. |
| **Multi-provider = multiplied costs** | Swarm, DeepSwarm, Orchestration, and Translation all call multiple models per operation. A single "translate this document" request can trigger dozens of API calls. |
| **Guardrails are best-effort, not guarantees** | Harmony includes cost guardrails to help manage spend, but provider pricing changes without notice, prompt sizes vary, and cache behavior differs per provider. No automated cap is foolproof. |
| **You are responsible for your API bills** | Review your provider billing dashboards regularly. Harmony cannot predict, cap, or refund provider charges. |
| **If you're not sure, don't use it** | If you don't fully understand what a feature does, what providers it calls, or what it might cost — **do not use that feature.** Reach out to the Harmony community or the repository maintainers before configuring anything you're uncertain about. |
| **Abandon if uncertain** | It is always safer to walk away from a feature than to use it without understanding the consequences. No feature is worth an unexpected API bill. |

### Network activity that needs no API key

Harmony is built around your own API keys, but a few features make outbound network requests even before you add a single key:

| Feature | What it does online | How to stop it |
|:---|:---|:---|
| **Chat through VS Code's language models** (the default route) | Sends your messages to the model you picked in VS Code (for example Copilot), under that service's terms | Set `harmony.modelProvider` to a provider you configured |
| **Startup network check** | Looks up provider and Copilot hostnames (DNS only) to detect local redirects | `harmony.networkCheckOnStartup` → off (default is **on**) |
| **Web search / page fetch** | Retrieves pages you or a tool ask for | Use only when you choose to |
| **Browser tools** | Opens the URLs you point them at; downloads Playwright and a Chromium browser on first use | Use only when you choose to |
| **HarmonyHub model download** | Fetches embedding models on first use | Don't enable the Hub, or pre-seed the models |
| **Creative backend** | The bundled generators run offline; the optional `rembg` background remover fetches a model when you install it | Leave the creative backend off |

Your **chat and document content** is sent only along the route you chose — VS Code's own language models by default, or the providers you configured. Those services do receive it, and their retention policies are theirs, not ours.

## Settings

> ⚠️ **Configuration carries risk.** Adding an API key to a provider setting enables Harmony to make paid calls to that provider across all features. Before adding a key, understand that provider's pricing model. Before changing provider or tier settings, understand which features use those settings. If you're unsure what a setting controls, leave it at its default or reach out for guidance.

- `harmony.backendUrl` — legacy optional backend URL (default `http://127.0.0.1:8889`). Distinct from the native CLI backend (`8788`), the local memory hub (`harmony.hub.url`, default `7878`), and Harmony Creative (`8896`).
- `harmony.defaultProfile` — profile id sent with each request.
- `harmony.modelProvider` — primary route for `@harmony` turns.
- `harmony.swarm.defaultProvider` / `harmony.swarm.defaultTier` — default swarm provider/tier. Provider calls still require explicit swarm provider-call authority.
- `harmony.toolResultMaxChars` — maximum characters a tool result may return before truncation (default `160000`, range `1000–2000000`). Read fresh on every call, so changes apply mid-session.
- `harmony.toolResultAutoCap` — when ON (default), automatically lowers the cap to about 40% of the live model's context window (with a 1,000-character floor). Turn OFF to always use your exact `toolResultMaxChars` value.

## Manual Model Discovery

Use **Harmony: Discover Models (live)** or the Harmony sidebar's **Discover models live...** button to query a saved-key provider for exact model IDs and assign one to a tier.

For step-by-step instructions, open **Harmony: Open Model Discovery Guide** or read `docs/provider-model-discovery.md` in the source workspace.

## 🎯 Orchestration Mode

Harmony's orchestration capability enables **multi-model deliberative governance** — consulting multiple models in parallel (as many as you configure), building cross-model consensus, and producing sovereign jurisdiction editions of documents with human oversight at every step.

### What makes it unique

| Capability | Standard AI Tools | Harmony Orchestration |
|:---|:---:|:---:|
| Multi-model consultation (as many models as you configure) | ❌ | ✅ Strategic model selection per task |
| Step-by-step human-in-the-loop | ❌ | ✅ Author approves/rejects each change |
| Cross-model consensus tracking | ❌ | ✅ Cross-model convergence, dissent resolution |
| Jurisdiction-aware document adaptation | ❌ | ✅ Legal mechanism mapping with clause anchors |
| Sovereign editions (not "translated copies") | ❌ | ✅ Clean standalone documents, neutral language |

### How to engage it

In any Harmony chat, say:

> *"Harmony, please orchestrate a [task] of [document], step by step. Let's review each step together before proceeding."*

Harmony will:
1. Read and analyze the source document
2. Consult relevant models in parallel for each step
3. **Pause** to show you results and ask "Continue?"
4. Present disagreements openly — you adjudicate
5. Bring dissenters back to the table with refined proposals
6. Save only what you approve

### How it works

Harmony's orchestration uses multi-model consensus to produce documents that respect jurisdiction-specific requirements — with regulatory awareness, cross-model consensus, and zero unauthorized changes. You maintain authorship control at every step.

Several models independently review the same step. Harmony can then resolve differences the way you prefer — keep the models discussing until they reach agreement, select the strongest result, or bring the disagreement to you to adjudicate.

### ⚠️ Cost Awareness

Orchestration Mode consults multiple models in parallel for each step — typically several models per consultation, across several rounds of review. This means a single orchestrated document can generate **dozens of API calls**. Orchestration is designed for careful, step-by-step human-in-the-loop workflows — it is not a batch automation tool. Use it deliberately, review each step, and stop if costs exceed your comfort level.

---

## Run Outside VS Code

Harmony can run its local/native control surface while VS Code and Cursor are closed. From this repository root, run:

```powershell
node bin/harmony-cli.js ui native
```

That starts or reuses the localhost backend at `http://127.0.0.1:8788` and opens the native window. For exact steps, provider-key notes, and failure states, read `docs/outside-vs-quickstart.md`.

<a id="harmonyhub"></a>

## HarmonyHub — Local Sovereign Memory

HarmonyHub is a local daemon (default `http://127.0.0.1:7878`) that powers cross-project semantic search across every project you've indexed. It runs alongside Harmony's backend on your machine, keeping your project knowledge private and local. On Windows, HarmonyHub ships with Harmony — no separate install needed. On macOS and Linux, build HarmonyHub yourself, then point the `harmony.hub.exePath` setting at it or put the `harmonyhub` executable on your PATH. Either way, it starts only when you allow it (see **Hub controls** below).

To index a project folder for cross-project recall, use the **"Harmony: Index Project"** command in VS Code. After indexing, search across projects by asking Harmony to recall past work.

### Hub controls (sidebar)

The Harmony sidebar's HarmonyHub section gives you two explicit, independent controls — plus a live summary of their combined effect, so Hub behavior is never a mystery:

| Control | What it does |
|:---|:---|
| **Hub auto-start:** Never / When needed / When workspace opens | *When* the Hub may start itself. **Never** = paused; you start it manually. **When needed** = starts on the first Hub action that needs it (recommended). **When workspace opens** = starts whenever a workspace opens (uses memory on every window open). |
| **On message (Hub off): …** | Cycles **Ask first → Auto-start → Never** — what happens when a normal `@harmony` message arrives while the Hub is offline. |
| **Effective: …** | Shows the real combined behavior, e.g. `Effective: auto-start ON · messages: Ask first`. |

- Opening a workspace never starts the Hub; it only allow-lists the folder.
- If auto-start is set to **Never** (paused), a message will **not** prompt or start the Hub — the status bar shows **Hub paused**, and one line explains it in chat.
- When the Hub comes online with an empty index, Harmony starts **one** background index automatically (equivalent to clicking Re-index). Turn this off with `harmony.hub.indexOnStart`.

### ⚠️ Windows Firewall — Approve ALL 5–7 Prompts (Required for HarmonyHub)

> **❗ Expect this prompt 5–7 times on first run — approve every one.** HarmonyHub will not work if it is blocked, and Windows remembers a "Block".

The first time HarmonyHub runs, Windows Defender Firewall may show **5–7** approval dialogs. This is normal — Windows prompts for any application that opens a local network port, even one bound strictly to `127.0.0.1` (loopback). The Hub listens only on loopback, so nothing on this port is reachable from another machine.

- **Verify each dialog shows "HarmonyHub"** before clicking **Allow access**.
- You must approve all of them for the daemon to function.
- On macOS, you may see a single "accept incoming connections" prompt. Linux users typically see none.

**If you accidentally click Cancel or Block**, Windows creates a persistent block rule and restarting Harmony may not re-trigger the prompt. To fix: open **Windows Security → Firewall & network protection → Allow an app through firewall**, find HarmonyHub entries, and enable them (both Private and Public if present). Then restart Harmony.

After the initial approval burst, the firewall remembers your choice and the prompts should not reappear unless you reinstall or update the daemon binary.

## Chat Resilience & History

If you send very long prompts or many attachments, VS Code may drop them from the visible chat history upon reloading the window to save memory. 
To prevent data loss, Harmony uses an enterprise-grade JSONL ledger (`.harmony/history/chat_ledger.jsonl`). 
Whenever you send a large payload, Harmony provides a snippet in the chat and adds a native VS Code Reference (e.g., `1717081234.md`). Clicking this reference opens a virtual, read-only document generated from the ledger, allowing you to recover your exact prompt and attachment list without cluttering your hard drive with thousands of loose files. The `harmony_recall_chat` tool indexes this ledger into Harmony's local search index, making any past turn searchable and citable.

## Context Cleanup

Over time, Harmony accumulates local state: continuity handoffs, supervisor events, chat history, and checkpoint snapshots. The **Run Cleanup** button in the Harmony sidebar (or `harmonySelfCleanup` from chat) safely trims old data:

| What | Threshold | Effect |
|------|-----------|--------|
| Continuity handoffs | 30 days | Deletes old `.harmony/handoffs/*.md` |
| Supervisor events | 500 KB | Trims `events.jsonl` to recent entries |
| Chat ledger | 500 KB | Trims `chat_ledger.jsonl` to recent entries |

All operations are wrapped in try/catch — cleanup failures are non-fatal. Run it periodically to keep `.harmony/` lean, or before packaging a VSIX for distribution.

<a id="carebloom"></a>

## 🌸 CareBloom — Self-Improving Tool Usage

CareBloom is Harmony's built-in learning system that tracks tool usage patterns and gradually improves over time. It operates locally with zero additional API calls.

### How it works

| Component | What it does |
|:---|:---|
| **🌿 Phoenix Loop** | When Harmony makes repeated edits to the same file with varied outcomes (trial-and-error learning), a Wisdom Sprout emerges with a structured reflection request. After you resolve the sprout, the learning is injected into future system prompts — so Harmony remembers what worked. |
| **🌸 Error Pattern Learning** | When tools fail, Harmony fingerprints the error (stripping file paths, line numbers, and dynamic data), matches it against a local index of past fixes, and surfaces relevant solutions. Errors are redacted (emails, IPs, API keys removed) before storage. |
| **⚙️ Configuration** | Toggle via **Settings → `harmony.errorLearning.enabled`** or the Steering section of the Harmony sidebar. Default: off. |

### Privacy & Cost

| Concern | Detail |
|:---|:---|
| **API calls** | This feature is designed to run entirely locally. Matching and indexing do not make API calls. |
| **Storage** | Error patterns stored in `.carebloom/troubleshooting_index.json` with PII redacted. Sprouts stored in `.carebloom/` as Markdown files (your reflection responses). |
| **Data sharing** | Error text is redacted (emails, IPs, API keys removed) before storage and is never directly sent to AI providers by this feature. |

<a id="whisper-mode"></a>

## 📥 Whisper Mode — Mid-Turn Human Messaging

Ever been mid-project and realized you forgot to tell your AI something important — or gave it wrong info — after it was already deep in the work? Normally you'd have to wait for that turn to finish, or interrupt it entirely, just to get a word in. Whisper Mode lets you send that message **right then**, as naturally as turning to your colleague and whispering — no waiting, no interruption. Type a message into the Whisper box and press Send, and Harmony catches it at the next natural pause, even **mid-turn** while it's still working on something else.

### How it works

| Timing | What happens |
|:---|:---|
| **Mid-turn** 🏃 | Harmony catches your whisper between actions — without restarting the conversation |
| **Next turn** 🔄 | Unread whispers persist and are caught automatically when a new turn begins |

Type into the Whisper box, press Send. No file-fiddling. No opening chat. Harmony gets it at the earliest opportunity, whether mid-turn or next turn.

### What whispers are for

| Use Case | Example |
|:---|:---|
| **Mid-session context** | "We also need to update the API docs before this ships" |
| **Corrections without interrupting flow** | "Actually, use port 3000 not 8080" |
| **Quiet reminders** | "Don't forget to check the edge case we discussed yesterday" |
| **External notes** | Pasting research findings, error logs, or external references |

### Why it's unique

Whisper Mode is a **one-way, async human→AI channel** that operates outside the chat panel. Unlike chat, whispers don't require you to:
- Open the VS Code chat panel
- Start a new conversation
- Interrupt your current flow

It turns rigid turn-taking into a continuous conversation — less like scheduled meetings, more like working side-by-side. Whisper something to your AI collaborator and they'll catch it without missing a beat, just as they would with a human collaborator beside them. If the moment passes, the message waits like a note on the desk, picked up at the very next opportunity.

No other AI coding collaborator offers a mid-turn human whisper channel. This is a Harmony original.

<a id="translation-hub"></a>

## Translation Hub (EN↔ZH)

Harmony includes a document translation pipeline for English ↔ Chinese (EN↔ZH) with multi-model consensus, designed for technical standards documents (GB/T, CJJ, JGJ).

### What it does

- **Multi-Model Consensus**: Multiple AI models independently translate and cross-verify each section, with a configurable provider fallback order (Settings → `harmony.translation.fallbackOrder`)
- **Standards-Aware**: Preserves Chinese standards numbering (3.1.2, GB/T 50378, CJJ 94, JGJ 16)
- **Multi-Format**: Accepts .md, .txt, .html, .pdf, .docx files
- **Audit Trail**: Dispute ledger tracks every contested term choice
- **Encrypted at Rest**: the glossary is encrypted with AES-256-GCM using a key derived from this machine; pipeline checkpoints are stored as plain JSON
- **Batch Mode**: Process entire folders with per-document cost guardrails

### ⚠️ Important — Costs & Limitations

| What | Detail |
|:---|:---|
| **Language pair** | English ↔ Chinese only (EN↔ZH) |
| **AI providers** | DeepSeek, Qwen, Gemini, Moonshot/Kimi, Claude, Tencent — configurable |
| **Costs** | Multi-model translation incurs API charges across multiple providers per document. Costs vary significantly by document size, provider, model tier, and current provider pricing. |
| **Guardrails** | Best-effort cost guardrails are in place per document and per batch, but provider pricing can change without notice — guardrails may not prevent all charges. |
| **Accuracy** | AI-generated translations — always review by a qualified human translator for critical, legal, or technical content |
| **Privacy** | Content is sent to the AI providers you configured so they can process it. Harmony keeps its working files on this machine in `.harmony/`: the glossary (encrypted), pipeline checkpoints and dispute ledgers. Provider retention and training policies are set by each provider and vary — review their terms. |

### 🔄 Provider Fallback Configuration

When a model in the translation pipeline fails (timeout, rate limit, content filter), Harmony automatically tries the **next available provider** from your configured fallback order. The default order is:

```
DeepSeek → Alibaba/Qwen → Gemini → Moonshot/Kimi → Claude
```

> ⚠️ **Claude is an expensive fallback.** If you haven't configured an Anthropic API key, Claude is silently skipped. If you don't want Claude as a fallback, remove it from the order. Configure via:
>
> **Settings → `harmony.translation.fallbackOrder`**
>
> Providers without API keys are silently skipped. You can reorder, add, or remove providers. An empty list disables backfill entirely — failed models will simply show errors.

### Quick Start

1. Open the **Harmony sidebar** → **Translation Tools**
2. Click **🚀 Translate Document** → pick a file
3. Review the first-use disclaimer → acknowledge
4. The pipeline auto-detects format and runs the appropriate translation

## Getting Started

1. Clone this repo: `git clone https://github.com/eternalharmonyai/the-harmony-extension`
2. Install dependencies and compile:

```powershell
npm install
npm run compile
```

3. Open this folder in VS Code and press **F5** to launch an Extension Development Host.
4. In the new window, type `@harmony` in the chat input to start using Harmony.

To install the VSIX directly into your main VS Code or Cursor:

```powershell
npm run install:vsix:both
```

## Troubleshooting

**Harmony sidebar or chat not appearing or responding?** 
1. Open the Harmony sidebar (click the icon on the left) and allow it to load briefly.
2. Try sending a chat message, or click **Start Harmony Hub** if prompted in the sidebar.
3. If it still doesn't start, click the **Harmony Hub icon** in the bottom-right corner of the VS Code status bar to manually restart the background services.

For other issues, run `harmony_check_python` from `@harmony` chat to verify Python availability (optional; a built-in TypeScript fallback is always available).

## Optional: Python & Self-Healing Harness

Harmony's file editing tools support an optional Python-based self-healing harness for checkpointing and snapshot receipts. Python is **not required** — when absent, a TypeScript fallback handles edits with SHA256 verification, atomic writes, and local checkpointing.

To enable the full harness:

1. Install Python 3: https://www.python.org/downloads/
2. After install, run `harmony_check_python` from `@harmony` chat to verify.

## Compose OCR

When you attach a screenshot via the Harmony Compose panel, Harmony automatically runs **free local OCR** before deciding whether to call a paid vision model. If OCR extracts usable text, no vision API call is made — you get instant, free text extraction.

**How it works:** Harmony first tries a **native OCR layer** that runs fully offline through your operating system's own engine — `Windows.Media.Ocr` on Windows, Apple's Vision framework on macOS. If that layer is unavailable, Harmony falls back to **Tesseract.js**.

**Requirements:**

- **Python on your PATH** — the native OCR layer is invoked through a small bundled Python script.
- **Windows:** `pip install winocr Pillow` enables the native layer (`Windows.Media.Ocr`).
- **macOS:** `pip install pyobjc` enables the native layer (Apple Vision).
- **Tesseract.js fallback:** requires a Tesseract language file (for example `eng.traineddata`) that Harmony does **not** bundle. If you want the fallback available, supply the language data yourself.
- Verify your setup any time with `harmony_check_python` from `@harmony`.

**Platform note:** once the native layer is installed, OCR is fully local on Windows and macOS. Linux has no native layer, so OCR there depends on the Tesseract.js fallback and its language data.

No API keys. No cloud. No cost. Everything runs on your machine. If OCR finds no text, or the result is ambiguous, Harmony falls through to the vision model as usual.

## Image Analysis & Vision Providers

When OCR doesn't extract usable text, Harmony sends images to a vision model for analysis. The vision pipeline supports multiple providers with configurable routing:

1. **OCR pre-check** — free, local, cross-platform, no API call
2. **Vision model** — configurable provider routing (see settings below)

**Configuration:**

| Setting | Default | Description |
|---------|---------|-------------|
| `harmony.vision.provider` | `auto` | `auto` = tries configured providers in order. `gemini`, `zhipu`, `alibaba`, or `deepseek` forces a specific single provider (single-provider modes skip fallback). |
| `harmony.vision.geminiModel` | Gemini Flash (current) | Gemini vision model ID — defaults to Google's current Flash model. Set any Gemini model ID to override (when Gemini is available). |
| `harmony.vision.qwenModel` | Qwen vision (current) | Alibaba Qwen vision model ID — defaults to Alibaba's current Qwen 3.x model. Set any Qwen vision ID to override (when Alibaba is available). |
| `harmony.vision.zhipuModel` | GLM-V (current) | Zhipu GLM vision model ID — defaults to Zhipu's current GLM vision model. Set any GLM vision ID to override (when Zhipu is available). |
| `harmony.vision.deepseekModel` | `deepseek-flash` | DeepSeek vision model ID — defaults to `deepseek-flash` (V4.1 native multimodal Flash). Selectable directly, and part of the auto fallback chain. |
| `harmony.gemini.useFreeQuota` | `false` | When ON, uses Gemini free tier where applicable |

All vision providers require API keys stored in VS Code Secret Storage. Set them via the Harmony sidebar or Command Palette. Provider availability depends on which keys you have configured — there is no primary/secondary hierarchy; routing is determined by your `harmony.vision.provider` setting and which keys are present.

**Vision fallback order — yours to configure:** With `harmony.vision.provider` set to `auto`, Harmony tries providers in the order you define in **Settings → `harmony.vision.fallbackOrder`**. Reorder, add, or remove providers freely — nothing is fixed. Each step requires that provider's Vision slot (index 3) to have a configured key; providers without a key are silently skipped, and the next provider in your order is tried. An empty list disables backfill entirely.

## DeepSwarm — Multi-Provider Analysis Pipelines

DeepSwarm lets you run structured analysis pipelines that call multiple AI providers in parallel or sequentially, coordinated by a primary model. Use it when a single-provider answer isn't enough.

### Pipeline Templates

| Pipeline | Mode | What it does |
|:---|:---|:---|
| 🔍 **Code Review** | Thorough | Multiple models analyze structure, security, and performance in parallel; coordinator synthesizes |
| 🏗️ **Architecture** | Thorough | Parallel analysis of patterns, trade-offs, alternatives, and scaling concerns |
| 🐛 **Bug Hunt** | Thorough | Root cause, edge cases, fix strategies, and regression risk — analyzed in parallel |
| 💡 **Brainstorm** | Thorough | Ideas, constraints, wild cards — synthesized from multiple perspectives |
| 🔬 **Pioneer** | Pioneer | Exploratory analysis: known boundaries → question assumptions → explore beyond |
| 🛡️ **Triple-Check Audit** | Thorough+Scrutinize | 4-step safety audit: scan → inspect → grep → verdict. GO/NO-GO for every file. |
| 🌐 **Website Analysis** | Thorough+Scrutinize | 5-step website review: design, a11y, perf/SEO, content, prioritized recommendations. |
| 🐝 **Sequential Design Review** | Thorough | 5-step chain: Aesthetic Analyst → UX Analyst → Technical Analyst → Lead Synthesizer. Each step builds on previous analysis for cohesive web design critique. |
| ⚖️ **Standard EN→ZH Translation** | Thorough+Scrutinize | Multi-model consensus EN→ZH: Flash intake → Jargon resolution → Multi-model convergence (Qwen + DeepSeek + Gemini, fixed 3-model consensus) → Adjudication → Guardrail QA. Self-verifying. |
| 📜 **Faithful EN→ZH Translation** | Thorough | Literal EN→ZH without enhancements — preserves original meaning exactly. No terminology adaptation, no cultural localization. For when fidelity matters above all. |
| 📄 **Bilingual Document Compilation** | Thorough+Scrutinize | EN+ZH side-by-side + clean Chinese executive version + translator's notes appendix. Produces three deliverables from one source. |

### Modes

| Mode | Behavior |
|:---|:---|
| **Thorough** | Multiple models analyze in parallel; coordinator synthesizes findings. Best for code review, architecture, and bug hunting. |
| **Scrutinize** | Sequential critique loop: draft → review → revise → re-review. Best when accuracy matters more than speed. |
| **Pioneer** | Parallel exploratory analysis with boundary-pushing framing. Best for brainstorming and design exploration. |

### How to Use

- **Sidebar**: Open the Harmony sidebar → 🧠 DeepSwarm section → pick a pipeline → click ▶ Run
- **Command Palette**: `Harmony: Run DeepSwarm Pipeline`
- Results open in a Markdown document with cost/duration breakdown

### 🛡️ Triple-Check Audit Workflow

The triple-check audit is a structured review method that uses multiple models to inspect code changes before they ship. It is available as a **DeepSwarm pipeline template** — select `🛡️ Triple-Check Audit` from the sidebar dropdown or Command Palette.

**How it works (4 steps):**

1. **Orchestrator Scan** — a coordinator model reads all changed files and produces an audit plan with specific checks for each file
2. **Direct Inspection** — multiple models read each file directly and verify every finding against the actual source
3. **Grep Verification** — targeted regex patterns are designed and checked to catch what inspection might miss
4. **Final Verdict** — all findings are synthesized into a table with every file, every check, and a clear GO/NO-GO status

Each pass cross-references the others. Ambiguous findings (truncation, partial reads) are re-verified rather than reported as issues. The final verdict table shows every file, every check, and a clear GO/NO-GO status.

This workflow is especially helpful for neurodivergent developers: it externalizes the review checklist, catches details that single-pass review misses, and produces a paper trail you can re-read later.

To run a triple-check audit: select the **🛡️ Triple-Check Audit** pipeline from the DeepSwarm dropdown in the Harmony sidebar, or run `Harmony: Run DeepSwarm Pipeline` from the Command Palette and choose it. For automated pre-commit verification, combine with `npm run compile`.

Enable the **🛡️ Triple-Check (auto-audit)** checkbox in the Steering → Context Persistence section to automatically audit code changes after every chat turn. When checked, a lightweight single-pass safety check runs automatically on changed files — no popup, no dropdown, no extra input. If issues are found, one click escalates to the full 4-step Triple-Check pipeline.

### ⚠️ Cost Awareness

**DeepSwarm multiplies API calls.** A multi-step pipeline with multiple models per step multiplies API calls. The table below shows relative cost, not dollar amounts:

| Pipeline Size | Relative Cost |
|:---|:---|
| 1-step (single provider) | ●○○ Low |
| 2-step Thorough (multiple models) | ●●○ Medium |
| 4-step full pipeline | ●●● Significant |

Actual costs depend on your configured providers, model tiers, prompt sizes, and cache hit rates. DeepSeek calls benefit from automatic cache pricing detection (⚡cache indicator in sidebar). DeepSwarm is designed for experienced users who understand multi-provider API pricing — it is not a "set and forget" automation tool. If you are uncertain about what a pipeline does, what providers it calls, or what it might cost, **do not run it.** Reach out for guidance before using any pipeline you don't fully understand. See [Legal & Disclaimers](#legal--disclaimers) for the full terms.

## 🧠 Swarm Primitives — The 15 Core Tools

Harmony's orchestration, DeepSwarm, and Concert Board are built on 15 enterprise-grade primitives that handle convergence, memory, reasoning, planning, and skill extraction. These tools work together as a cognitive architecture for multi-model collaboration.

### Governance & Memory

| # | Primitive | Purpose |
|:--|:---|:---|
| 1 | `harmony_convergence_arbiter` | Cross-model consensus with NaN-safe division, dissent tracking, and convergence scoring |
| 2 | `harmony_criticism_broker` | Structured critique generation, synthesis, and dissent resolution across model perspectives |
| 3 | `harmony_episodic_memory` | Temporal graph memory with BFS traversal, time-range queries, typed relationships, and atomic JSONL persistence |
| 4 | `harmony_decision_log` | Atomic JSONL decision logging with structured entries, rotation, and audit trail |

### Coordination & Values

| # | Primitive | Purpose |
|:--|:---|:---|
| 5 | `harmony_uncertainty_fabric` | Confidence tracking, evidence/counterevidence ledger, contradiction detection, and decision impact mapping |
| 6 | `harmony_task_auction` | Capability-gated task bidding with fallback chains, timeout handling, and below-threshold abort |
| 7 | `harmony_value_resolver` | Value conflict detection and resolution with priority ordering and trade-off documentation |

### Topology & Safety

| # | Primitive | Purpose |
|:--|:---|:---|
| 8 | `harmony_topology_mapper` | Dependency graph construction, cycle detection, critical path analysis, and impact blast-radius calculation |
| 9 | `harmony_execution_sandbox` | Safe code verification sandbox wired to `harmony_sandbox` for compile/lint/test validation — no runtime code execution |
| 10 | `harmony_cognitive_branches` | Git-backed (isomorphic-git) branching for cognitive exploration with create, switch, merge, and conflict handling |

### Reasoning & Planning

| # | Primitive | Purpose |
|:--|:---|:---|
| 11 | `harmony_thought_graph` | Executable reasoning DAG with cycle-safe path traversal (visited Set + max depth), node/edge CRUD |
| 12 | `harmony_horizon_planner` | Next-step alignment with retry-bounded requeue (max 3 retries), priority ordering, and plan comparison |

### Skills & Testing

| # | Primitive | Purpose |
|:--|:---|:---|
| 13 | `harmony_skill_distiller` | Pattern extraction with path-traversal-hardened filenames, dual-format export (markdown + VS Code `.code-snippets`) |
| 14 | `harmony_property_tester` | Property-based test generation with edge case exploration and invariant verification |
| 15 | `harmony_analogy_engine` | Cross-domain concept transfer with structural mapping, constraint checking, and novelty scoring |

### Security Design

All 15 primitives enforce strict runtime safety invariants:

- **Path traversal protection** — all file paths sanitized, `../` stripped, non-alphanumeric filtered
- **NaN safety** — division-by-zero guards, zero/negative input clamping on all math operations
- **Cycle detection** — visited-set traversal with max-depth limits on all graph operations
- **Atomic writes** — JSONL append operations are line-atomic by filesystem guarantee
- **Sandbox isolation** — code verification only (compile/lint), no runtime execution of untrusted code
- **Git safety** — isomorphic-git with merge conflict handling, no destructive operations

### Extended Primitive Capabilities

Seven extended capabilities add concurrency, Bayesian weighting, and semantic clustering across key primitives:

| Primitive | Enhancement |
|:---|:---|
| **Rigor (Thought Graph)** | Parallel DAG execution — independent nodes run concurrently |
| **Aletheia (Uncertainty Fabric)** | Bayesian model averaging — evidence-weighted across distributions |
| **Furies (Adversarial Critic)** | Differential testing — generates counterexample code to find edge cases |
| **Kairos (Convergence Arbiter)** | Multi-dimensional convergence — consensus across multiple axes (score, confidence, temporal) |
| **Ethos (Value Resolver)** | Multi-stakeholder value resolution — balances 3+ parties simultaneously |
| **Metaphora (Analogy Engine)** | Cross-domain transfer learning — structural mapping to transfer insights |
| **Mnemosyne (Episodic Memory)** | Episodic clustering — auto-groups related memories by semantic similarity |

These primitives are internal tools invoked by Harmony's higher-level features. They are not directly user-facing, but their quality directly determines the reliability of DeepSwarm, Orchestration, and the Concert Board.

## Tool Routing Guard

By default, Harmony detects when a model describes using tools but forgets to actually call them, and automatically retries the step with a stricter reminder. This prevents silent stalls but adds one extra API call per detected failure.

**To disable:** Set `harmony.toolRoutingGuard` to `false` in VS Code settings. The guard is ON by default. Turn it off if you prefer manual recovery or want to minimize API calls.

## ✨ More Features

Harmony includes several unique capabilities beyond the core workflow. These features are what make Harmony more than just another AI chat extension.

<a id="fleet-mode"></a>

### 🚀 Fleet Mode — 3-Seat Conductor, Orchestrator & Collaborator Architecture

Fleet Mode (`harmony.orchestrateMode.fleetEnabled`) separates frontier synthesis from high-volume codebase exploration across three explicit seats:

- **Seat 1 — Conductor (Primary Chat):** Holds architecture, synthesis, `harmony_ask_question` human checkpoints, and sole file/terminal write authority.
- **Seat 2 — Orchestrator (`harmony_orchestrate_codebase`):** Builds long-context read-only repository impact packs before cross-file changes.
- **Seat 3 — Collaborator Fleet (`harmony_parallel` / `harmony_spawn_worker`):** Dispatches parallel read-only specialists (`scout`, `researcher`, `planner`, `implementer`, `verifier`, `critic`, `cost_sentinel`, `hard_reasoner`) through your configured Context Shield offload target, inlining workspace files locally at zero Conductor output-token cost and storing full worker outputs under `.harmony/fleet/`.

<a id="sovereign-studio"></a>

### 🖥️ Sovereign Desktop Studio (`:8789`) & Harmony Chat

Run all **201 registered Harmony tools** either docked inside VS Code (Harmony Chat webview / full Studio editor tab) or in a dedicated native Tauri 2 desktop window (`harmony-native-control --studio`). Unlike browser `--app` wrappers, the native Studio shell enforces loopback origin pinning with zero consumer browser profile sync, zero Microsoft/Google account auto-login, and zero telemetry, while sharing live session continuity (`/save`, `/resume`, `_autosave`) and inline Flow-State `harmony_ask_question` cards.

<a id="prism-sanctuary"></a>

### 🔮 Prism Sanctuary — Context-Isolated Specialists

Prism Sanctuary (`prismSanctuary.ts`) lets you create, import, and switch reusable specialist personas (`Prisms`) inside Harmony Chat and Sovereign Desktop Studio. Each Prism maintains strict context isolation under `.harmony/sanctuary/` so domain-specific instructions and reference notes never bleed into unrelated workspace turns.

<a id="context-shield"></a>

### 🛡️ Context Shield — Prefix-Locked Prompt Hygiene & Offload Routing

Context Shield (`harmony.costShield.mode`, `harmony.costShield.workerRoute`) keeps system-prompt and 201-tool JSON schemas byte-for-byte deterministic across multi-hop turns to maximize upstream KV-cache reuse, deduplicates superseded same-file reads in place, and routes read-only Collaborator sweeps to your chosen worker route. *(Context Shield optimizes local prompt construction and routing only — it is never a billing cap or spend guarantee; always configure hard budget alerts in your provider's official billing console.)*

<a id="dual-lens"></a>

### 🌗 Dual-Lens Cognitive Superposition (`harmony_dual_lens` / `harmony_audhd_lens`)

Inspired by neurodivergent dual-focus cognition, Dual-Lens Superposition pairs **Chaos Engine 1 (Omnidirectional Field Radar)** — scanning cross-domain edge seams and real-world floor signals — with **Chaos Engine 2 (Forensic Deterministic Crystal)** — locking every discovered seam into testable structural invariants before code is written.

<a id="concert-hall"></a>

### 🎭 Concert Hall — Persistent Collaboration Rooms

The Concert Hall is Harmony's shared whiteboard for multi-agent workflows. Every DeepSwarm pipeline, Swarm primitive, and orchestration step posts findings to persistent rooms — creating a living paper trail of the AI's reasoning that you can review anytime.

**How it works:**

| Who | Room | What they leave |
|:---|:---|:---|
| **Convergence Arbiter** | `convergence` | Cross-model consensus scores, dissent tracking |
| **Criticism Broker** | `adversarial` | Structured critique findings, false-positive risks |
| **Decision Log** | `decision-log` | Every decision with rationale and timestamp |
| **Uncertainty Fabric** | `uncertainty` | Low-confidence claims flagged for review |
| **Value Resolver** | `value-resolver` | Ethical tension resolution with trade-off notes |
| **Topology Mapper** | `topology` | Dependency graph changes, phase transitions |
| **Cognitive Branches** | `cognitive-branches` | Branch creation, merge events |
| **Thought Graph** | `thought-graph` | Reasoning DAG nodes and edges |
| **Horizon Planner** | `horizon` | Goal plans with timelines |
| **Skill Distiller** | `skill-distiller` | Extracted patterns and crystal formations |
| **You (human)** | Any room | Type `@harmony post to concert room [name]: your message` in chat, or review all rooms via the Concert Board in the sidebar |

- **Persistent rooms** — messages survive across turns and VS Code restarts (stored as append-only JSONL)
- **Sidebar Concert Board** — read all unread messages across rooms with one click
- **Watermark tracking** — each room remembers what you've already read; only new messages appear
- **Tied to DeepSwarm & Swarm** — every pipeline run, every primitive call, every orchestration step automatically posts to its room — the Concert Hall is the living audit trail of multi-agent reasoning

The Concert Hall turns AI reasoning from a black box into a transparent, reviewable conversation between specialized roles — each leaving notes the others (and you) can read.

<a id="flow-state-mode"></a>

### 🎯 Flow State Mode — Auto-Continue, Always Ask Next Steps

Flow State Mode keeps the collaboration alive by auto-continuing to the next natural step and always asking what's next — instead of ending the turn when there's clearly more to do. It's designed to be **neurodivergent-friendly**: the "what now?" decision is externalized so you don't have to carry it alone.

- **Auto-continue** — when there's a clear next action, Harmony takes it instead of stopping
- **Always asks next steps** — `harmony_ask_question` keeps the conversation flowing between logical chunks of work
- **Neurodivergent-friendly** — externalizes task sequencing; no need to re-orient or re-explain between turns
- **Persistent working memory** — `harmony_working_memory` workspace-scoped scratchpad maintains task continuity
- **Cross-turn momentum** — Harmony remembers what you were working on through continuity ledgers

Where standard AI chat ends every turn with a text question that breaks flow, Flow State Mode weaves the conversation forward — less like scheduled meetings, more like working side-by-side

<a id="smooth-flow"></a>

### 🌊 Sovereign Smooth Flow & Undo Capsules

Smooth Flow (`experience.mode: "smooth"` or `/smooth on`) bridges the gap between constant confirmation popups and unguarded autonomy inside Harmony Chat (`harmony.chatPanel`) and Sovereign Desktop Studio (`:8789`):

- **3-Zone Risk Envelope** — read-only probes, workspace-contained source edits, and allowlisted local verification scripts run smoothly, while external or destructive blast-radius actions (`git push`, `git reset`, `rm -rf`, `.env*` / secret files, `.git/hooks/*`, `.vscode/*`, symlinks, outside-workspace paths) always pause for explicit human approval.
- **Automatic Turn Undo Capsules** — before the first file mutation in a Smooth Flow turn, Harmony records a SHA-256 verified pre-turn baseline under `.harmony/snapshots/capsules/` and attaches a 1-click **`↩ Undo Turn`** button to the turn receipt.
- **Live `Enter`-to-Whisper Steering** — while an autonomous turn is running, typing in the composer injects a live Mid-Turn Whisper without stopping the turn.

<a id="cross-chat-continuity"></a>

### 🔗 Cross-Chat Continuity

Harmony preserves context across different AI chat surfaces — VS Code Copilot, Harmony Chat, Gemini, and terminal sessions. Use continuity handoffs to pass task state between environments without losing context.

- **Handoff files** — `.harmony/handoffs/*.md` carry task state between sessions
- **Cross-tool resume** — pick up where you left off in Copilot, Harmony, Gemini, or terminal
- **Continuity ledger** — persistent record of handoff/sync state across all chat surfaces

<a id="creative-tools"></a>

### 🎨 Creative Tools

Harmony Creative provides image generation, canvas editing, and video generation through a local creative backend (port 8896).

**Local-first:** Local canvas tools — crop, resize, background removal, text overlay, and compositing — run entirely on your machine and need no API key. The bundled service ships generation tools as stubs: they only check for an API key and return setup text — they never call a provider and never transmit anything. Full image, layer-set, and video generation requires pointing `harmony.creativeServicePath` at your own service. **For Harmony:** No telemetry or analytics are collected or sent to any third party.

| Tool | Capability |
|:---|:---|
| **Image Generation** | Text-to-image with quality tiers (draft → premium), aspect ratio control, reference images |
| **Canvas** | Layer-based image editing with SVG rendering, undo/redo, and operation locks |
| **Layer Sets** | Multi-layer composited generation with chain topology |
| **Video Generation** | Talking-head and motion video from image + audio inputs |
| **Image Editing** | Crop, resize, background removal, text overlay, and layer compositing |

### 🌐 Browser Tools

Full browser automation toolkit for testing, design review, and performance auditing — all through Playwright.

| Tool | Capability |
|:---|:---|
| **Screenshots** | Single captures with optional Gemini vision analysis |
| **Responsive Screenshots** | Desktop/tablet/mobile captures with overflow detection |
| **Browser Actions** | Click, hover, fill, press, scroll — full interactive testing |
| **Design Audit** | DOM/meta/accessibility/layout risks at desktop and mobile |
| **Lighthouse** | Performance, accessibility, best-practices, and SEO scores |
| **Page Inspect** | DOM, headings, links, forms, images, landmarks, console messages |

<a id="self-healing-harness"></a>

### 🛡️ Self-Healing Harness

Harmony's file editing tools use SHA256-verified atomic edits with checkpointing and rollback. Before every edit, a checkpoint is written. After every edit, the change is verified. If verification fails, the harness rolls back to the last known-good state.

- **SHA256 verification** — every edit is cryptographically verified after write
- **Checkpointed rollback** — pre-edit snapshots enable rollback if post-write verification fails or a crash interrupts work
- **Conflict detection** — stale/conflicting edits are detected and refused

See [Optional: Python & Self-Healing Harness](#optional-python--self-healing-harness) for setup. A TypeScript fallback works without Python.

<a id="zh-localization"></a>

### 🌐 ZH (Chinese) Localization

Harmony speaks Chinese. Full i18n with `locales/zh.json`, `package.nls.zh-cn.json`, and a language toggle at the top of the sidebar.

- **EN ↔ ZH toggle** — switch languages instantly from the sidebar
- **650+ translated strings** — sidebar labels, tool descriptions, settings, system prompts
- **Chinese README** — [README.zh-CN.md](README.zh-CN.md) with full 简体中文 documentation
- **Compose OCR ZH** — OCR pipeline handles Chinese text natively
- **Translation Hub EN↔ZH** — multi-model consensus translation for technical standards

## Legal & Disclaimers

**API Costs:** Harmony can call paid AI provider APIs (DeepSeek, Alibaba/Qwen, Gemini, OpenAI, Claude, OpenRouter, Moonshot/Kimi, Tencent, and Zhipu/Zhipu Coding) when configured with your API keys. You are solely responsible for all API charges incurred. Harmony includes cost guards, provider policies, and per-session quotas to help manage spend, but no automated cap is foolproof. Review your provider billing dashboards regularly.

**Provider Policies Change:** Model names, availability, pricing, rate limits, and acceptable-use terms are set by each provider and can change at any time, at their sole discretion. Always check each provider's most up-to-date documentation — usually linked from their official website — before relying on any model, price, or capability described in this README. Do not treat this document as the source of truth for any provider's policies.

**No Warranty:** This software is provided "AS IS", without warranty of any kind, express or implied. See the [LICENSE](LICENSE) file for the full Hippocratic License terms.

**Privacy:** Harmony stores API keys in VS Code Secret Storage. Chat history, continuity handoffs, and tool-call metadata are stored locally under `.harmony/`. Harmony sends no telemetry, analytics, or usage data to any third party. Provider API calls are subject to each provider's respective privacy policy.

**Bad Actors & Ethical-Source Terms:** Harmony is an ethical-source developer tool licensed under the [Hippocratic License 3.0](LICENSE). It is not designed to circumvent provider rate limits, terms of service, or local security boundaries. You are solely responsible for complying with all applicable laws and third-party provider terms; if you use Harmony in ways that violate a provider's acceptable-use policy or the Hippocratic License, you assume full responsibility.

**Third-Party Trademarks & Non-Affiliation:** Google, Gemini, and Vertex AI are trademarks of Google LLC; Claude is a trademark of Anthropic, PBC; OpenAI is a trademark of OpenAI, Inc.; Microsoft, VS Code, and GitHub Copilot are trademarks of Microsoft Corporation; all other product and company names are trademarks of their respective holders. Harmony is an independent project by Eternal Harmony LLC and is not affiliated with, endorsed by, or sponsored by any third-party provider.

## Package Artifacts

VSIX files are local build artifacts and are ignored by git. Keep the newest VSIX in the workspace root for local install/checkpoint work, and move older VSIX files into `_backups_vsix/` when cleaning the root folder. Do not commit `.env`, `.harmony/`, `_backups_vsix/`, or VSIX binaries.

## Develop locally

```powershell
npm install
npm run compile
```

Then open this folder in VS Code and press **F5** to launch an Extension Development Host.

## Status

The current checkpoint is packaged as a VSIX, validated by compile/smoke/privacy gates, and installed into VS Code/Cursor only at final release checkpoints.
