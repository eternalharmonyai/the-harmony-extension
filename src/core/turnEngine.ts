import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { READ_ONLY_TOOL_NAMES } from '../auditScope';
import { ToolCallAccumulator, type OpenAiToolDef } from '../deepseekToolBridge';
import {
    callGeminiNativeStreaming,
    shouldUseGeminiNative,
    type GeminiNativeStreamResult,
    type GeminiNativeToolCall,
    type OpenAICompatMessage,
} from '../geminiNativeStreaming';
import { deduplicateSupersededToolResults } from '../inTurnCompaction';
import { createInFlightTurnController } from '../continuity';
import { parseSseLinesIncremental } from '../sovereignChatStream';
import { effectiveToolResultMaxChars } from '../toolResultCap';
import {
    classifySmoothFlowRiskZone,
    extractMutatedFilePaths,
    isTruthyToolFlag,
    normalizeExperienceMode,
    TurnUndoCapsuleRecorder,
    type ExperienceMode,
    type SmoothFlowTurnReceipt,
} from './turnUndoCapsule';

/**
 * Shared transport-agnostic Harmony Turn Engine (`v0.4.18`).
 *
 * Powers Harmony Chat (VS Code Webview), Sovereign Desktop Studio (`:8789` / `:8790`),
 * and headless CLI agent loops from ONE shared implementation:
 *  - Native multi-tool schemas sorted deterministically for KV-cache prefix stability.
 *  - Native streaming across Gemini Native (`GenerateContent`), OpenAI-compatible
 *    (`/chat/completions` + `ToolCallAccumulator`), Anthropic (`/v1/messages`), and
 *    localhost Sovereign Local endpoints (`local` — Ollama / LM Studio / llama.cpp / vLLM),
 *    with automatic graceful fallback to textual `TOOL_CALL:` parsing if a custom gateway
 *    rejects native `tools`.
 *  - Concurrent `Promise.all` execution for read-only multi-tool batches.
 *  - Context Shield in-turn same-file read deduplication (`deduplicateSupersededToolResults`).
 *  - Escrowed human confirmation cards for mutating write / terminal / git tools when
 *    interactive `onAskQuestion` is wired and `harmony.autoApproveTools` is off.
 *  - Reload-safe in-flight turn checkpointing (`.harmony/continuity/in-flight-turn.json`).
 */

export interface TurnEngineAskOption {
    label: string;
    description?: string;
    recommended?: boolean;
}

export interface TurnEnginePendingAsk {
    askId: string;
    mode: 'explore' | 'decide';
    question: string;
    header?: string;
    message?: string;
    thought?: string;
    options: TurnEngineAskOption[];
    allowFreeformInput: boolean;
    multiSelect: boolean;
    readyCheckbox: boolean;
    readyLabel: string;
    toolName: string;
    resumeHistory: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; tag?: string }>;
    escrowId?: string;
}

export interface TurnEngineToolTraceEntry {
    step?: number;
    tool: string;
    input: Record<string, unknown>;
    ok: boolean;
    durationMs?: number;
    resultPreview: string;
}

export interface TurnEngineToolSpec {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}

export interface TurnEngineStepAdapterInput {
    provider: string;
    tier: string;
    model: string;
    messages: OpenAICompatMessage[];
    tools: OpenAiToolDef[];
    maxTokens: number;
    stepIndex: number;
    hadOnlyReadToolsPrevStep: boolean;
    costShieldMode: string;
    secrets: vscode.SecretStorage;
    signal: AbortSignal;
    cancellationToken: vscode.CancellationToken;
    onDelta: (delta: { content?: string; reasoning?: string }) => void;
}

export interface TurnEngineOptions {
    workspaceRoot: string;
    message: string;
    provider?: string;
    tier?: 'light' | 'mid' | 'heavy' | 'coding' | 'premium';
    modelOverride?: string;
    prismId?: string;
    gemId?: string;
    activePrismBlock?: string;
    history?: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; tag?: string }>;
    maxToolSteps?: number;
    maxTokens?: number;
    secrets: vscode.SecretStorage;
    toolsCatalog: TurnEngineToolSpec[];
    executeToolFn: (call: { id: string; name: string; arguments: Record<string, unknown> }) => Promise<{ tool_call_id: string; ok: boolean; result: string } | null>;
    readUnreadWhispersFn?: () => Promise<Array<{ id: string; body: string; createdAt: number }>>;
    markWhispersReadFn?: () => Promise<void>;
    formatWhispersFn?: (whispers: Array<{ id: string; body: string; createdAt: number }>) => string;
    studioSettings?: Record<string, unknown>;
    experienceMode?: ExperienceMode;
    requireWriteConfirmation?: boolean;
    planOnlyMode?: boolean;
    enableInFlightCheckpoint?: boolean;
    cancellationToken?: {
        readonly isCancellationRequested: boolean;
        onCancellationRequested: (listener: () => void) => { dispose(): void };
    };
    onDelta?: (delta: { text: string; step: number; reset?: boolean }) => void;
    onStepStatus?: (status: { step: number; maxSteps: number; phase: 'thinking' | 'tool_running' | 'synthesizing'; tool?: string }) => void;
    onToolStep?: (step: TurnEngineToolTraceEntry) => void;
    onWhisper?: (whispers: Array<{ id: string; body: string; createdAt: number }>) => void;
    onAskQuestion?: (ask: TurnEnginePendingAsk) => void;
    /** Optional test/custom step streamer override for deterministic gate verification. */
    modelStreamAdapter?: (input: TurnEngineStepAdapterInput) => Promise<GeminiNativeStreamResult>;
}

export interface TurnEngineResult {
    ok: boolean;
    cancelled?: boolean;
    awaitingInput?: boolean;
    pendingAsk?: TurnEnginePendingAsk;
    reply: string;
    provider: string;
    tier: string;
    model?: string;
    toolTrace: TurnEngineToolTraceEntry[];
    whispersDelivered?: Array<{ id: string; body: string; createdAt: number }>;
    deduplicatedReads?: number;
    smoothFlowReceipt?: SmoothFlowTurnReceipt;
}

interface EscrowedMutationBatch {
    escrowId: string;
    createdAt: number;
    workspaceRoot: string;
    calls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
    assistantReasoning?: string;
    assistantContent?: string;
    rawToolCalls: GeminiNativeToolCall[];
    priorToolResults: Array<{ callId: string; name: string; result: string; ok: boolean }>;
}

const ESCROW_TTL_MS = 20 * 60 * 1000;
const MAX_ESCROW_ENTRIES = 64;
const mutationEscrowStore = new Map<string, EscrowedMutationBatch>();

/** Tools that mutate source, git history, processes, or packages and require confirmation when autoApproveTools is false. */
export const HIGH_AUTHORITY_MUTATING_TOOLS: ReadonlySet<string> = new Set([
    'write_file',
    'harmony_write_file',
    'edit_file',
    'harmony_edit_file',
    'apply_patch',
    'harmony_apply_patch',
    'rename_symbol',
    'harmony_rename_symbol',
    'run_terminal',
    'harmony_run_terminal',
    'harmony_run_fail_fix',
    'harmony_run_task',
    'harmony_git_commit',
    'harmony_git_push',
    'harmony_git_pull',
    'harmony_git_restore',
    'harmony_git_revert',
    'harmony_package_and_install',
    'harmony_swarm_execute',
    'harmony_swarm_autonomy_run',
    'harmony_swarm_commit_execute',
]);

export function isMutatingToolRequiringConfirmation(name: string, args: Record<string, unknown>): boolean {
    const clean = name.trim();
    const action = String(args.action ?? '').trim().toLowerCase();
    if (HIGH_AUTHORITY_MUTATING_TOOLS.has(clean)) return true;
    if ((clean === 'harmony_code_actions' || clean === 'code_actions') && isTruthyToolFlag(args.apply)) return true;
    if ((clean === 'harmony_port_status' || clean === 'port_status') && isTruthyToolFlag(args.kill)) return true;
    if ((clean === 'harmony_git_branch' || clean === 'git_branch') && (action === 'create' || action === 'switch')) return true;
    if ((clean === 'harmony_git_tag' || clean === 'git_tag') && (action === 'create' || action === 'delete')) return true;
    if ((clean === 'harmony_git_remote' || clean === 'git_remote') && action !== '' && action !== 'list') return true;
    if ((clean === 'harmony_git_stash' || clean === 'git_stash') && action === 'push') return true;
    if ((clean === 'harmony_test_probe' || clean === 'test_probe') && isTruthyToolFlag(args.run)) return true;
    return false;
}

export function isReadOnlySafeTool(name: string, args: Record<string, unknown>): boolean {
    const prefixed = name.startsWith('harmony_') ? name : `harmony_${name}`;
    if (READ_ONLY_TOOL_NAMES.has(prefixed) || READ_ONLY_TOOL_NAMES.has(name)) return true;
    if ((prefixed === 'harmony_todo') && (args.action === 'list')) return true;
    if ((prefixed === 'harmony_working_memory' || prefixed === 'harmony_uncertainty_map') && args.action === 'get') return true;
    if ((prefixed === 'harmony_continuity') && (!args.action || args.action === 'latest' || args.action === 'list')) return true;
    if ((prefixed === 'harmony_code_actions') && !args.apply) return true;
    if ((prefixed === 'harmony_port_status') && !args.kill) return true;
    if ((prefixed === 'harmony_git_branch' || prefixed === 'harmony_git_tag' || prefixed === 'harmony_git_remote' || prefixed === 'harmony_git_stash') && (!args.action || args.action === 'list')) return true;
    return false;
}

function sortJsonKeysDeterministically(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sortJsonKeysDeterministically);
    }
    if (value && typeof value === 'object') {
        const src = value as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(src).sort()) {
            out[key] = sortJsonKeysDeterministically(src[key]);
        }
        return out;
    }
    return value;
}

/**
 * Deterministically sort tool definitions and nested JSON Schema keys so every multi-hop
 * turn presents a byte-identical prefix for upstream KV-cache reuse (Context Shield).
 */
export function buildDeterministicToolDefs(catalog: readonly TurnEngineToolSpec[]): OpenAiToolDef[] {
    const valid = catalog.filter(t => t && typeof t.name === 'string' && t.name.trim().length > 0);
    const sorted = [...valid].sort((a, b) => a.name.localeCompare(b.name));
    return sorted.map(t => {
        const rawSchema = (t.inputSchema && typeof t.inputSchema === 'object')
            ? t.inputSchema
            : { type: 'object', properties: {} };
        const normalizedSchema = sortJsonKeysDeterministically({
            type: 'object',
            properties: {},
            ...rawSchema,
        }) as Record<string, unknown>;
        return {
            type: 'function' as const,
            function: {
                name: t.name.trim(),
                description: typeof t.description === 'string' ? t.description : '',
                parameters: normalizedSchema,
            },
        };
    });
}

function normalizeAskArgumentsForEngine(
    toolName: string,
    rawArgs: Record<string, unknown>,
    resumeHistory: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; tag?: string }>,
    customIdPrefix = 'ask'
): TurnEnginePendingAsk {
    const batchFirst = Array.isArray(rawArgs?.questions) && rawArgs.questions.length > 0 && typeof rawArgs.questions[0] === 'object' && rawArgs.questions[0] !== null
        ? (rawArgs.questions[0] as Record<string, unknown>)
        : null;
    const src = batchFirst ? { ...rawArgs, ...batchFirst } : (rawArgs || {});
    const rawOpts = Array.isArray(src.options) ? src.options : [];
    const options: TurnEngineAskOption[] = [];
    for (const item of rawOpts.slice(0, 12)) {
        if (typeof item === 'string' && item.trim()) {
            options.push({ label: item.trim().slice(0, 160) });
        } else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const label = String(obj.label ?? obj.title ?? obj.value ?? '').trim().slice(0, 160);
            if (!label) continue;
            options.push({
                label,
                ...(typeof obj.description === 'string' && obj.description.trim()
                    ? { description: obj.description.trim().slice(0, 260) }
                    : {}),
                ...(obj.recommended === true ? { recommended: true } : {}),
            });
        }
    }
    const mode: 'explore' | 'decide' = src.mode === 'decide' || (src.mode !== 'explore' && options.length > 0 && !src.thought)
        ? 'decide'
        : 'explore';
    const question = String(src.question ?? src.message ?? 'How would you like to proceed?').trim().slice(0, 2000) || 'How would you like to proceed?';
    const header = typeof src.header === 'string' && src.header.trim() ? src.header.trim().slice(0, 120) : undefined;
    const message = typeof src.message === 'string' && src.message.trim() && src.message.trim() !== question
        ? src.message.trim().slice(0, 1200)
        : undefined;
    const thought = typeof src.thought === 'string' && src.thought.trim() ? src.thought.trim().slice(0, 2400) : undefined;
    const readyLabel = typeof src.readyLabel === 'string' && src.readyLabel.trim()
        ? src.readyLabel.trim().slice(0, 140)
        : 'Ready to proceed';

    return {
        askId: `${customIdPrefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
        mode,
        question,
        ...(header ? { header } : {}),
        ...(message ? { message } : {}),
        ...(thought ? { thought } : {}),
        options,
        allowFreeformInput: src.allowFreeformInput !== false,
        multiSelect: src.multiSelect === true,
        readyCheckbox: src.readyCheckbox === true,
        readyLabel,
        toolName,
        resumeHistory,
    };
}

function pruneExpiredEscrows(): void {
    const now = Date.now();
    for (const [key, val] of mutationEscrowStore.entries()) {
        if (now - val.createdAt > ESCROW_TTL_MS) {
            mutationEscrowStore.delete(key);
        }
    }
    while (mutationEscrowStore.size > MAX_ESCROW_ENTRIES) {
        const oldestKey = mutationEscrowStore.keys().next().value;
        if (!oldestKey) break;
        mutationEscrowStore.delete(oldestKey);
    }
}

function summarizeMutatingCall(call: { name: string; arguments: Record<string, unknown> }): string {
    const target = String(
        call.arguments.path ??
        call.arguments.command ??
        call.arguments.message ??
        call.arguments.task ??
        ''
    ).trim().slice(0, 140);
    return target ? `${call.name} (${target})` : call.name;
}

function parseSafeArgs(raw: string | Record<string, unknown> | undefined): Record<string, unknown> {
    if (!raw) return {};
    if (typeof raw === 'object') return raw as Record<string, unknown>;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function convertHistoryToOpenAiMessages(
    systemPrompt: string,
    history: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; tag?: string }>,
    userMessage: string
): OpenAICompatMessage[] {
    const msgs: OpenAICompatMessage[] = [{ role: 'system', content: systemPrompt }];
    for (const item of history) {
        if (!item || typeof item.content !== 'string') continue;
        if (item.role === 'user') {
            msgs.push({ role: 'user', content: item.content });
        } else if (item.role === 'assistant') {
            msgs.push({ role: 'assistant', content: item.content });
        } else if (item.role === 'tool') {
            // Legacy flat history entries without a paired tool_call_id fold safely as context notes
            // so strict OpenAI/Gemini validators never reject an orphan role:'tool' turn with HTTP 400.
            const label = item.tag ? `[Prior tool output (${item.tag})]` : '[Prior tool output]';
            msgs.push({ role: 'user', content: `${label}:\n${item.content}` });
        }
    }
    if (userMessage.trim()) {
        msgs.push({ role: 'user', content: userMessage });
    }
    return msgs;
}

function buildEngineSystemPrompt(options: {
    workspaceRoot: string;
    experienceMode: ExperienceMode;
    orchEnabled: boolean;
    fleetEnabled: boolean;
    offloadRoute: string;
    planOnlyMode: boolean;
    activePrismBlock: string;
}): string {
    const modeLines: string[] = [];
    if (options.planOnlyMode) {
        modeLines.push('- PLAN-ONLY MODE IS ON: Do NOT call mutating write, edit, patch, git-mutation, or terminal tools. Read, inspect, analyze, and lay out plans only.');
    } else if (options.experienceMode === 'smooth') {
        modeLines.push('- SOVEREIGN SMOOTH FLOW IS ON: Workspace-contained edits and local build/test checks run uninterrupted with automatic pre-turn Undo Capsule snapshots. Do NOT ask permission before routine workspace edits or local verification — only pause for genuine design/scope ambiguity (harmony_ask_question) or Red-zone blast-radius operations (git push, destructive deletes, credentials).');
    }
    if (options.fleetEnabled) {
        modeLines.push(`- FLEET MODE IS ON (Collaborator Offload Route: ${options.offloadRoute}): Proactively fan out parallel read-only Collaborators via harmony_parallel (roles: scout, researcher, critic, verifier, cost_sentinel) with context_files while keeping synthesis, harmony_ask_question checkpoints, and sole write authority in the Conductor seat.`);
    } else if (options.orchEnabled) {
        modeLines.push('- ORCHESTRATE MODE IS ON: Read-only orchestration tools (harmony_parallel, harmony_spawn_worker, harmony_consult_model, harmony_orchestrate_codebase) are pre-approved.');
    }
    return [
        'You are Harmony, a thoughtful, high-precision coding collaborator with native multi-tool access to the workspace.',
        '- Always read files before editing them. Prefer surgical edits (harmony_edit_file / harmony_apply_patch) over full rewrites.',
        '- Batch independent read-only tool calls (harmony_read_file, harmony_grep, harmony_list_dir, harmony_git_status, harmony_parallel) in the SAME step so they execute concurrently.',
        '- Never narrate tool calls in prose without invoking the matching tool in the same step.',
        '- When you need a decision, preference, or exploratory reflection from the user, call harmony_ask_question (mode: "explore" with a thought field, or mode: "decide" with clear options).',
        `\nWORKSPACE CONTEXT:\n- workspace_root: ${options.workspaceRoot}`,
        ...(modeLines.length > 0 ? ['\nACTIVE RUNTIME MODES:', ...modeLines] : []),
        options.activePrismBlock || '',
    ].filter(Boolean).join('\n');
}

function isToolsUnsupportedHttpError(err: unknown): boolean {
    const msg = String((err as any)?.message ?? err ?? '');
    return /\bHTTP\s+(?:400|404|422|501)\b/i.test(msg) &&
        /\b(tool|tools|tool_choice|function_calling|functions)\b/i.test(msg) &&
        !/\b(reasoning_effort|thinking|thinkingLevel|temperature)\b/i.test(msg);
}

export function resolveLocalModelEndpoint(): { baseUrl: string; defaultModel: string; apiKey: string } {
    const cfg = vscode.workspace.getConfiguration('harmony');
    const rawUrl = (cfg.get<string>('local.baseUrl') ?? process.env.HARMONY_LOCAL_BASE_URL ?? 'http://127.0.0.1:11434/v1').trim();
    const defaultModel = (cfg.get<string>('local.model') ?? process.env.HARMONY_LOCAL_MODEL ?? 'qwen2.5-coder:7b').trim() || 'qwen2.5-coder:7b';
    const apiKey = (process.env.HARMONY_LOCAL_API_KEY ?? 'ollama').trim() || 'ollama';
    return {
        baseUrl: rawUrl.replace(/\/+$/, ''),
        defaultModel,
        apiKey,
    };
}

async function streamOpenAiCompatStep(input: {
    baseUrl: string;
    apiKey: string;
    providerLabel: string;
    model: string;
    messages: OpenAICompatMessage[];
    tools: OpenAiToolDef[];
    maxTokens: number;
    signal: AbortSignal;
    onDelta: (delta: { content?: string; reasoning?: string }) => void;
}): Promise<GeminiNativeStreamResult> {
    const startedAt = Date.now();
    const payload: Record<string, unknown> = {
        model: input.model,
        messages: input.messages,
        max_tokens: input.maxTokens,
        stream: true,
    };
    if (/kimi-k3\.2-flash/i.test(input.model)) {
        payload.reasoning_effort = 'medium';
    }
    if (input.tools.length > 0) {
        payload.tools = input.tools;
    }

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
    };
    if (input.apiKey) {
        headers['Authorization'] = `Bearer ${input.apiKey}`;
    }

    const resp = await fetch(`${input.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: input.signal as any,
    });

    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`${input.providerLabel} HTTP ${resp.status}: ${errText.slice(0, 500)}`);
    }
    if (!resp.body) {
        throw new Error(`${input.providerLabel} returned an empty response body.`);
    }

    const reader = (resp.body as any).getReader();
    const decoder = new TextDecoder('utf-8');
    const sseState = { buffer: '' };
    let content = '';
    let reasoning = '';
    const accumulator = new ToolCallAccumulator();
    let usage: { promptTokens?: number; completionTokens?: number; cachedPromptTokens?: number } | undefined;

    const processDataLine = (data: string) => {
        if (!data || data === '[DONE]') return;
        let parsed: any;
        try {
            parsed = JSON.parse(data);
        } catch {
            return;
        }
        if (parsed?.usage) {
            const cached = typeof parsed.usage.prompt_cache_hit_tokens === 'number'
                ? parsed.usage.prompt_cache_hit_tokens
                : parsed.usage.prompt_tokens_details?.cached_tokens;
            usage = {
                promptTokens: parsed.usage.prompt_tokens,
                completionTokens: parsed.usage.completion_tokens,
                ...(typeof cached === 'number' ? { cachedPromptTokens: cached } : {}),
            };
        }
        const delta = parsed?.choices?.[0]?.delta;
        if (!delta) return;
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
            reasoning += delta.reasoning_content;
            input.onDelta({ reasoning: delta.reasoning_content });
        }
        if (typeof delta.content === 'string' && delta.content) {
            content += delta.content;
            input.onDelta({ content: delta.content });
        }
        if (Array.isArray(delta.tool_calls)) {
            accumulator.push(delta.tool_calls);
        }
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = parseSseLinesIncremental(sseState, decoder.decode(value, { stream: true }), false);
        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (trimmed.startsWith('data:')) {
                processDataLine(trimmed.slice(5).trim());
            }
        }
    }
    for (const rawLine of parseSseLinesIncremental(sseState, '', true)) {
        const trimmed = rawLine.trim();
        if (trimmed.startsWith('data:')) {
            processDataLine(trimmed.slice(5).trim());
        }
    }

    const assembled = accumulator.finish();
    const toolCalls: GeminiNativeToolCall[] = assembled.map(tc => ({
        id: tc.callId,
        type: 'function',
        function: {
            name: tc.name,
            arguments: tc.parseFailed ? JSON.stringify({}) : JSON.stringify(tc.input ?? {}),
        },
    }));

    return {
        content,
        reasoning,
        toolCalls,
        usage,
        durationMs: Date.now() - startedAt,
    };
}

async function streamAnthropicStep(input: {
    apiKey: string;
    model: string;
    messages: OpenAICompatMessage[];
    tools: OpenAiToolDef[];
    maxTokens: number;
    signal: AbortSignal;
    onDelta: (delta: { content?: string; reasoning?: string }) => void;
}): Promise<GeminiNativeStreamResult> {
    const startedAt = Date.now();
    let system = '';
    const anthMessages: Array<{ role: 'user' | 'assistant'; content: any[] }> = [];

    for (const msg of input.messages) {
        if (msg.role === 'system') {
            if (typeof msg.content === 'string' && msg.content.trim()) {
                system = system ? `${system}\n\n${msg.content}` : msg.content;
            }
            continue;
        }
        if (msg.role === 'assistant') {
            const blocks: any[] = [];
            if (typeof msg.content === 'string' && msg.content.trim()) {
                blocks.push({ type: 'text', text: msg.content });
            }
            if (Array.isArray(msg.tool_calls)) {
                for (const tc of msg.tool_calls) {
                    blocks.push({
                        type: 'tool_use',
                        id: tc.id,
                        name: tc.function.name,
                        input: parseSafeArgs(tc.function.arguments),
                    });
                }
            }
            if (blocks.length > 0) {
                anthMessages.push({ role: 'assistant', content: blocks });
            }
            continue;
        }
        if (msg.role === 'tool' && msg.tool_call_id) {
            const resultBlock = {
                type: 'tool_result',
                tool_use_id: msg.tool_call_id,
                content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? ''),
            };
            const prev = anthMessages[anthMessages.length - 1];
            if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
                prev.content.push(resultBlock);
            } else {
                anthMessages.push({ role: 'user', content: [resultBlock] });
            }
            continue;
        }
        if (msg.role === 'user' && typeof msg.content === 'string' && msg.content.trim()) {
            anthMessages.push({ role: 'user', content: [{ type: 'text', text: msg.content }] });
        }
    }

    const anthTools = input.tools.map(t => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
    }));

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': input.apiKey,
            'anthropic-version': '2023-06-01',
            'Accept': 'text/event-stream',
        },
        body: JSON.stringify({
            model: input.model,
            max_tokens: Math.min(input.maxTokens, 64000),
            ...(system ? { system } : {}),
            messages: anthMessages,
            ...(anthTools.length > 0 ? { tools: anthTools } : {}),
            stream: true,
        }),
        signal: input.signal as any,
    });

    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`Anthropic HTTP ${resp.status}: ${errText.slice(0, 500)}`);
    }
    if (!resp.body) {
        throw new Error('Anthropic returned an empty response body.');
    }

    const reader = (resp.body as any).getReader();
    const decoder = new TextDecoder('utf-8');
    const sseState = { buffer: '' };
    let content = '';
    let reasoning = '';
    const toolBlocks = new Map<number, { id: string; name: string; json: string }>();
    let usage: { promptTokens?: number; completionTokens?: number; cachedPromptTokens?: number } | undefined;

    const handleFrame = (data: string) => {
        if (!data || data === '[DONE]') return;
        let ev: any;
        try { ev = JSON.parse(data); } catch { return; }
        if (ev?.type === 'message_start' && ev.message?.usage) {
            usage = {
                promptTokens: ev.message.usage.input_tokens,
                completionTokens: ev.message.usage.output_tokens,
                cachedPromptTokens: ev.message.usage.cache_read_input_tokens,
            };
        } else if (ev?.type === 'message_delta' && ev.usage) {
            usage = {
                ...(usage ?? {}),
                completionTokens: ev.usage.output_tokens ?? usage?.completionTokens,
            };
        } else if (ev?.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
            toolBlocks.set(ev.index ?? toolBlocks.size, {
                id: ev.content_block.id || `call_${Date.now()}_${toolBlocks.size}`,
                name: ev.content_block.name || '',
                json: '',
            });
        } else if (ev?.type === 'content_block_delta') {
            if (ev.delta?.type === 'text_delta' && ev.delta.text) {
                content += ev.delta.text;
                input.onDelta({ content: ev.delta.text });
            } else if (ev.delta?.type === 'thinking_delta' && ev.delta.thinking) {
                reasoning += ev.delta.thinking;
                input.onDelta({ reasoning: ev.delta.thinking });
            } else if (ev.delta?.type === 'input_json_delta' && typeof ev.delta.partial_json === 'string') {
                const slot = toolBlocks.get(ev.index ?? 0);
                if (slot) slot.json += ev.delta.partial_json;
            }
        }
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = parseSseLinesIncremental(sseState, decoder.decode(value, { stream: true }), false);
        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (trimmed.startsWith('data:')) {
                handleFrame(trimmed.slice(5).trim());
            }
        }
    }
    for (const rawLine of parseSseLinesIncremental(sseState, '', true)) {
        const trimmed = rawLine.trim();
        if (trimmed.startsWith('data:')) {
            handleFrame(trimmed.slice(5).trim());
        }
    }

    const toolCalls: GeminiNativeToolCall[] = [];
    for (const slot of toolBlocks.values()) {
        if (!slot.name) continue;
        const argsObj = parseSafeArgs(slot.json);
        toolCalls.push({
            id: slot.id,
            type: 'function',
            function: { name: slot.name, arguments: JSON.stringify(argsObj) },
        });
    }

    return {
        content,
        reasoning,
        toolCalls,
        usage,
        durationMs: Date.now() - startedAt,
    };
}

async function defaultProductionStepStreamer(input: TurnEngineStepAdapterInput): Promise<GeminiNativeStreamResult> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const providersMod = require('../providers') as typeof import('../providers');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const vertexAuthMod = require('../vertexAuth') as typeof import('../vertexAuth');

    if (input.provider === 'local') {
        const localCfg = resolveLocalModelEndpoint();
        const effectiveLocalModel = input.model || localCfg.defaultModel;
        return await streamOpenAiCompatStep({
            baseUrl: localCfg.baseUrl,
            apiKey: localCfg.apiKey,
            providerLabel: 'Local (OpenAI-compat)',
            model: effectiveLocalModel,
            messages: input.messages,
            tools: input.tools,
            maxTokens: input.maxTokens,
            signal: input.signal,
            onDelta: input.onDelta,
        });
    }

    const providerId = input.provider as import('../providers').ProviderId;
    const geminiBackendPref = vscode.workspace.getConfiguration('harmony').get<string>('gemini.apiBackend') ?? 'auto';
    if (providerId === 'gemini' && shouldUseGeminiNative(input.model, geminiBackendPref)) {
        const keyInfo = await providersMod.resolveProviderKeyDetailed(input.secrets, 'gemini');
        let apiKey = keyInfo.key;
        if (!apiKey && providersMod.isGeminiVertexProfile() && vertexAuthMod.hasVertexAmbientCredentialsSync()) {
            apiKey = vertexAuthMod.VERTEX_AUTH_SENTINEL;
        }
        if (!apiKey) {
            throw new Error('No Gemini API key or Vertex AI credentials found. Configure Gemini in the Harmony sidebar or Vertex vault.');
        }
        const normalizedShieldMode: 'auto' | 'manual' | 'off' =
            input.costShieldMode === 'off' ? 'off' : (input.costShieldMode === 'manual' ? 'manual' : 'auto');
        return await callGeminiNativeStreaming(
            input.model,
            apiKey,
            input.messages,
            input.tools,
            input.cancellationToken,
            (d) => input.onDelta({ content: d.content, reasoning: d.reasoning }),
            {
                stepIndex: input.stepIndex,
                isMechanicalStep: input.stepIndex > 0 && input.hadOnlyReadToolsPrevStep,
                costShieldMode: normalizedShieldMode,
            }
        );
    }

    const apiKey = await providersMod.resolveProviderKey(input.secrets, providerId);
    if (providerId === 'claude') {
        if (!apiKey) {
            throw new Error('No Anthropic (Claude) API key found. Run "Harmony: Set Claude API Key" or import .env.');
        }
        return await streamAnthropicStep({
            apiKey,
            model: input.model,
            messages: input.messages,
            tools: input.tools,
            maxTokens: input.maxTokens,
            signal: input.signal,
            onDelta: input.onDelta,
        });
    }

    // Resolve OpenAI-compatible baseUrl for all remaining cloud providers
    let compatBaseUrl: string | undefined;
    if (providerId === 'openai') {
        compatBaseUrl = 'https://api.openai.com/v1';
    } else if (providerId === 'openrouter') {
        const cfg = vscode.workspace.getConfiguration('harmony');
        compatBaseUrl = (cfg.get<string>('openrouter.baseUrl') ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
    } else if (providerId === 'doubao-coding' || providerId === 'doubao-rewards') {
        compatBaseUrl = providersMod.providerBaseUrlForCall('doubao');
    } else if (providerId === 'byteplus-coding') {
        compatBaseUrl = providersMod.providerBaseUrlForCall('byteplus');
    } else if (providerId === 'tencent') {
        const tkCompat = await input.secrets.get('harmony.tencent.apiKey');
        if (tkCompat) {
            compatBaseUrl = providersMod.providerBaseUrlForCall('tencent');
            return await streamOpenAiCompatStep({
                baseUrl: compatBaseUrl,
                apiKey: tkCompat,
                providerLabel: 'Tencent',
                model: input.model,
                messages: input.messages,
                tools: input.tools,
                maxTokens: input.maxTokens,
                signal: input.signal,
                onDelta: input.onDelta,
            });
        }
        // Native TC3 fallback via consult() below
    } else {
        compatBaseUrl = providersMod.providerBaseUrlForCall(providerId as import('../providers').EndpointProviderId);
    }

    if (compatBaseUrl && apiKey) {
        return await streamOpenAiCompatStep({
            baseUrl: compatBaseUrl,
            apiKey,
            providerLabel: providersMod.providerDisplayName(providerId),
            model: input.model,
            messages: input.messages,
            tools: input.tools,
            maxTokens: input.maxTokens,
            signal: input.signal,
            onDelta: input.onDelta,
        });
    }

    // Final fallback (e.g., Tencent native TC3 SecretId/SecretKey): route via providers.consult + textual parser
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const localAgentMod = require('../localAgent') as typeof import('../localAgent');
    const sysMsg = input.messages.find(m => m.role === 'system')?.content ?? '';
    const convoTail = input.messages
        .filter(m => m.role !== 'system')
        .map(m => `[${m.role.toUpperCase()}]: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')}`)
        .join('\n\n');
    const startedAt = Date.now();
    const consultRes = await providersMod.consult(
        input.secrets,
        {
            provider: providerId,
            tier: input.tier as import('../providers').Tier,
            modelOverride: input.model,
            system: typeof sysMsg === 'string' ? sysMsg : undefined,
            question: convoTail,
            maxTokens: input.maxTokens,
            onDelta: (chunk) => input.onDelta({ content: chunk }),
        },
        input.cancellationToken
    );
    const parsed = localAgentMod.parseAgentOutput(consultRes.text);
    if (parsed.kind === 'tool_call') {
        return {
            content: '',
            reasoning: '',
            toolCalls: [{
                id: parsed.id,
                type: 'function',
                function: { name: parsed.name, arguments: JSON.stringify(parsed.arguments ?? {}) },
            }],
            usage: consultRes.usage,
            durationMs: Date.now() - startedAt,
        };
    }
    return {
        content: parsed.text,
        reasoning: '',
        toolCalls: [],
        usage: consultRes.usage,
        durationMs: Date.now() - startedAt,
    };
}

function extractMatchingEscrowDecision(
    message: string,
    workspaceRoot: string
): { batch: EscrowedMutationBatch; approved: boolean; rawAnswer: string } | undefined {
    pruneExpiredEscrows();
    const match = message.match(/\[escrow:(escrow-[a-z0-9-]+)\]/i);
    if (!match) return undefined;
    const escrowId = match[1];
    const batch = mutationEscrowStore.get(escrowId);
    if (!batch || path.resolve(batch.workspaceRoot) !== path.resolve(workspaceRoot)) {
        return undefined;
    }
    mutationEscrowStore.delete(escrowId);
    const answerPart = message.split(']:').slice(1).join(']:').trim() || message.trim();
    const approved = /^✅|\bapprove\s*(?:&|and)?\s*execute\b|^yes\b|^proceed\b|^confirm\b/i.test(answerPart)
        && !/\bskip\b|\bcancel\b|\bdecline\b|\bno\b/i.test(answerPart);
    return { batch, approved, rawAnswer: answerPart };
}

export async function runHarmonyTurnEngine(options: TurnEngineOptions): Promise<TurnEngineResult> {
    const workspaceRoot = path.resolve(options.workspaceRoot);
    const provider = String(options.provider || process.env.HARMONY_PROVIDER || 'deepseek').trim();
    const tier = options.tier || 'coding';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const providersMod = require('../providers') as typeof import('../providers');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const localAgentMod = require('../localAgent') as typeof import('../localAgent');

    const resolvedModel = options.modelOverride?.trim()
        || (provider === 'local'
            ? resolveLocalModelEndpoint().defaultModel
            : providersMod.modelFor(provider as import('../providers').ProviderId, tier));

    const studioVals = options.studioSettings ?? {};
    const experienceMode: ExperienceMode = options.experienceMode
        ?? normalizeExperienceMode(
            studioVals['experience.mode']
            ?? vscode.workspace.getConfiguration('harmony').get<string>('experience.mode')
            ?? 'guided'
        );
    const orchEnabled = experienceMode !== 'guided' || Boolean(studioVals['orchestrateMode.enabled']);
    const fleetEnabled = orchEnabled && Boolean(studioVals['orchestrateMode.fleetEnabled']);
    const costShieldMode = String(studioVals['costShield.mode'] ?? 'auto');
    const offloadRoute = String(studioVals['costShield.workerRoute'] ?? 'agentsProfile');
    const planOnlyMode = options.planOnlyMode ?? Boolean(vscode.workspace.getConfiguration('harmony').get<boolean>('planOnlyMode') ?? false);
    const autoApproveTools = Boolean(vscode.workspace.getConfiguration('harmony').get<boolean>('autoApproveTools') ?? false);
    const requireWriteConfirmation = options.requireWriteConfirmation ?? (Boolean(options.onAskQuestion) && !autoApproveTools);
    const smoothCapsule = experienceMode === 'smooth' && !planOnlyMode
        ? new TurnUndoCapsuleRecorder(workspaceRoot)
        : undefined;
    let smoothAutoApprovedCount = 0;
    let smoothRedZoneEscrows = 0;
    const buildSmoothReceipt = (): SmoothFlowTurnReceipt | undefined => {
        if (!smoothCapsule) return undefined;
        const touchedFiles = smoothCapsule.getTouchedFiles();
        const unbackedFiles = smoothCapsule.getUnbackedFiles();
        const undoAvailable = smoothCapsule.hasUndoableEntries();
        if (smoothAutoApprovedCount === 0 && touchedFiles.length === 0 && smoothRedZoneEscrows === 0) {
            return undefined;
        }
        return {
            mode: 'smooth',
            ...(undoAvailable ? { capsuleId: smoothCapsule.capsuleId } : {}),
            touchedFiles,
            ...(unbackedFiles.length > 0 ? { unbackedFiles } : {}),
            autoApprovedCount: smoothAutoApprovedCount,
            redZoneEscrows: smoothRedZoneEscrows,
            undoAvailable,
        };
    };

    const maxSteps = Math.min(Math.max(options.maxToolSteps ?? 25, 1), 40);
    const stepMaxTokens = Math.max(512, options.maxTokens ?? 16384);
    const maxToolResultChars = Math.max(4000, effectiveToolResultMaxChars());
    const toolDefs = buildDeterministicToolDefs(options.toolsCatalog);

    const toolTrace: TurnEngineToolTraceEntry[] = [];
    const whispersDelivered: Array<{ id: string; body: string; createdAt: number }> = [];
    let totalDeduplicatedReads = 0;
    let latestVisibleDraft = '';

    const inFlight = options.enableInFlightCheckpoint !== false
        ? createInFlightTurnController({
            source: `studio/${provider}`,
            prompt: options.message,
            rootOverride: workspaceRoot,
        })
        : undefined;

    const isCancelled = () => Boolean(options.cancellationToken?.isCancellationRequested);
    const emitDeltaSafe = (payload: { text: string; step: number; reset?: boolean }) => {
        if (payload.reset) {
            latestVisibleDraft = '';
            inFlight?.replaceMarkdown('');
        }
        if (payload.text) {
            latestVisibleDraft += payload.text;
            inFlight?.appendMarkdown(payload.text);
        }
        if (options.onDelta) {
            try { options.onDelta(payload); } catch { /* ignore */ }
        }
    };
    const emitStatusSafe = (payload: { step: number; maxSteps: number; phase: 'thinking' | 'tool_running' | 'synthesizing'; tool?: string }) => {
        if (options.onStepStatus) {
            try { options.onStepStatus(payload); } catch { /* ignore */ }
        }
    };

    const systemPrompt = buildEngineSystemPrompt({
        workspaceRoot,
        experienceMode,
        orchEnabled,
        fleetEnabled,
        offloadRoute,
        planOnlyMode,
        activePrismBlock: options.activePrismBlock ?? '',
    });

    const escrowDecision = extractMatchingEscrowDecision(options.message, workspaceRoot);
    const initialUserMessage = escrowDecision ? '' : options.message;
    const messages = convertHistoryToOpenAiMessages(systemPrompt, options.history ?? [], initialUserMessage);

    // If this turn is resuming an escrowed mutating tool confirmation, resolve it deterministically BEFORE calling the model!
    if (escrowDecision) {
        const { batch, approved, rawAnswer } = escrowDecision;
        messages.push({
            role: 'assistant',
            content: batch.assistantContent || null,
            ...(batch.assistantReasoning ? { reasoning_content: batch.assistantReasoning } : {}),
            tool_calls: batch.rawToolCalls,
        });
        for (const prior of batch.priorToolResults) {
            messages.push({
                role: 'tool',
                tool_call_id: prior.callId,
                content: prior.result.slice(0, maxToolResultChars),
            });
        }
        if (approved) {
            emitStatusSafe({ step: 1, maxSteps, phase: 'tool_running', tool: batch.calls.map(c => c.name).join(', ') });
            for (const call of batch.calls) {
                const t0 = Date.now();
                const execRes = await options.executeToolFn(call);
                const durationMs = Date.now() - t0;
                const resolved = execRes ?? {
                    tool_call_id: call.id,
                    ok: false,
                    result: `Tool ${call.name} could not be executed.`,
                };
                const traceItem: TurnEngineToolTraceEntry = {
                    step: 1,
                    tool: call.name,
                    input: call.arguments,
                    ok: resolved.ok,
                    durationMs,
                    resultPreview: resolved.result.slice(0, 1200),
                };
                toolTrace.push(traceItem);
                inFlight?.recordStep([call.name]);
                try { options.onToolStep?.(traceItem); } catch { /* ignore */ }
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: resolved.result.slice(0, maxToolResultChars),
                });
            }
        } else {
            for (const call of batch.calls) {
                const declinedMsg = `User declined execution of ${call.name} (${rawAnswer || 'skipped'}). Adjust approach or ask for guidance.`;
                const traceItem: TurnEngineToolTraceEntry = {
                    step: 1,
                    tool: call.name,
                    input: call.arguments,
                    ok: false,
                    durationMs: 0,
                    resultPreview: declinedMsg,
                };
                toolTrace.push(traceItem);
                try { options.onToolStep?.(traceItem); } catch { /* ignore */ }
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: declinedMsg,
                });
            }
        }
    }

    const drainWhispers = async (): Promise<void> => {
        if (!options.readUnreadWhispersFn) return;
        try {
            const unread = await options.readUnreadWhispersFn();
            if (!unread || unread.length === 0) return;
            await options.markWhispersReadFn?.();
            whispersDelivered.push(...unread);
            try { options.onWhisper?.(unread); } catch { /* ignore */ }
            const formatted = options.formatWhispersFn
                ? options.formatWhispersFn(unread)
                : `📥 WHISPER INBOX:\n${unread.map(w => w.body).join('\n')}`;
            messages.push({ role: 'user', content: formatted });
        } catch {
            /* best-effort */
        }
    };

    const stepStreamer = options.modelStreamAdapter ?? defaultProductionStepStreamer;
    let hadOnlyReadToolsPrevStep = false;
    let toolsFallbackActive = false;

    try {
        for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
            if (isCancelled()) {
                await inFlight?.complete('cancelled');
                return {
                    ok: false,
                    cancelled: true,
                    reply: latestVisibleDraft.trim() || '⏹ Stopped by user.',
                    provider,
                    tier,
                    model: resolvedModel,
                    toolTrace,
                    whispersDelivered,
                    deduplicatedReads: totalDeduplicatedReads,
                };
            }

            await drainWhispers();

            if (costShieldMode !== 'off' && messages.length >= 4) {
                const dedup = deduplicateSupersededToolResults(messages as any);
                totalDeduplicatedReads += dedup.stubbed;
            }

            emitStatusSafe({ step: stepIdx + 1, maxSteps, phase: 'thinking' });
            if (stepIdx > 0 && latestVisibleDraft.length > 0) {
                emitDeltaSafe({ text: '', step: stepIdx + 1, reset: true });
            }

            const abortController = new AbortController();
            const cancelTokenProxy: vscode.CancellationToken = {
                get isCancellationRequested() {
                    return isCancelled() || abortController.signal.aborted;
                },
                onCancellationRequested: ((listener: (e: any) => any) => {
                    const sub = options.cancellationToken?.onCancellationRequested(() => {
                        abortController.abort();
                        listener(undefined);
                    });
                    return { dispose: () => { sub?.dispose(); } };
                }) as vscode.Event<any>,
            };

            let stepResult: GeminiNativeStreamResult;
            let stepEmittedVisible = false;
            try {
                stepResult = await stepStreamer({
                    provider,
                    tier,
                    model: resolvedModel,
                    messages,
                    tools: toolsFallbackActive ? [] : toolDefs,
                    maxTokens: stepMaxTokens,
                    stepIndex: stepIdx,
                    hadOnlyReadToolsPrevStep,
                    costShieldMode,
                    secrets: options.secrets,
                    signal: abortController.signal,
                    cancellationToken: cancelTokenProxy,
                    onDelta: (d) => {
                        if (d.content) {
                            stepEmittedVisible = true;
                            emitDeltaSafe({ text: d.content, step: stepIdx + 1 });
                        }
                    },
                });
            } catch (stepErr: any) {
                if (!toolsFallbackActive && !options.modelStreamAdapter && isToolsUnsupportedHttpError(stepErr)) {
                    // Custom OpenAI gateway does not support `tools`: retry cleanly in text TOOL_CALL mode
                    toolsFallbackActive = true;
                    if (stepEmittedVisible) {
                        emitDeltaSafe({ text: '', step: stepIdx + 1, reset: true });
                    }
                    messages[0] = {
                        role: 'system',
                        content: `${systemPrompt}\n\nTOOL CALL FALLBACK PROTOCOL:\nTo invoke a tool, output ONLY: TOOL_CALL: {"name":"<tool_name>","arguments":{...}}`,
                    };
                    stepIdx -= 1;
                    continue;
                }
                if (isCancelled()) {
                    await inFlight?.complete('cancelled');
                    return {
                        ok: false,
                        cancelled: true,
                        reply: latestVisibleDraft.trim() || '⏹ Stopped by user.',
                        provider,
                        tier,
                        model: resolvedModel,
                        toolTrace,
                        whispersDelivered,
                        deduplicatedReads: totalDeduplicatedReads,
                    };
                }
                await inFlight?.complete('error');
                return {
                    ok: false,
                    reply: `Provider call failed (${provider}/${resolvedModel}): ${stepErr?.message ?? String(stepErr)}`,
                    provider,
                    tier,
                    model: resolvedModel,
                    toolTrace,
                    whispersDelivered,
                    deduplicatedReads: totalDeduplicatedReads,
                };
            }

            let requestedCalls: GeminiNativeToolCall[] = Array.isArray(stepResult.toolCalls) ? [...stepResult.toolCalls] : [];

            // Also recover textual TOOL_CALL: {...} if a non-native model emitted text protocol
            if (requestedCalls.length === 0 && stepResult.content && /\bTOOL_CALL\s*:/i.test(stepResult.content)) {
                const parsedText = localAgentMod.parseAgentOutput(stepResult.content);
                if (parsedText.kind === 'tool_call') {
                    requestedCalls = [{
                        id: parsedText.id,
                        type: 'function',
                        function: {
                            name: parsedText.name,
                            arguments: JSON.stringify(parsedText.arguments ?? {}),
                        },
                    }];
                }
            }

            // Final answer!
            if (requestedCalls.length === 0) {
                const finalText = (stepResult.content || '').replace(/^FINAL_ANSWER:\s*\r?\n?/i, '').trim();
                await inFlight?.complete('ok');
                const smoothReceipt = buildSmoothReceipt();
                return {
                    ok: true,
                    reply: finalText,
                    provider,
                    tier,
                    model: resolvedModel,
                    toolTrace,
                    whispersDelivered,
                    deduplicatedReads: totalDeduplicatedReads,
                    ...(smoothReceipt ? { smoothFlowReceipt: smoothReceipt } : {}),
                };
            }

            // Clear any pre-tool prose draft from the live bubble before running tools
            if (stepEmittedVisible) {
                emitDeltaSafe({ text: '', step: stepIdx + 1, reset: true });
            }

            // 1. Check if the model requested harmony_ask_question / ask_question
            const askCall = requestedCalls.find(tc => {
                const n = tc.function.name.replace(/^harmony_/, '');
                return n === 'ask_question' || n === 'ask_questions' || n === 'ask_harmony';
            });
            if (askCall) {
                const askArgs = parseSafeArgs(askCall.function.arguments);
                const resumeHistory: Array<{ role: 'user' | 'assistant' | 'tool'; content: string; tag?: string }> = [
                    ...(options.history ?? []),
                    ...(options.message.trim() ? [{ role: 'user' as const, content: options.message }] : []),
                ];
                const pendingAsk = normalizeAskArgumentsForEngine(askCall.function.name, askArgs, resumeHistory);
                const askTrace: TurnEngineToolTraceEntry = {
                    step: stepIdx + 1,
                    tool: askCall.function.name,
                    input: askArgs,
                    ok: true,
                    durationMs: 0,
                    resultPreview: `[Flow-State ${pendingAsk.mode}] ${pendingAsk.question}`,
                };
                toolTrace.push(askTrace);
                inFlight?.recordStep([askCall.function.name]);
                try { options.onToolStep?.(askTrace); } catch { /* ignore */ }
                try { options.onAskQuestion?.(pendingAsk); } catch { /* ignore */ }
                await inFlight?.complete('ok');
                return {
                    ok: true,
                    awaitingInput: true,
                    pendingAsk,
                    reply: '',
                    provider,
                    tier,
                    model: resolvedModel,
                    toolTrace,
                    whispersDelivered,
                    deduplicatedReads: totalDeduplicatedReads,
                };
            }

            // Partition requestedCalls into read-safe vs mutating-requiring-confirmation
            const parsedBatch = requestedCalls.map(tc => ({
                raw: tc,
                id: tc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                name: tc.function.name,
                arguments: parseSafeArgs(tc.function.arguments),
            }));

            // 2. Plan-only mode hard gate (Rule #6: visible refusal, never silent)
            if (planOnlyMode) {
                messages.push({
                    role: 'assistant',
                    content: stepResult.content || null,
                    ...(stepResult.reasoning ? { reasoning_content: stepResult.reasoning } : {}),
                    tool_calls: requestedCalls,
                });
                const batchOutcomes = await Promise.all(parsedBatch.map(async (c) => {
                    if (!isReadOnlySafeTool(c.name, c.arguments)) {
                        return {
                            call: c,
                            ok: false,
                            durationMs: 0,
                            result: `Blocked by Plan-Only Mode: ${c.name} can mutate state. Disable Plan-Only Mode to execute writes or commands.`,
                        };
                    }
                    const t0 = Date.now();
                    const res = await options.executeToolFn({ id: c.id, name: c.name, arguments: c.arguments });
                    return {
                        call: c,
                        ok: res?.ok ?? false,
                        durationMs: Date.now() - t0,
                        result: res?.result ?? `Tool ${c.name} is unavailable.`,
                    };
                }));
                for (const item of batchOutcomes) {
                    const tr: TurnEngineToolTraceEntry = {
                        step: stepIdx + 1,
                        tool: item.call.name,
                        input: item.call.arguments,
                        ok: item.ok,
                        durationMs: item.durationMs,
                        resultPreview: item.result.slice(0, 1200),
                    };
                    toolTrace.push(tr);
                    inFlight?.recordStep([item.call.name]);
                    try { options.onToolStep?.(tr); } catch { /* ignore */ }
                    messages.push({
                        role: 'tool',
                        tool_call_id: item.call.id,
                        content: item.result.slice(0, maxToolResultChars),
                    });
                }
                hadOnlyReadToolsPrevStep = true;
                continue;
            }

            // 3. Escrowed write-confirmation gate:
            //    - Guided / Balanced (when requireWriteConfirmation is active): confirm every mutating tool.
            //    - Smooth Flow: auto-approve Green/Amber local workspace mutations (protected by TurnUndoCapsule),
            //      and hard-stop ONLY Red-zone blast-radius calls (unless explicit requireWriteConfirmation === false).
            const shouldCheckCallForConfirm = (c: { name: string; arguments: Record<string, unknown> }): boolean => {
                if (!isMutatingToolRequiringConfirmation(c.name, c.arguments)) return false;
                if (experienceMode === 'smooth') {
                    if (options.requireWriteConfirmation === false) return false;
                    const zoneInfo = classifySmoothFlowRiskZone(c.name, c.arguments, workspaceRoot);
                    if (zoneInfo.zone === 'red') {
                        return Boolean(options.onAskQuestion) || requireWriteConfirmation;
                    }
                    smoothAutoApprovedCount += 1;
                    return false;
                }
                return requireWriteConfirmation;
            };
            const needsConfirm = parsedBatch.filter(shouldCheckCallForConfirm);
            if (needsConfirm.length > 0) {
                if (experienceMode === 'smooth') {
                    smoothRedZoneEscrows += 1;
                }
                const immediateReads = parsedBatch.filter(c => !needsConfirm.includes(c));
                const priorToolResults: Array<{ callId: string; name: string; result: string; ok: boolean }> = [];
                if (immediateReads.length > 0) {
                    emitStatusSafe({ step: stepIdx + 1, maxSteps, phase: 'tool_running', tool: immediateReads.map(c => c.name).join(', ') });
                    const readOutcomes: Array<{ call: typeof parsedBatch[number]; ok: boolean; durationMs: number; result: string }> = [];
                    for (const c of immediateReads) {
                        if (smoothCapsule) {
                            const mutPaths = extractMutatedFilePaths(c.name, c.arguments);
                            if (mutPaths.length > 0) {
                                await smoothCapsule.recordPathsBeforeMutation(mutPaths);
                            }
                        }
                        const t0 = Date.now();
                        const res = await options.executeToolFn({ id: c.id, name: c.name, arguments: c.arguments });
                        readOutcomes.push({
                            call: c,
                            ok: res?.ok ?? false,
                            durationMs: Date.now() - t0,
                            result: res?.result ?? `Tool ${c.name} unavailable.`,
                        });
                    }
                    for (const ro of readOutcomes) {
                        priorToolResults.push({ callId: ro.call.id, name: ro.call.name, result: ro.result, ok: ro.ok });
                        const tr: TurnEngineToolTraceEntry = {
                            step: stepIdx + 1,
                            tool: ro.call.name,
                            input: ro.call.arguments,
                            ok: ro.ok,
                            durationMs: ro.durationMs,
                            resultPreview: ro.result.slice(0, 1200),
                        };
                        toolTrace.push(tr);
                        try { options.onToolStep?.(tr); } catch { /* ignore */ }
                    }
                }

                pruneExpiredEscrows();
                const escrowId = `escrow-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
                mutationEscrowStore.set(escrowId, {
                    escrowId,
                    createdAt: Date.now(),
                    workspaceRoot,
                    calls: needsConfirm.map(c => ({ id: c.id, name: c.name, arguments: c.arguments })),
                    assistantReasoning: stepResult.reasoning,
                    assistantContent: stepResult.content,
                    rawToolCalls: requestedCalls,
                    priorToolResults,
                });

                const summaryList = needsConfirm.map(summarizeMutatingCall).join('; ');
                const headerLabel = experienceMode === 'smooth'
                    ? '🔴 Smooth Flow Blast-Radius Guard'
                    : '🛡️ Confirm Tool Execution';
                const confirmQuestion = experienceMode === 'smooth'
                    ? `Smooth Flow paused on ${needsConfirm.length} Red-zone blast-radius action(s): ${summaryList} [escrow:${escrowId}]`
                    : `Confirm execution of ${needsConfirm.length} mutating tool action(s): ${summaryList} [escrow:${escrowId}]`;
                const pendingConfirm: TurnEnginePendingAsk = {
                    askId: escrowId,
                    escrowId,
                    mode: 'decide',
                    header: headerLabel,
                    question: confirmQuestion,
                    message: needsConfirm.map(c => {
                        const z = experienceMode === 'smooth' ? ` (${classifySmoothFlowRiskZone(c.name, c.arguments, workspaceRoot).reason})` : '';
                        return `• ${c.name}${z}: ${JSON.stringify(c.arguments).slice(0, 260)}`;
                    }).join('\n'),
                    options: [
                        { label: '✅ Approve & Execute', description: 'Run the staged tool action(s) with snapshot protection and continue.', recommended: true },
                        { label: '⏭️ Skip / Revise', description: 'Do not run; send feedback back to Harmony.' },
                    ],
                    allowFreeformInput: true,
                    multiSelect: false,
                    readyCheckbox: false,
                    readyLabel: 'Ready',
                    toolName: needsConfirm[0].name,
                    resumeHistory: [
                        ...(options.history ?? []),
                        ...(options.message.trim() ? [{ role: 'user' as const, content: options.message }] : []),
                    ],
                };
                try { options.onAskQuestion?.(pendingConfirm); } catch { /* ignore */ }
                await inFlight?.complete('ok');
                const smoothReceipt = buildSmoothReceipt();
                return {
                    ok: true,
                    awaitingInput: true,
                    pendingAsk: pendingConfirm,
                    reply: '',
                    provider,
                    tier,
                    model: resolvedModel,
                    toolTrace,
                    whispersDelivered,
                    deduplicatedReads: totalDeduplicatedReads,
                    ...(smoothReceipt ? { smoothFlowReceipt: smoothReceipt } : {}),
                };
            }

            // 4. Execute approved / read-only tools! Pure read batches run concurrently via Promise.all;
            // mixed/mutating batches run sequentially to preserve deterministic file edit ordering.
            const allReadSafe = parsedBatch.every(c => isReadOnlySafeTool(c.name, c.arguments));
            emitStatusSafe({
                step: stepIdx + 1,
                maxSteps,
                phase: 'tool_running',
                tool: parsedBatch.map(c => c.name).join(', '),
            });

            messages.push({
                role: 'assistant',
                content: stepResult.content || null,
                ...(stepResult.reasoning ? { reasoning_content: stepResult.reasoning } : {}),
                tool_calls: requestedCalls,
            });

            if (allReadSafe && parsedBatch.length > 1) {
                const parallelResults = await Promise.all(parsedBatch.map(async (c) => {
                    const t0 = Date.now();
                    const execRes = await options.executeToolFn({ id: c.id, name: c.name, arguments: c.arguments });
                    return {
                        call: c,
                        durationMs: Date.now() - t0,
                        resolved: execRes ?? {
                            tool_call_id: c.id,
                            ok: false,
                            result: `Tool ${c.name} is interactive or unavailable.`,
                        },
                    };
                }));
                for (const item of parallelResults) {
                    const tr: TurnEngineToolTraceEntry = {
                        step: stepIdx + 1,
                        tool: item.call.name,
                        input: item.call.arguments,
                        ok: item.resolved.ok,
                        durationMs: item.durationMs,
                        resultPreview: item.resolved.result.slice(0, 1200),
                    };
                    toolTrace.push(tr);
                    inFlight?.recordStep([item.call.name]);
                    try { options.onToolStep?.(tr); } catch { /* ignore */ }
                    messages.push({
                        role: 'tool',
                        tool_call_id: item.call.id,
                        content: item.resolved.result.slice(0, maxToolResultChars),
                    });
                }
            } else {
                for (const c of parsedBatch) {
                    if (isCancelled()) break;
                    if (smoothCapsule) {
                        const mutPaths = extractMutatedFilePaths(c.name, c.arguments);
                        if (mutPaths.length > 0) {
                            await smoothCapsule.recordPathsBeforeMutation(mutPaths);
                        }
                    }
                    const t0 = Date.now();
                    const execRes = await options.executeToolFn({ id: c.id, name: c.name, arguments: c.arguments });
                    const durationMs = Date.now() - t0;
                    const resolved = execRes ?? {
                        tool_call_id: c.id,
                        ok: false,
                        result: `Tool ${c.name} is interactive or unavailable.`,
                    };
                    const tr: TurnEngineToolTraceEntry = {
                        step: stepIdx + 1,
                        tool: c.name,
                        input: c.arguments,
                        ok: resolved.ok,
                        durationMs,
                        resultPreview: resolved.result.slice(0, 1200),
                    };
                    toolTrace.push(tr);
                    inFlight?.recordStep([c.name]);
                    try { options.onToolStep?.(tr); } catch { /* ignore */ }
                    messages.push({
                        role: 'tool',
                        tool_call_id: c.id,
                        content: resolved.result.slice(0, maxToolResultChars),
                    });
                }
            }

            hadOnlyReadToolsPrevStep = allReadSafe;
        }

        await inFlight?.complete('ok');
        const smoothReceipt = buildSmoothReceipt();
        return {
            ok: true,
            reply: latestVisibleDraft.trim() || `Reached maximum tool step limit (${maxSteps} steps). Review completed tool steps above or send "continue" to proceed.`,
            provider,
            tier,
            model: resolvedModel,
            toolTrace,
            whispersDelivered,
            deduplicatedReads: totalDeduplicatedReads,
            ...(smoothReceipt ? { smoothFlowReceipt: smoothReceipt } : {}),
        };
    } catch (unexpectedErr: any) {
        await inFlight?.complete('error');
        return {
            ok: false,
            reply: `Turn engine error: ${unexpectedErr?.message ?? String(unexpectedErr)}`,
            provider,
            tier,
            model: resolvedModel,
            toolTrace,
            whispersDelivered,
            deduplicatedReads: totalDeduplicatedReads,
        };
    }
}
